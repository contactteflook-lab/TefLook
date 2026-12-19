import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { IMAGE_UPLOAD_LIMIT, InvalidImageError, extensionFromMime, validateImageForStorage } from "@/lib/image-compress";
import { r2Configured, uploadToR2 } from "@/lib/r2";

export const REVIEW_IMAGES_BUCKET = "review-images";
export const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_UPLOAD_SIZE_BYTES = IMAGE_UPLOAD_LIMIT;
export const MAX_REVIEW_IMAGES = 3;

const reviewColumns = [
  "id", "product_id", "product_handle", "author_name", "author_role", "rating", "comment", "comment_ar",
  "image_url", "image_urls", "images", "is_verified", "verified", "is_active", "created_at",
];
const optionalReviewColumns = new Set(["comment_ar", "image_url", "image_urls", "images", "is_verified", "verified", "is_active"]);
const missingReviewColumns = new Set<string>();

export async function withReviewProjection<T extends { error: { code?: string; message: string } | null }>(
  read: (columns: string, hasVisibilityColumn: boolean) => PromiseLike<T>,
) {
  const columns = reviewColumns.filter((column) => !missingReviewColumns.has(column));
  for (;;) {
    const result = await read(columns.join(","), columns.includes("is_active"));
    const error = result.error;
    if (error?.code !== "42703" && error?.code !== "PGRST204") return result;
    const missing = /column (?:product_reviews\.)?"?(\w+)"? does not exist/i.exec(error.message)?.[1] ??
      /the '(\w+)' column of 'product_reviews'/i.exec(error.message)?.[1];
    if (!missing || !optionalReviewColumns.has(missing) || !columns.includes(missing)) return result;
    if (missing !== "is_active") missingReviewColumns.add(missing);
    columns.splice(columns.indexOf(missing), 1);
  }
}

export function getSupabaseAdmin() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ivyavsllykqiimnkteon.supabase.co";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getReviewTokenSecret(): string | undefined {
  return (
    process.env.REVIEW_EDIT_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.ADMIN_SESSION_SECRET
  );
}

export function signReviewToken(reviewId: string): string | undefined {
  const secret = getReviewTokenSecret();
  if (!secret) return undefined;
  const nonce = crypto.randomBytes(12).toString("hex");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${reviewId}:${nonce}`)
    .digest("hex");
  return `${nonce}.${signature}`;
}

export function verifyReviewToken(
  reviewId: string,
  token: string | null | undefined
): boolean {
  const secret = getReviewTokenSecret();
  if (!secret || !reviewId || !token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [nonce, providedSig] = parts;
  if (!nonce || !providedSig) return false;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(`${reviewId}:${nonce}`)
    .digest("hex");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function validReviewContent(name: string, role: string, comment: string, rating: number) {
  return name.length > 0 && name.length <= 120 && role.length <= 100 &&
    comment.length > 0 && comment.length <= 4000 &&
    Number.isInteger(rating) && rating >= 1 && rating <= 5;
}

export function normalizeUrlList(rawUrls: unknown, singleUrl?: unknown): string[] {
  const result: string[] = [];
  if (Array.isArray(rawUrls)) {
    for (const item of rawUrls) {
      if (typeof item === "string" && item.trim() && !result.includes(item.trim())) {
        result.push(item.trim());
      }
    }
  }
  if (typeof singleUrl === "string" && singleUrl.trim() && !result.includes(singleUrl.trim())) {
    result.push(singleUrl.trim());
  }
  return result.slice(0, MAX_REVIEW_IMAGES);
}

export async function uploadReviewImage(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  file: File,
  productHandle: string,
  index: number
): Promise<{ url?: string; error?: string }> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { error: "Format d'image non supporté (JPG, PNG ou WebP uniquement)." };
  }

  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    return { error: "Une image compressée dépasse la limite autorisée (5 Mo)." };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  let image: ReturnType<typeof validateImageForStorage>;
  try {
    image = validateImageForStorage(bytes, file.type);
  } catch (error) {
    if (error instanceof InvalidImageError) return { error: error.message };
    throw error;
  }
  const { buffer, contentType } = image;
  const ext = extensionFromMime(contentType);
  const safeHandle = productHandle.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "product";
  const storagePath = `${safeHandle}/${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}${ext}`;

  if (r2Configured) {
    try {
      const url = await uploadToR2({
        buffer,
        key: `${REVIEW_IMAGES_BUCKET}/${storagePath}`,
        contentType,
      });
      return { url };
    } catch (error) {
      console.error("Review image upload error:", error);
      return { error: "Impossible de téléverser la photo de l'avis." };
    }
  }

  let uploadResult = await supabase.storage
    .from(REVIEW_IMAGES_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      cacheControl: "31536000",
      upsert: false,
    });

  if (
    uploadResult.error &&
    /bucket/i.test(uploadResult.error.message) &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    await supabase.storage.createBucket(REVIEW_IMAGES_BUCKET, {
      public: true,
      fileSizeLimit: MAX_UPLOAD_SIZE_BYTES,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    });

    uploadResult = await supabase.storage
      .from(REVIEW_IMAGES_BUCKET)
      .upload(storagePath, buffer, {
        contentType,
        cacheControl: "31536000",
        upsert: false,
      });
  }

  if (uploadResult.error) {
    console.error("Review image upload error:", uploadResult.error.message);
    return { error: "Impossible de téléverser la photo de l'avis dans Supabase Storage." };
  }

  const { data: publicUrlData } = supabase.storage
    .from(REVIEW_IMAGES_BUCKET)
    .getPublicUrl(storagePath);

  return { url: publicUrlData.publicUrl };
}
