import crypto from "crypto";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { IMAGE_UPLOAD_LIMIT, InvalidImageError, extensionFromMime, validateImageForStorage } from "@/lib/image-compress";
import { r2Configured, uploadToR2 } from "@/lib/r2";

export const PRODUCT_IMAGES_BUCKET = "product-images";
export const ONE_YEAR_CACHE_CONTROL = "31536000";

const DATA_IMAGE_REGEX = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

export function isBase64DataImageUrl(val: unknown): val is string {
  return typeof val === "string" && val.trim().toLowerCase().startsWith("data:image/");
}

export async function uploadBufferToProductImagesStorage(params: {
  buffer: Buffer;
  contentType: string;
  fileNameHint?: string;
  folder?: "products" | "categories" | "catalog";
}) {
  const { buffer, contentType } = validateImageForStorage(
    params.buffer,
    params.contentType || "image/webp"
  );
  const ext = extensionFromMime(contentType);
  const cleanBase = (params.fileNameHint || "image")
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32) || "image";

  const folder = params.folder || "products";
  const uniqueName = `${cleanBase}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
  const storagePath = `${folder}/${uniqueName}`;
  const size = buffer.length;

  if (r2Configured) {
    const url = await uploadToR2({ buffer, key: storagePath, contentType });
    return { url, contentType, size };
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY manquante : impossible d'envoyer l'image vers le bucket product-images."
    );
  }
  const supabase = createServiceRoleSupabaseClient();
  let { error: uploadError } = await supabase.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      cacheControl: ONE_YEAR_CACHE_CONTROL,
      upsert: false,
    });

  if (uploadError && /bucket.*not.*found/i.test(uploadError.message || "")) {
    await supabase.storage.createBucket(PRODUCT_IMAGES_BUCKET, {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024,
    });
    const retry = await supabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(storagePath, buffer, {
        contentType,
        cacheControl: ONE_YEAR_CACHE_CONTROL,
        upsert: false,
      });
    uploadError = retry.error;
  }

  if (uploadError) {
    throw new Error(
      uploadError.message || "Échec de l'upload dans Supabase Storage (product-images)."
    );
  }

  const { data: urlData } = supabase.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .getPublicUrl(storagePath);

  if (!urlData?.publicUrl) {
    throw new Error("URL publique Supabase Storage introuvable après upload.");
  }

  return { url: urlData.publicUrl, contentType, size };
}

/**
 * Converts a `data:image/...;base64,...` URI into a public media URL.
 * Returns regular HTTP(S) or `/...` URLs untouched.
 */
export async function offloadSingleImageToStorage(
  rawUrl: string,
  options?: { fileNameHint?: string; folder?: "products" | "categories" | "catalog" }
): Promise<{ url: string; migrated: boolean; bytesFreed: number }> {
  const trimmed = rawUrl.trim();
  if (!isBase64DataImageUrl(trimmed)) {
    return { url: trimmed, migrated: false, bytesFreed: 0 };
  }

  const match = trimmed.match(DATA_IMAGE_REGEX);
  if (!match) {
    throw new Error("Format Base64 Data URI invalide.");
  }

  const contentType = match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, "");
  if (base64Body.length > Math.ceil(IMAGE_UPLOAD_LIMIT / 3) * 4) throw new InvalidImageError("Image trop volumineuse.");
  const buffer = Buffer.from(base64Body, "base64");

  const { url } = await uploadBufferToProductImagesStorage({
    buffer,
    contentType,
    fileNameHint: options?.fileNameHint || "migrated",
    folder: options?.folder || "products",
  });

  return {
    url,
    migrated: true,
    bytesFreed: trimmed.length,
  };
}

/**
 * Ensures an array of image URLs contains zero Base64 strings before database writes.
 */
export async function ensureStorageUrlsForImages(
  images: string[],
  options?: { fileNameHint?: string; folder?: "products" | "categories" | "catalog" }
): Promise<{ urls: string[]; migratedCount: number; bytesFreed: number }> {
  const urls: string[] = [];
  let migratedCount = 0;
  let bytesFreed = 0;

  for (let i = 0; i < images.length; i++) {
    const raw = String(images[i] || "").trim();
    if (!raw) continue;

    if (isBase64DataImageUrl(raw)) {
      const res = await offloadSingleImageToStorage(raw, {
        fileNameHint: `${options?.fileNameHint || "prod"}-${i + 1}`,
        folder: options?.folder || "products",
      });
      if (!urls.includes(res.url)) urls.push(res.url);
      if (res.migrated) {
        migratedCount += 1;
        bytesFreed += res.bytesFreed;
      }
    } else if (!urls.includes(raw)) {
      urls.push(raw);
    }
  }

  return { urls, migratedCount, bytesFreed };
}
