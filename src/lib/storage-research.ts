import { isOwnedResearchObject, researchStorageObjectPath } from "@/lib/research-asset-id";
import crypto from "crypto";
import { createServiceRoleSupabaseClient, SUPABASE_URL } from "@/lib/admin-auth-server";
import { compressResearchImage, extensionFromMime } from "@/lib/image-compress";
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
export function extractResearchStorageObjectPath(url: string): string | null {
  return researchStorageObjectPath(url, SUPABASE_URL, RESEARCH_ASSETS_BUCKET);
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
export async function deleteResearchStorageUrls(urls: string[], ownerId: string) {
  const removedPaths: string[] = [];
  for (const url of new Set(urls)) {
    const r2Key = getR2ObjectKey(url, RESEARCH_ASSETS_BUCKET);
    if (r2Key && isOwnedResearchObject(r2Key.slice(RESEARCH_ASSETS_BUCKET.length + 1), ownerId, "doc")) {
      await deleteFromR2(r2Key);
      removedPaths.push(r2Key);
      continue;
    }
    const path = extractResearchStorageObjectPath(url);
    if (path && isOwnedResearchObject(path, ownerId, "doc")) {
      const { error } = await createServiceRoleSupabaseClient().storage.from(RESEARCH_ASSETS_BUCKET).remove([path]);
      if (error) throw error;
      removedPaths.push(path);
    }
  }
  return { removedPaths, localRemoved: 0 };
}
