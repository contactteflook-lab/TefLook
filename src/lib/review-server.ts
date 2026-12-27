import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { IMAGE_UPLOAD_LIMIT, InvalidImageError, extensionFromMime, validateImageForStorage } from "@/lib/image-compress";
import { PublicRequestError } from "@/lib/public-request";
import { deleteFromR2, r2Configured, uploadToR2 } from "@/lib/r2";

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

export function missingReviewColumn(error: { code?: string; message: string } | null | undefined) {
  if (error?.code === "PGRST204") {
    return /the '(\w+)' column of 'product_reviews'/i.exec(error.message)?.[1];
  }
  if (error?.code === "42703") {
    return /column (?:(?:"?public"?\.)?"?product_reviews"?\.)?"?(\w+)"? (?:of relation "product_reviews" )?does not exist/i.exec(error.message)?.[1];
  }
}

export function reviewPhotoSchemaError(column: string | undefined) {
  return column === "image_urls" || column === "image_url"
    ? "Le stockage des photos d’avis n’est pas disponible dans la base."
    : undefined;
}

export async function withReviewProjection<T extends { error: { code?: string; message: string } | null }>(
  read: (columns: string, hasVisibilityColumn: boolean) => PromiseLike<T>,
) {
  const columns = reviewColumns.filter((column) => !missingReviewColumns.has(column));
  for (;;) {
    const result = await read(columns.join(","), columns.includes("is_active"));
    const missing = missingReviewColumn(result.error);
    if (!missing || !optionalReviewColumns.has(missing) || !columns.includes(missing)) return result;
    if (missing !== "is_active" && !reviewPhotoSchemaError(missing)) missingReviewColumns.add(missing);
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
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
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

export function reviewImageFiles(formData: FormData): File[] {
  const files = [...formData.getAll("images"), ...formData.getAll("image")];
  return files.map((file) => {
    if (typeof file === "string" || file.size === 0) {
      throw new PublicRequestError(400, "Fichier photo invalide ou vide.", "ملف الصورة غير صالح أو فارغ.");
    }
    return file;
  });
}

async function validateReviewImage(file: File) {
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new PublicRequestError(413, "Une photo dépasse la limite de 5 Mo.", "إحدى الصور تتجاوز الحد الأقصى البالغ 5 ميغابايت.");
  }
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new PublicRequestError(415, "Format de photo non pris en charge (JPG, PNG ou WebP).", "صيغة الصورة غير مدعومة (JPG أو PNG أو WebP).");
  }

  try {
    return validateImageForStorage(Buffer.from(await file.arrayBuffer()), file.type);
  } catch (error) {
    if (error instanceof InvalidImageError) {
      throw new PublicRequestError(422, error.message, "الصورة غير صالحة أو أبعادها كبيرة جداً.");
    }
    throw error;
  }
}

export type UploadedReviewImage = { path: string; url: string };

export async function uploadReviewImages(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  files: File[],
  productHandle: string,
): Promise<UploadedReviewImage[]> {
  const images = await Promise.all(files.map(validateReviewImage));
  const safeHandle = productHandle.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "product";
  const bucket = supabase.storage.from(REVIEW_IMAGES_BUCKET);
  const results = await Promise.allSettled(images.map(async ({ buffer, contentType }) => {
    const path = `${safeHandle}/${crypto.randomUUID()}${extensionFromMime(contentType)}`;
    if (r2Configured) {
      const url = await uploadToR2({ buffer, key: `${REVIEW_IMAGES_BUCKET}/${path}`, contentType });
      return { path, url };
    }
    const { error } = await bucket.upload(path, buffer, { contentType, cacheControl: "31536000", upsert: false });
    if (error) throw error;
    return { path, url: bucket.getPublicUrl(path).data.publicUrl };
  }));

  const uploaded = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  const failure = results.find((result) => result.status === "rejected");
  if (failure) {
    console.error("Review image upload error:", r2Configured ? "R2" : "Supabase Storage", failure.reason);
    await removeReviewImages(supabase, uploaded);
    throw new PublicRequestError(502, "Impossible de téléverser les photos de l’avis.", "تعذّر رفع صور التقييم.");
  }
  return uploaded;
}

export async function removeReviewImages(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  images: UploadedReviewImage[],
) {
  if (images.length === 0) return;
  if (r2Configured) {
    const results = await Promise.allSettled(images.map(({ path }) => deleteFromR2(`${REVIEW_IMAGES_BUCKET}/${path}`)));
    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") console.error("Review image cleanup error:", images[index].path, result.reason);
    }
    return;
  }
  const paths = images.map(({ path }) => path);
  try {
    const { error } = await supabase.storage.from(REVIEW_IMAGES_BUCKET).remove(paths);
    if (error) throw error;
  } catch (error) {
    console.error("Review image cleanup error:", paths, error);
  }
}
