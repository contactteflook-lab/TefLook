import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { limitPublicRequests, publicBody, publicError, PublicRequestError, requestLocale } from "@/lib/public-request";
import { sendAdminPushNotification } from "@/lib/admin-push-server";
import { getReviewImages } from "@/lib/reviews-service";
import {
  getSupabaseAdmin,
  MAX_REVIEW_IMAGES,
  normalizeUrlList,
  signReviewToken,
  uploadReviewImage,
  validReviewContent,
  MAX_UPLOAD_SIZE_BYTES,
} from "@/lib/review-server";
import { ADMIN_PRODUCTS_PATH, ADMIN_REVIEWS_PATH } from "@/lib/admin-config";
import {
  CACHE_TAGS,
  PUBLIC_CACHE_HEADERS,
  getCachedPublicReviewsData,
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
      if (result.error && (result.error.code === "42703" || result.error.code === "PGRST204")) {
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

    if (!allowInactive) {
      let cachedReviews = await getCachedPublicReviewsData();
      if (productId && handle) {
        const pidLower = productId.toLowerCase();
        const hLower = handle.toLowerCase();
        cachedReviews = cachedReviews.filter(
          (r) =>
            String(r.product_id || "").toLowerCase() === pidLower ||
            String(r.product_handle || "").toLowerCase() === hLower
        );
      } else if (productId) {
        const pidLower = productId.toLowerCase();
        cachedReviews = cachedReviews.filter(
          (r) =>
            String(r.product_id || "").toLowerCase() === pidLower ||
            String(r.product_handle || "").toLowerCase() === pidLower
        );
      } else if (handle) {
        const hLower = handle.toLowerCase();
        cachedReviews = cachedReviews.filter(
          (r) => String(r.product_handle || "").toLowerCase() === hLower
        );
      }

      const normalized = cachedReviews.map((row) => ({
        ...row,
        is_active: row.is_active !== false,
        created_at: row.created_at ?? "",
        image_urls: getReviewImages(row),
      }));

      return NextResponse.json(normalized, { headers: PUBLIC_CACHE_HEADERS });
    }

    let query = supabase
      .from("product_reviews")
      .select("*")
      .order("created_at", { ascending: false });

    if (!allowInactive) {
      // Only return visible reviews on public storefront endpoints (null treated as true pre-migration)
      query = query.neq("is_active", false);
    }

    if (productId && handle) {
      query = query.or(`product_id.eq.${productId},product_handle.eq.${handle}`);
    } else if (productId) {
      query = query.or(`product_id.eq.${productId},product_handle.eq.${productId}`);
    } else if (handle) {
      query = query.eq("product_handle", handle);
    }

    let { data, error } = await query;

    // Fallback if is_active column hasn't been added via SQL migration yet
    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      let fallbackQuery = supabase
        .from("product_reviews")
        .select("*")
        .order("created_at", { ascending: false });

      if (productId && handle) {
        fallbackQuery = fallbackQuery.or(`product_id.eq.${productId},product_handle.eq.${handle}`);
      } else if (productId) {
        fallbackQuery = fallbackQuery.or(`product_id.eq.${productId},product_handle.eq.${productId}`);
      } else if (handle) {
        fallbackQuery = fallbackQuery.eq("product_handle", handle);
      }

      const fallbackRes = await fallbackQuery;
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) {
      console.warn("GET /api/reviews Supabase error:", error.message);
      return NextResponse.json([], { headers: NO_STORE_HEADERS });
    }

    const normalized = (data || [])
      .filter((row) => allowInactive || row.is_active !== false)
      .map((row) => ({
        ...row,
        is_active: row.is_active !== false,
        created_at: row.created_at ?? "",
        image_urls: getReviewImages(row),
      }));

    return NextResponse.json(normalized, { headers: NO_STORE_HEADERS });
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
  try {
    const supabase = createServiceRoleSupabaseClient();
    const contentType = req.headers.get("content-type") || "";

    let productId = "";
    let productHandle = "";
    let authorName = "";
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

      const rawFiles = [...formData.getAll("images"), ...formData.getAll("image")];
      imageFiles = rawFiles.filter(
        (entry): entry is File => entry instanceof File && entry.size > 0
      );

      if (imageFiles.length > MAX_REVIEW_IMAGES) {
        return NextResponse.json(
          { error: `Maximum ${MAX_REVIEW_IMAGES} photos par avis.` },
          { status: 400 }
        );
      }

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

    const elevated = (requestedVerified != null || requestedActive != null) &&
      req.headers.get("sec-fetch-site") !== "cross-site"
      ? await requireAdminApiAuth(req) : null;
    const canModerate = elevated?.authorized && (elevated.isSuperAdmin || elevated.permissions.reviews.edit);
    const isVerified = Boolean(canModerate && (requestedVerified === true || requestedVerified === "true"));
    const isActive = Boolean(canModerate && (requestedActive === true || requestedActive === "true"));
    const { data: product, error: productError } = await supabase.from("products")
      .select("id, handle, slug, is_active").eq("id", productId).maybeSingle();
    if (productError) throw productError;
    if (!product || (!canModerate && product.is_active !== true)) {
      throw new PublicRequestError(404, "Produit indisponible.", "المنتج غير متاح.");
    }
    productHandle = String(product.handle || product.slug || product.id);
    if (!canModerate) imageUrls = [];

    if (imageFiles.length > 0) {
      const uploaded = await Promise.all(
        imageFiles.map((file, idx) =>
          uploadReviewImage(supabase, file, productHandle || productId, idx)
        )
      );
      const failed = uploaded.find((res) => res.error);
      if (failed?.error) {
        return NextResponse.json({ error: failed.error }, { status: 500 });
      }
      const uploadedUrls = uploaded
        .map((res) => res.url)
        .filter((u): u is string => Boolean(u));
      imageUrls = [...imageUrls, ...uploadedUrls].slice(0, MAX_REVIEW_IMAGES);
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

    let { data, error } = await supabase
      .from("product_reviews")
      .insert([payloadWithActive])
      .select()
      .single();

    // If is_active column is missing and visibility defaults to true, allow customer submission gracefully
    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      if (!isActive) {
        return NextResponse.json(
          {
            error:
              "La colonne is_active est manquante dans Supabase. Exécutez la migration SQL pour enregistrer un avis masqué.",
          },
          { status: 500 }
        );
      }
      const retry = await supabase
        .from("product_reviews")
        .insert([basePayload])
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      console.error("POST /api/reviews insert error:", error);
      return NextResponse.json(
        { error: "Erreur lors de l'enregistrement de l'avis dans la base." },
        { status: 500 }
      );
    }

    const editToken = signReviewToken(data.id);
    revalidateReviewPaths(productHandle);

    const reviewExcerpt = String(data.comment || "").trim().slice(0, 100);
    await sendAdminPushNotification({
      eventType: "reviews",
      title: `Nouveau commentaire • ${data.author_name || "Client"}`,
      body: `${data.rating}/5 ★ — ${reviewExcerpt || "Nouvel avis produit"}`,
      icon: "https://teflook.com/logo-icon.png",
      badge: "https://teflook.com/logo-icon.png",
      url: "https://teflook.com/tl-k9x4m-control-7v2p/reviews",
      tag: `review-${data.id}`,
      vibrate: [200, 100, 200],
      actions: [{ action: "view", title: "Voir l'avis" }],
    }).catch((err) => console.error("Review push notification error:", err));

    return NextResponse.json({
      success: true,
      editToken,
      review: {
        ...data,
        is_active: data.is_active !== false,
        created_at: data.created_at || new Date().toISOString(),
        image_urls: getReviewImages(data),
      },
    });
  } catch (error) {
    if (error instanceof PublicRequestError) return publicError(error, requestLocale(req));
    console.error("POST /api/reviews error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors de la publication de l'avis." },
      { status: 500 }
    );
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

    const { data, error } = await supabase
      .from("product_reviews")
      .update(updates)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      if (error.code === "42703" || error.code === "PGRST204") {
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
