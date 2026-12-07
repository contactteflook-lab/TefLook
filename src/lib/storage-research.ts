import crypto from "crypto";
import fs from "fs";
import path from "path";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { extensionFromMime, ONE_YEAR_CACHE_CONTROL } from "@/lib/storage-images";

export const RESEARCH_ASSETS_BUCKET = "research-assets";

/**
 * Extracts all `<img src="...">` URLs (excluding empty or data URIs) from HTML.
 */
export function extractImageUrlsFromHtml(html: string): string[] {
  if (!html || typeof html !== "string") return [];
  const urls: string[] = [];
  const seen = new Set<string>();
  const regex = /<img[^>]+src\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const raw = (match[1] || "").trim();
    if (!raw || raw.toLowerCase().startsWith("data:image/")) continue;
    if (!seen.has(raw)) {
      seen.add(raw);
      urls.push(raw);
    }
  }
  return urls;
}

/**
 * Extracts the storage object key inside `research-assets` from a public Supabase Storage URL.
 */
export function extractResearchStorageObjectPath(publicUrl: string): string | null {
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
 * Uploads an image buffer directly into the public `research-assets` Supabase Storage bucket.
 */
export async function uploadBufferToResearchAssetsStorage(params: {
  buffer: Buffer;
  contentType: string;
  fileNameHint?: string;
  folder?: string;
}): Promise<string> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY manquante : impossible d'envoyer l'image vers research-assets."
    );
  }

  const supabase = createServiceRoleSupabaseClient();
  const ext = extensionFromMime(params.contentType, ".webp");
  const cleanBase =
    (params.fileNameHint || "research")
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "research";

  const folder = (params.folder || "docs").replace(/[^a-zA-Z0-9_-]/g, "");
  const uniqueName = `${cleanBase}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
  const storagePath = `${folder}/${uniqueName}`;

  let { error: uploadError } = await supabase.storage
    .from(RESEARCH_ASSETS_BUCKET)
    .upload(storagePath, params.buffer, {
      contentType: params.contentType || "image/webp",
      cacheControl: ONE_YEAR_CACHE_CONTROL,
      upsert: false,
    });

  if (uploadError && /bucket.*not.*found/i.test(uploadError.message || "")) {
    await supabase.storage.createBucket(RESEARCH_ASSETS_BUCKET, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024,
    });
    const retry = await supabase.storage
      .from(RESEARCH_ASSETS_BUCKET)
      .upload(storagePath, params.buffer, {
        contentType: params.contentType || "image/webp",
        cacheControl: ONE_YEAR_CACHE_CONTROL,
        upsert: false,
      });
    uploadError = retry.error;
  }

  if (uploadError) {
    throw new Error(
      uploadError.message ||
        "Échec de l'upload dans Supabase Storage (research-assets)."
    );
  }

  const { data: urlData } = supabase.storage
    .from(RESEARCH_ASSETS_BUCKET)
    .getPublicUrl(storagePath);

  if (!urlData?.publicUrl) {
    throw new Error(
      "URL publique Supabase Storage introuvable après upload dans research-assets."
    );
  }

  return urlData.publicUrl;
}

/**
 * Deletes one or more image URLs from `research-assets` Supabase Storage (or local `/uploads/` in dev).
 */
export async function deleteResearchStorageUrls(
  urls: string[]
): Promise<{ removedPaths: string[]; localRemoved: number }> {
  const uniqueUrls = Array.from(
    new Set(urls.map((u) => (typeof u === "string" ? u.trim() : "")).filter(Boolean))
  );
  if (uniqueUrls.length === 0) {
    return { removedPaths: [], localRemoved: 0 };
  }

  const storagePaths: string[] = [];
  let localRemoved = 0;

  for (const url of uniqueUrls) {
    const objectPath = extractResearchStorageObjectPath(url);
    if (objectPath) {
      storagePaths.push(objectPath);
    } else if (
      process.env.NODE_ENV !== "production" &&
      url.startsWith("/uploads/research-")
    ) {
      try {
        const localPath = path.join(process.cwd(), "public", url.replace(/^\//, ""));
        if (fs.existsSync(localPath)) {
          fs.unlinkSync(localPath);
          localRemoved += 1;
        }
      } catch {
        // Ignore dev local cleanup failures
      }
    }
  }

  if (storagePaths.length > 0 && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    try {
      const supabase = createServiceRoleSupabaseClient();
      const { error } = await supabase.storage
        .from(RESEARCH_ASSETS_BUCKET)
        .remove(storagePaths);
      if (error) {
        console.warn("deleteResearchStorageUrls storage.remove warning:", error.message);
      }
    } catch (err) {
      console.warn("deleteResearchStorageUrls unexpected error:", err);
    }
  }

  return { removedPaths: storagePaths, localRemoved };
}
