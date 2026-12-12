import crypto from "crypto";
import fs from "fs";
import path from "path";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { compressImageForStorage, extensionFromMime } from "@/lib/image-compress";
import { ONE_YEAR_CACHE_CONTROL } from "@/lib/storage-images";
import { deleteFromR2, getR2ObjectKey, r2Configured, uploadToR2 } from "@/lib/r2";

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
 * Uploads an image buffer and returns its public URL and stored metadata.
 */
export async function uploadBufferToResearchAssetsStorage(params: {
  buffer: Buffer;
  contentType: string;
  fileNameHint?: string;
  folder?: string;
}) {
  const { buffer, contentType } = await compressImageForStorage(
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

  const folder = (params.folder || "docs").replace(/[^a-zA-Z0-9_-]/g, "") || "docs";
  const uniqueName = `${cleanBase}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
  const storagePath = `${folder}/${uniqueName}`;
  const size = buffer.length;

  if (r2Configured) {
    const url = await uploadToR2({
      buffer,
      key: `${RESEARCH_ASSETS_BUCKET}/${storagePath}`,
      contentType,
    });
    return { url, contentType, size };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY manquante : impossible d'envoyer l'image vers research-assets."
    );
  }
  const supabase = createServiceRoleSupabaseClient();
  let { error: uploadError } = await supabase.storage
    .from(RESEARCH_ASSETS_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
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
      .upload(storagePath, buffer, {
        contentType,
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

  return { url: urlData.publicUrl, contentType, size };
}

/**
 * Deletes research images from their original storage provider.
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
  const r2Keys = new Set<string>();
  let localRemoved = 0;

  for (const url of uniqueUrls) {
    const r2Key = getR2ObjectKey(url, RESEARCH_ASSETS_BUCKET);
    if (r2Key) {
      r2Keys.add(r2Key);
      continue;
    }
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

  for (const key of r2Keys) {
    try {
      await deleteFromR2(key);
      storagePaths.push(key);
    } catch (error) {
      console.warn("Failed to delete research image from R2:", error);
    }
  }

  return { removedPaths: storagePaths, localRemoved };
}
