import crypto from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const RESEARCH_ASSETS_BUCKET = "research-assets";
export const RESEARCH_CACHE_CONTROL = "31536000";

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

function extensionFromMime(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case "image/webp":
      return ".webp";
    case "image/jpeg":
    case "image/jpg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/gif":
      return ".gif";
    case "image/svg+xml":
      return ".svg";
    case "image/avif":
      return ".avif";
    default:
      return ".webp";
  }
}

export function extractProject2StoragePath(publicUrl: string): string | null {
  if (!publicUrl || typeof publicUrl !== "string") return null;
  const trimmed = publicUrl.trim();
  const markers = [
    `/storage/v1/object/public/${RESEARCH_ASSETS_BUCKET}/`,
    `/storage/v1/object/sign/${RESEARCH_ASSETS_BUCKET}/`,
  ];
  for (const marker of markers) {
    const idx = trimmed.indexOf(marker);
    if (idx !== -1) {
      const rest = trimmed.slice(idx + marker.length).split("?")[0];
      try {
        return decodeURIComponent(rest);
      } catch {
        return rest;
      }
    }
  }
  return null;
}

/**
 * Uploads a compressed WebP / raster image buffer into Project 2's `research-assets` Storage bucket.
 */
export async function uploadResearchAssetToProject2(params: {
  buffer: Buffer;
  contentType?: string;
  fileNameHint?: string;
  folder?: string;
}): Promise<string> {
  const client = getSupabaseResearchClient();
  const contentType = params.contentType || "image/webp";
  const ext = extensionFromMime(contentType);
  const cleanBase =
    (params.fileNameHint || "research")
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "research";

  const folder = (params.folder || "entries").replace(/[^a-zA-Z0-9_-]/g, "");
  const storagePath = `${folder}/${cleanBase}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;

  let { error } = await client.storage
    .from(RESEARCH_ASSETS_BUCKET)
    .upload(storagePath, params.buffer, {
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
      .upload(storagePath, params.buffer, {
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

  return data.publicUrl;
}

/**
 * Removes one or more image files from Project 2's `research-assets` Storage bucket.
 */
export async function deleteResearchAssetsFromProject2(
  urls: string[]
): Promise<string[]> {
  if (!supabaseResearch) return [];
  const paths = Array.from(
    new Set(
      urls
        .map((u) => extractProject2StoragePath(u))
        .filter((p): p is string => Boolean(p))
    )
  );
  if (paths.length === 0) return [];

  const { error } = await supabaseResearch.storage
    .from(RESEARCH_ASSETS_BUCKET)
    .remove(paths);
  if (error) {
    console.warn("deleteResearchAssetsFromProject2 warning:", error.message);
  }
  return paths;
}
