import type { ProductReview } from "@/lib/reviews-service";
import { quotePostgrest } from "@/lib/list-pagination";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  summarizeRatingCounts,
  getReviewImages,
  reviewEditExpiredMessage,
  REVIEW_EDIT_WINDOW_MS,
} from "@/lib/reviews-service";
import {
  MAX_REVIEW_IMAGES,
  MAX_UPLOAD_SIZE_BYTES,
  missingReviewColumn,
  normalizeUrlList,
  removeReviewImages,
  reviewImageFiles,
  reviewPhotoSchemaError,
  uploadReviewImages,
  validReviewContent,
  verifyReviewToken,
  withReviewProjection,
} from "@/lib/review-server";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { limitPublicRequests, publicBody, publicError, PublicRequestError, requestLocale } from "@/lib/public-request";
import { ADMIN_PRODUCTS_PATH, ADMIN_REVIEWS_PATH } from "@/lib/admin-config";
import {
  CACHE_TAGS,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

async function handleUpdateReview(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = limitPublicRequests(req, "review-edit", 20);
  if (limited) return limited;
  let rollbackPhotos: (() => Promise<void>) | undefined;
  try {
    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: "Identifiant d'avis manquant." }, { status: 400 });
    }

    const supabase = createServiceRoleSupabaseClient();
    const contentType = req.headers.get("content-type") || "";
    const headerToken = req.headers.get("x-review-token");

    let editToken = headerToken || "";
    let authorName = "";
    let authorRole = "";
    let comment = "";
    let rating = 5;
    let existingImageUrls: string[] = [];
    let newImageFiles: File[] = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await publicBody(req, MAX_UPLOAD_SIZE_BYTES * MAX_REVIEW_IMAGES + 64 * 1024,
        (request) => request.formData());
      editToken = String(formData.get("editToken") || headerToken || "").trim();
      authorName = String(formData.get("authorName") || formData.get("author_name") || "").trim();
      authorRole = String(formData.get("authorRole") || formData.get("author_role") || "").trim();
      comment = String(formData.get("comment") || "").trim();
      rating = Number(formData.get("rating") ?? 5);

      const existingRaw = formData.get("existingImageUrls");
      if (typeof existingRaw === "string" && existingRaw.trim()) {
        try {
          existingImageUrls = normalizeUrlList(JSON.parse(existingRaw));
        } catch {
          existingImageUrls = normalizeUrlList(formData.getAll("existingImageUrls"));
        }
      } else {
        existingImageUrls = normalizeUrlList(formData.getAll("existingImageUrls"));
      }

      newImageFiles = reviewImageFiles(formData);
    } else {
      const body = await publicBody(req, 32 * 1024, (request) => request.json());
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new PublicRequestError(400, "Avis invalide.", "التقييم غير صالح.");
      }
      editToken = String(body.editToken || headerToken || "").trim();
      authorName = String(body.authorName || body.author_name || "").trim();
      authorRole = String(body.authorRole || body.author_role || "").trim();
      comment = String(body.comment || "").trim();
      rating = Number(body.rating ?? 5);
      existingImageUrls = normalizeUrlList(
        body.existingImageUrls ?? body.imageUrls ?? body.image_urls,
        body.imageUrl ?? body.image_url
      );
    }

    if (!verifyReviewToken(id, editToken)) {
      return NextResponse.json(
        { error: "Vous n'êtes pas autorisé à modifier cet avis." },
        { status: 403 }
      );
    }

    if (!validReviewContent(authorName, authorRole, comment, rating)) {
      return NextResponse.json(
        { error: "Le nom et le commentaire sont obligatoires." },
        { status: 400 }
      );
    }

    if (existingImageUrls.length + newImageFiles.length > MAX_REVIEW_IMAGES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_REVIEW_IMAGES} photos par avis.` },
        { status: 400 }
      );
    }

    const { data: existingReview, error: fetchError } = await supabase
      .from("product_reviews")
      .select("id, product_id, product_handle, author_role, created_at, image_urls, image_url")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      console.error("PATCH /api/reviews/[id] fetch error:", fetchError);
      return NextResponse.json(
        { error: reviewPhotoSchemaError(missingReviewColumn(fetchError)) ?? "Impossible de charger l’avis." },
        { status: 500 }
      );
    }
    if (!existingReview) {
      return NextResponse.json({ error: "Avis introuvable." }, { status: 404 });
    }

    const createdAtMs = existingReview.created_at
      ? new Date(existingReview.created_at).getTime()
      : NaN;
    const elapsedMs = Number.isFinite(createdAtMs)
      ? Date.now() - createdAtMs
      : Number.POSITIVE_INFINITY;

    if (elapsedMs >= REVIEW_EDIT_WINDOW_MS) {
      return NextResponse.json(
        {
          error: `${reviewEditExpiredMessage("fr")} / ${reviewEditExpiredMessage("ar")}`,
          code: "EDIT_WINDOW_EXPIRED",
        },
        { status: 403 }
      );
    }

    const { data: product, error: productError } = await supabase.from("products")
      .select("id").eq("id", existingReview.product_id).eq("is_active", true).maybeSingle();
    if (productError) throw productError;
    if (!product) throw new PublicRequestError(404, "Produit indisponible.", "المنتج غير متاح.");
    const storedImages = normalizeUrlList(existingReview.image_urls, existingReview.image_url);
    existingImageUrls = existingImageUrls.filter((url) => storedImages.includes(url));

    let uploadedUrls: string[] = [];
    if (newImageFiles.length > 0) {
      const uploaded = await uploadReviewImages(
        supabase,
        newImageFiles,
        existingReview.product_handle || existingReview.product_id || "product",
      );
      rollbackPhotos = () => removeReviewImages(supabase, uploaded);
      uploadedUrls = uploaded.map(({ url }) => url);
    }

    const mergedUrls = [...existingImageUrls, ...uploadedUrls].slice(0, MAX_REVIEW_IMAGES);

    const updatePayload: Record<string, unknown> = {
      author_name: authorName,
      author_role: authorRole || existingReview.author_role || "Parent",
      rating,
      comment,
      image_urls: mergedUrls,
      image_url: mergedUrls[0] ?? null,
    };

    const { data: updatedReview, error: updateError } = await withReviewProjection((columns) => supabase
      .from("product_reviews").update(updatePayload).eq("id", id)
      .select(columns).single().overrideTypes<ProductReview, { merge: false }>());

    if (updateError || !updatedReview) {
      console.error("PATCH /api/reviews/[id] update error:", updateError?.message);
      return NextResponse.json(
        { error: reviewPhotoSchemaError(missingReviewColumn(updateError)) ?? "Erreur lors de la mise à jour de l'avis." },
        { status: 500 }
      );
    }
    rollbackPhotos = undefined;

    const stars = [1, 2, 3, 4, 5] as const;
    const starCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const { product_id: productId, product_handle: productHandle } = existingReview;
    if (productId || productHandle) {
      const countStar = (rating: number, activeColumn = true) => {
        let query = supabase.from("product_reviews").select("id", { count: "exact", head: true }).eq("rating", rating);
        if (activeColumn) query = query.not("is_active", "is", false);
        if (productId && productHandle) {
          return query.or(`product_id.eq.${quotePostgrest(productId)},product_handle.eq.${quotePostgrest(productHandle)}`);
        }
        return productId ? query.eq("product_id", productId) : query.eq("product_handle", productHandle);
      };
      let counts = await Promise.all(stars.map((rating) => countStar(rating)));
      if (counts.some(({ error }) => missingReviewColumn(error) === "is_active")) {
        counts = await Promise.all(stars.map((rating) => countStar(rating, false)));
      }
      for (const [index, rating] of stars.entries()) {
        starCounts[rating] = counts[index].count ?? 0;
      }
    }
    const summary = summarizeRatingCounts(starCounts);

    try {
      revalidateStorefrontTag(CACHE_TAGS.reviews);
      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateAllCatalogPaths();
      if (existingReview.product_handle) {
        revalidatePath(`/product/${existingReview.product_handle}`);
      }
      revalidatePath(ADMIN_REVIEWS_PATH);
      revalidatePath(ADMIN_PRODUCTS_PATH);
    } catch {}

    return NextResponse.json({
      success: true,
      review: {
        ...updatedReview,
        image_urls: getReviewImages(updatedReview),
      },
      summary,
    });
  } catch (error) {
    if (error instanceof PublicRequestError) return publicError(error, requestLocale(req));
    console.error("PATCH /api/reviews/[id] error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors de la modification de l'avis." },
      { status: 500 }
    );
  } finally {
    await rollbackPhotos?.();
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdateReview(req, context);
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdateReview(req, context);
}
