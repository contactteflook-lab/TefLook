import { isOwnedResearchObject, researchStorageObjectPath } from "@/lib/research-asset-id";
import crypto from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { compressResearchImage, extensionFromMime } from "@/lib/image-compress";
import { deleteFromR2, getR2ObjectKey, r2Configured, uploadToR2 } from "@/lib/r2";

export const RESEARCH_ASSETS_BUCKET = "research-assets";
export const RESEARCH_CACHE_CONTROL = "31536000";
const R2_RESEARCH_LAB_PREFIX = "research-lab-assets";

const researchSupabaseUrl =
  process.env.NEXT_PUBLIC_RESEARCH_SUPABASE_URL?.trim() || "";
const researchServiceRoleKey =
  process.env.RESEARCH_SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

export function isResearchSupabaseConfigured(): boolean {
  return Boolean(researchSupabaseUrl && researchServiceRoleKey);
}

/**
 * Isolated server-side Supabase client strictly bound to Project 2 (`teflook-research-lab`).
 * Uses `RESEARCH_SUPABASE_SERVICE_ROLE_KEY` and never touches Project 1 storefront production.
 */
export const supabaseResearch: SupabaseClient | null =
  researchSupabaseUrl && researchServiceRoleKey
    ? createClient(researchSupabaseUrl, researchServiceRoleKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      })
    : null;

/**
 * Returns the configured Project 2 Supabase client or throws a clear configuration error.
 */
export function getSupabaseResearchClient(): SupabaseClient {
  if (!supabaseResearch) {
    throw new Error(
      "Project 2 Supabase (teflook-research-lab) non configuré : vérifiez NEXT_PUBLIC_RESEARCH_SUPABASE_URL et RESEARCH_SUPABASE_SERVICE_ROLE_KEY."
    );
  }
  return supabaseResearch;
}

export type ResearchTargetMarket = "MA" | "FR" | "MA & FR";
export type ResearchEntryStatus = "Idée" | "En analyse" | "Validé" | "Rejeté";

export interface ProductResearchEntry {
  id: string;
  product_name: string;
  pillar_category: string;
  target_market: ResearchTargetMarket;
  age_group: string;
  status: ResearchEntryStatus;
  opportunity_score: number;
  thumbnail_url: string;
  image_urls: string[];
  rich_notes_html: string;
  supplier_links: Array<{ label?: string; url: string; moq?: string }>;
  estimated_cogs_mad: number;
  target_selling_price_mad: number;
  competitor_links: Array<{ label?: string; url: string; price_mad?: number }>;
  ad_library_links: Array<{ label?: string; url: string; platform?: string }>;
  winning_hooks: string;
  customer_pain_points: string;
  google_trends_data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ResearchScannerSettings {
  id: string;
  auto_scrape_enabled: boolean;
  watchlist_keywords: string[];
  default_geo: string;
  default_timeframe: string;
  updated_at?: string;
}

export function extractProject2StoragePath(url: string): string | null {
  return researchStorageObjectPath(url, researchSupabaseUrl, RESEARCH_ASSETS_BUCKET);
}

/**
 * Uploads a research lab image and returns its public URL and stored metadata.
 */
export async function uploadResearchAssetToProject2(params: {
  buffer: Buffer;
  contentType?: string;
  fileNameHint?: string;
  folder?: string;
}) {
  const { buffer, contentType } = await compressResearchImage(
    params.buffer,
    params.contentType || "image/webp"
  );
  const ext = extensionFromMime(contentType);
  const cleanBase =
    (params.fileNameHint || "research")
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "research";

  const folder = (params.folder || "entries").replace(/[^a-zA-Z0-9_-]/g, "") || "entries";
  const storagePath = `${folder}/${cleanBase}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
  const size = buffer.length;

  if (r2Configured) {
    const url = await uploadToR2({
      buffer,
      key: `${R2_RESEARCH_LAB_PREFIX}/${storagePath}`,
      contentType,
    });
    return { url, contentType, size };
  }

  const client = getSupabaseResearchClient();
  let { error } = await client.storage
    .from(RESEARCH_ASSETS_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      cacheControl: RESEARCH_CACHE_CONTROL,
      upsert: false,
    });

  if (error && /bucket.*not.*found/i.test(error.message || "")) {
    await client.storage.createBucket(RESEARCH_ASSETS_BUCKET, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024,
    });
    const retry = await client.storage
      .from(RESEARCH_ASSETS_BUCKET)
      .upload(storagePath, buffer, {
        contentType,
        cacheControl: RESEARCH_CACHE_CONTROL,
        upsert: false,
      });
    error = retry.error;
  }

  if (error) {
    throw new Error(
      error.message ||
        "Échec de l'upload dans le bucket research-assets du Projet 2."
    );
  }

  const { data } = client.storage
    .from(RESEARCH_ASSETS_BUCKET)
    .getPublicUrl(storagePath);

  if (!data?.publicUrl) {
    throw new Error("URL publique introuvable après upload dans Project 2.");
  }

  return { url: data.publicUrl, contentType, size };
}

/**
 * Removes research lab images from their original storage provider.
 */
export async function deleteResearchAssetsFromProject2(urls: string[], ownerId: string) {
  const removedPaths: string[] = [];
  for (const url of new Set(urls)) {
    const r2Key = getR2ObjectKey(url, R2_RESEARCH_LAB_PREFIX);
    if (r2Key && isOwnedResearchObject(r2Key.slice(R2_RESEARCH_LAB_PREFIX.length + 1), ownerId, "entry")) {
      await deleteFromR2(r2Key);
      removedPaths.push(r2Key);
      continue;
    }
    const path = extractProject2StoragePath(url);
    if (path && isOwnedResearchObject(path, ownerId, "entry")) {
      const { error } = await getSupabaseResearchClient().storage.from(RESEARCH_ASSETS_BUCKET).remove([path]);
      if (error) throw error;
      removedPaths.push(path);
    }
  }
  return removedPaths;
}
