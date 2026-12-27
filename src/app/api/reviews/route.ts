import type { ProductReview } from "@/lib/reviews-service";
import { listPage, listPagination, quotePostgrest } from "@/lib/list-pagination";
import { after, NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { limitPublicRequests, publicBody, publicError, PublicRequestError, requestLocale } from "@/lib/public-request";
import { sendAdminPushNotification } from "@/lib/admin-push-server";
import { getReviewImages, isReviewEmail } from "@/lib/reviews-service";
import {
  withReviewProjection,
  getSupabaseAdmin,
  MAX_REVIEW_IMAGES,
  missingReviewColumn,
  normalizeUrlList,
  removeReviewImages,
  reviewImageFiles,
  reviewPhotoSchemaError,
  signReviewToken,
  uploadReviewImages,
  validReviewContent,
  MAX_UPLOAD_SIZE_BYTES,
} from "@/lib/review-server";
import { ADMIN_PRODUCTS_PATH, ADMIN_REVIEWS_PATH } from "@/lib/admin-config";
import {
  CACHE_TAGS,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function revalidateReviewPaths(productHandle?: string | null) {
  try {
    revalidateStorefrontTag(CACHE_TAGS.reviews);
    revalidateStorefrontTag(CACHE_TAGS.products);
    revalidateAllCatalogPaths();
    if (productHandle) {
      revalidatePath(`/product/${productHandle}`);
    }
    revalidatePath(ADMIN_REVIEWS_PATH);
    revalidatePath(ADMIN_PRODUCTS_PATH);
  } catch (e) {
    console.warn("revalidatePath warning:", e);
  }
}

export async function GET(req: NextRequest) {
  const forNotifications = req.nextUrl.searchParams.get("notificationFeed") === "true";
  if (forNotifications) {
    const auth = await requireAdminApiAuth(req);
    if (!auth.authorized) return auth.response;
  }

  try {
    const supabase = getSupabaseAdmin();
    if (forNotifications) {
      const recentReviews = () => supabase.from("product_reviews")
        .select("id,author_name,rating,created_at").order("created_at", { ascending: false }).limit(8);
      let result = await recentReviews().neq("is_active", false);
      if (missingReviewColumn(result.error) === "is_active") {
        result = await recentReviews();
      }
      if (result.error) throw result.error;
      return NextResponse.json(result.data, { headers: NO_STORE_HEADERS });
    }

    const { searchParams } = new URL(req.url);
    const productId = searchParams.get("productId");
    const handle = searchParams.get("handle");
    const wantInactive = searchParams.get("includeInactive") === "true";

    let allowInactive = false;
    if (wantInactive) {
      const auth = await requireAdminApiAuth(req);
      allowInactive = auth.authorized;
    }

    const pagination = listPagination(searchParams);
    const { data, error } = await withReviewProjection((columns, hasVisibility) => {
      let query = supabase.from("product_reviews").select(columns)
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(pagination.from, pagination.to);
      if (!allowInactive && hasVisibility) query = query.eq("is_active", true);
      if (productId && handle) {
        query = query.or(`product_id.eq.${quotePostgrest(productId)},product_handle.eq.${quotePostgrest(handle)}`);
      } else if (productId) {
        const value = quotePostgrest(productId);
        query = query.or(`product_id.eq.${value},product_handle.eq.${value}`);
      } else if (handle) {
        query = query.eq("product_handle", handle);
      }
      return query.overrideTypes<ProductReview[], { merge: false }>();
    });
    if (error) {
      console.warn("GET /api/reviews Supabase error:", error.message);
      return NextResponse.json([], { headers: NO_STORE_HEADERS });
    }
    const { rows, headers } = listPage(data ?? [], pagination, NO_STORE_HEADERS);
    return NextResponse.json(rows.map((row) => ({
      ...row,
      is_active: row.is_active !== false,
      created_at: row.created_at ?? "",
      image_urls: getReviewImages(row),
    })), { headers });
  } catch (error) {
    console.error("GET /api/reviews error:", error);
    if (forNotifications) {
      return NextResponse.json({ error: "Avis indisponibles." }, { status: 502, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json([], { headers: NO_STORE_HEADERS });
  }
}

export async function POST(req: NextRequest) {
  const limited = limitPublicRequests(req, "reviews", 10);
  if (limited) return limited;
  let rollbackPhotos: (() => Promise<void>) | undefined;
  try {
    const supabase = createServiceRoleSupabaseClient();
    const contentType = req.headers.get("content-type") || "";

    let productId = "";
    let productHandle = "";
    let authorName = "";
    let reviewEmail = "";
    let authorRole = "Parent";
    let comment = "";
    let rating = 5;
    let requestedVerified: unknown;
    let requestedActive: unknown;
    let imageUrls: string[] = [];
    let imageFiles: File[] = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await publicBody(req, MAX_UPLOAD_SIZE_BYTES * MAX_REVIEW_IMAGES + 64 * 1024,
        (request) => request.formData());
      productId = String(formData.get("productId") || formData.get("product_id") || "").trim();
      productHandle =
        String(formData.get("productHandle") || formData.get("product_handle") || "").trim() ||
        productId;
      authorName = String(formData.get("authorName") || formData.get("author_name") || "").trim();
      authorRole =
        String(formData.get("authorRole") || formData.get("author_role") || "").trim() || "Parent";
      comment = String(formData.get("comment") || "").trim();
      rating = Number(formData.get("rating") ?? 5);
      requestedVerified = formData.get("isVerified");
      requestedActive = formData.get("isActive") ?? formData.get("is_active");

      imageFiles = reviewImageFiles(formData);

      const email = formData.get("email");
      reviewEmail = typeof email === "string" ? email.trim() : "";
      const existingUrl = formData.get("imageUrl");
      imageUrls = normalizeUrlList(formData.getAll("imageUrls"), existingUrl);
    } else {
      const body = await publicBody(req, 32 * 1024, (request) => request.json());
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new PublicRequestError(400, "Avis invalide.", "التقييم غير صالح.");
      }
      productId = String(body.productId || body.product_id || "").trim();
      productHandle =
        String(body.productHandle || body.product_handle || "").trim() || productId;
      authorName = String(body.authorName || body.author_name || "").trim();
      authorRole = String(body.authorRole || body.author_role || "").trim() || "Parent";
      comment = String(body.comment || "").trim();
      reviewEmail = typeof body.email === "string" ? body.email.trim() : "";
      rating = Number(body.rating ?? 5);
      requestedVerified = body.isVerified;
      requestedActive = body.isActive ?? body.is_active;
      imageUrls = normalizeUrlList(
        body.imageUrls ?? body.image_urls,
        body.imageUrl ?? body.image_url
      );
    }

    if (!productId || productId.length > 128 || !validReviewContent(authorName, authorRole, comment, rating)) {
      return NextResponse.json(
        { error: "Le produit, le nom et le commentaire sont obligatoires." },
        { status: 400 }
      );
    }

    const adminSubmission = req.nextUrl.searchParams.get("admin") === "true";
    const crossSite = req.headers.get("sec-fetch-site") === "cross-site";
    const elevated = (adminSubmission || requestedVerified != null || requestedActive != null) && !crossSite
      ? await requireAdminApiAuth(req) : null;
    const canModerate = elevated?.authorized && (elevated.isSuperAdmin || elevated.permissions.reviews.edit);
    if (adminSubmission && !canModerate) {
      if (elevated && !elevated.authorized) return elevated.response;
      return NextResponse.json({ error: "Permissions insuffisantes pour ajouter un avis." }, { status: 403 });
    }
    if ((!canModerate || reviewEmail) && !isReviewEmail(reviewEmail)) {
      throw new PublicRequestError(400, "Saisissez une adresse e-mail valide.", "أدخل عنوان بريد إلكتروني صالحًا.");
    }
    const isVerified = Boolean(canModerate && (requestedVerified === true || requestedVerified === "true"));
    const isActive = !(canModerate && (requestedActive === false || requestedActive === "false"));
    const { data: product, error: productError } = await supabase.from("products")
      .select("id, handle, slug, is_active").eq("id", productId).maybeSingle();
    if (productError) throw productError;
    if (!product || (!canModerate && product.is_active !== true)) {
      throw new PublicRequestError(404, "Produit indisponible.", "المنتج غير متاح.");
    }
    productHandle = String(product.handle || product.slug || product.id);
    if (!canModerate) imageUrls = [];

    if (imageUrls.length + imageFiles.length > MAX_REVIEW_IMAGES) {
      return NextResponse.json(
        { error: `Maximum ${MAX_REVIEW_IMAGES} photos par avis.` },
        { status: 400 }
      );
    }
    if (imageFiles.length > 0) {
      const uploaded = await uploadReviewImages(supabase, imageFiles, productHandle);
      rollbackPhotos = () => removeReviewImages(supabase, uploaded);
      imageUrls.push(...uploaded.map(({ url }) => url));
    }

    const basePayload: Record<string, unknown> = {
      product_id: productId,
      product_handle: productHandle,
      author_name: authorName,
      author_role: authorRole,
      rating,
      comment,
      is_verified: isVerified,
    };

    if (imageUrls.length > 0) {
      basePayload.image_urls = imageUrls;
      basePayload.image_url = imageUrls[0];
    }

    const payloadWithActive: Record<string, unknown> = {
      ...basePayload,
      is_active: isActive,
    };

    let { data, error } = await (reviewEmail
      ? supabase.rpc("create_review_with_contact", { p_review: payloadWithActive, p_email: reviewEmail })
      : supabase.from("product_reviews").insert([payloadWithActive]).select("id,created_at")
    ).single<{ id: string; created_at: string | null }>();

    // The legacy schema can only save published reviews.
    if (!reviewEmail && isActive && missingReviewColumn(error) === "is_active") {
      const retry = await supabase
        .from("product_reviews")
        .insert([basePayload])
        .select("id,created_at")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      console.error("POST /api/reviews insert error:", error);
      const missing = missingReviewColumn(error);
      return NextResponse.json(
        {
          error: reviewPhotoSchemaError(missing) ?? (missing === "is_active"
            ? "Impossible d’enregistrer un avis masqué. La colonne is_active de product_reviews est indisponible."
            : "Erreur lors de l'enregistrement de l'avis dans la base."),
        },
        { status: 500 }
      );
    }
    rollbackPhotos = undefined;

    const editToken = signReviewToken(data.id);
    revalidateReviewPaths(productHandle);

    const reviewExcerpt = String(basePayload.comment || "").trim().slice(0, 100);
    after(() => sendAdminPushNotification({
      eventType: "reviews",
      title: `Nouveau commentaire • ${basePayload.author_name || "Client"}`,
      body: `${basePayload.rating}/5 ★ — ${reviewExcerpt || "Nouvel avis produit"}`,
      icon: "https://teflook.com/logo-icon.png",
      badge: "https://teflook.com/logo-icon.png",
      url: "https://teflook.com/tl-k9x4m-control-7v2p/reviews",
      tag: `review-${data.id}`,
      vibrate: [200, 100, 200],
      actions: [{ action: "view", title: "Voir l'avis" }],
    }).catch((err) => console.error("Review push notification error:", err)));

    return NextResponse.json({
      success: true,
      editToken,
      review: {
        ...payloadWithActive,
        ...data,
        created_at: data.created_at || new Date().toISOString(),
        image_urls: imageUrls,
      },
    });
  } catch (error) {
    if (error instanceof PublicRequestError) return publicError(error, requestLocale(req));
    console.error("POST /api/reviews error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors de la publication de l'avis." },
      { status: 500 }
    );
  } finally {
    await rollbackPhotos?.();
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canDelete = auth.isSuperAdmin || auth.permissions.reviews.delete;
  if (!canDelete) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour supprimer un avis." },
      { status: 403 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Identifiant manquant." }, { status: 400 });
    }

    const { error } = await supabase.from("product_reviews").delete().eq("id", id);

    if (error) {
      console.error("DELETE /api/reviews error:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    revalidateReviewPaths();
    return NextResponse.json({ success: true, id });
  } catch (error) {
    console.error("DELETE /api/reviews error:", error);
    return NextResponse.json({ error: "Erreur lors de la suppression." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canEdit = auth.isSuperAdmin || auth.permissions.reviews.edit;
  if (!canEdit) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour modifier un avis." },
      { status: 403 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const body = await req.json();
    const { id } = body;

    if (!id) {
      return NextResponse.json({ error: "Identifiant manquant." }, { status: 400 });
    }

    const updates: Record<string, unknown> = {};

    if (body.is_verified !== undefined || body.isVerified !== undefined) {
      updates.is_verified = Boolean(body.is_verified ?? body.isVerified);
    }
    if (body.is_active !== undefined || body.isActive !== undefined) {
      updates.is_active = Boolean(body.is_active ?? body.isActive);
    }
    if (typeof body.productId === "string" && body.productId.trim()) {
      updates.product_id = body.productId.trim();
    }
    if (typeof body.productHandle === "string" && body.productHandle.trim()) {
      updates.product_handle = body.productHandle.trim();
    }
    if (typeof body.authorName === "string" && body.authorName.trim()) {
      updates.author_name = body.authorName.trim();
    }
    if (typeof body.authorRole === "string") {
      updates.author_role = body.authorRole.trim() || "Parent";
    }
    if (body.rating !== undefined) {
      updates.rating = Math.max(1, Math.min(5, Math.round(Number(body.rating) || 5)));
    }
    if (typeof body.comment === "string" && body.comment.trim()) {
      updates.comment = body.comment.trim();
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: "Aucune modification fournie." },
        { status: 400 }
      );
    }

    const { data, error } = await withReviewProjection((columns) => supabase
      .from("product_reviews").update(updates).eq("id", id)
      .select(columns).single().overrideTypes<ProductReview, { merge: false }>());

    if (error) {
      if (missingReviewColumn(error) === "is_active") {
        return NextResponse.json(
          {
            error:
              "La colonne is_active est manquante dans Supabase. Exécutez la migration SQL dans Supabase SQL Editor.",
          },
          { status: 500 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    revalidateReviewPaths(data?.product_handle);

    return NextResponse.json(
      {
        success: true,
        review: {
          ...data,
          is_active: data.is_active !== false,
          image_urls: getReviewImages(data),
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Erreur serveur.",
      },
      { status: 500 }
    );
  }
}
