import { randomUUID } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { DEFAULT_PILLAR_CATEGORIES, type AdminCategory } from "@/lib/cod-service";
import { CATEGORY_COVER_URL_ERROR, mapDbRowToAdminCategory, parseCategoryCoverUrl } from "@/lib/categories-service";
import { resolveChildStoreCategory } from "@/lib/teflook-categories";
import { offloadSingleImageToStorage } from "@/lib/storage-images";
import { COLLECTION_COVER_MAX_DIMENSION, COLLECTION_COVER_UPLOAD_LIMIT } from "@/lib/compress-image";
import { PublicRequestError, publicBody } from "@/lib/public-request";
import { deleteFromR2, r2Configured, uploadToR2 } from "@/lib/r2";
import {
  CACHE_TAGS,
  getCachedPublicCategoriesData,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ivyavsllykqiimnkteon.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COVER_PREFIX = "collections/covers/";

function describeCoverUploadError(error: unknown): { message: string; status: number } {
  const failure = error as {
    code?: string;
    cause?: { code?: string };
    name?: string;
    message?: string;
    $metadata?: { httpStatusCode?: number };
  } | null;
  const code = failure?.code || failure?.cause?.code || failure?.name;
  if (code === "R2_CONFIG" && failure?.message) {
    return { message: failure.message, status: 503 };
  }
  switch (code) {
    case "NoSuchBucket":
    case "InvalidBucketName":
      return { message: `Cloudflare R2 (${code}) : vérifiez R2_BUCKET_NAME et le compte associé à R2_ENDPOINT.`, status: 502 };
    case "AccessDenied":
    case "InvalidAccessKeyId":
    case "SignatureDoesNotMatch":
      return { message: `Cloudflare R2 (${code}) : vérifiez les identifiants et les droits d’écriture sur le bucket.`, status: 502 };
    case "AbortError":
    case "TimeoutError":
    case "ETIMEDOUT":
      return { message: "Cloudflare R2 : le délai d’envoi de l’image a expiré.", status: 504 };
    case "ENOTFOUND":
    case "EAI_AGAIN":
    case "ECONNREFUSED":
    case "ECONNRESET":
      return { message: `Cloudflare R2 (${code}) : vérifiez R2_ENDPOINT et la connexion HTTPS au compte R2.`, status: 502 };
    default: {
      const status = failure?.$metadata?.httpStatusCode;
      const detail = typeof status === "number" ? ` (HTTP ${status})` : "";
      return { message: `Cloudflare R2${detail} : impossible d’envoyer l’image. Vérifiez la configuration du stockage R2.`, status: 502 };
    }
  }
}

async function readCover(file: File) {
  if (file.type !== "image/webp" || file.size > COLLECTION_COVER_UPLOAD_LIMIT) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "RIFF" ||
      bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    return null;
  }
  try {
    const image = sharp(bytes, { limitInputPixels: COLLECTION_COVER_MAX_DIMENSION ** 2, failOn: "warning" });
    const { format, width, height, pages } = await image.metadata();
    if (format !== "webp" || !width || !height || width > COLLECTION_COVER_MAX_DIMENSION ||
        height > COLLECTION_COVER_MAX_DIMENSION || (pages ?? 1) > 1) return null;
    await image.stats();
    return bytes;
  } catch {
    return null;
  }
}

function removeCoverObject(key: string) {
  after(async () => {
    try {
      await deleteFromR2(key);
    } catch (error) {
      console.error("[categories] Cloudflare R2 cover cleanup failed:", error);
    }
  });
}

function getCategoriesReadClient() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getCategoriesWriteClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function revalidateStorefrontCategoryPaths() {
  try {
    revalidateStorefrontTag(CACHE_TAGS.categories);
    revalidateStorefrontTag(CACHE_TAGS.products);
    revalidateAllCatalogPaths();
  } catch {
    // ignore revalidation errors in non-standard contexts
  }
}

async function computeProductCountsByPillar(
  client: ReturnType<typeof getCategoriesReadClient>
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  try {
    let { data, error } = await client
      .from("products")
      .select("category_slug, category, category_slugs, is_active");

    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      const fallback = await client
        .from("products")
        .select("category_slug, category, is_active");
      data = fallback.data as typeof data;
      error = fallback.error;
    }

    if (error || !Array.isArray(data)) return counts;

    for (const row of data) {
      if (row.is_active === false) continue;

      const rawSlugs = new Set<string>();
      const primary = String(row.category_slug || row.category || "").trim();
      if (primary) rawSlugs.add(primary);

      const multi = (row as { category_slugs?: unknown }).category_slugs;
      if (Array.isArray(multi)) {
        for (const s of multi) {
          const clean = String(s || "").trim();
          if (clean) rawSlugs.add(clean);
        }
      }

      // Deduplicate canonical pillar keys per product so a product never double-counts the same pillar
      const countedKeys = new Set<string>();
      for (const slugVal of rawSlugs) {
        countedKeys.add(slugVal);
        const pillar = resolveChildStoreCategory(slugVal);
        if (pillar) {
          countedKeys.add(pillar);
        }
      }

      for (const k of countedKeys) {
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
  } catch {
    // ignore count errors
  }
  return counts;
}

async function fetchSortedCategories(
  client: ReturnType<typeof getCategoriesReadClient>
): Promise<{ rows: Record<string, unknown>[]; error: { message?: string; code?: string } | null }> {
  const ordered = await client
    .from("categories")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (!ordered.error) {
    return { rows: (ordered.data || []) as Record<string, unknown>[], error: null };
  }

  // Fallback if sort_order column isn't created yet
  if (ordered.error.code === "42703" || ordered.error.code === "PGRST204") {
    const fallback = await client
      .from("categories")
      .select("*")
      .order("created_at", { ascending: true });
    return {
      rows: (fallback.data || []) as Record<string, unknown>[],
      error: fallback.error,
    };
  }

  return { rows: [], error: ordered.error };
}

function buildSeedRowsForDefaults() {
  return DEFAULT_PILLAR_CATEGORIES.map((c, idx) => ({
    pillar_key: c.pillarKey || resolveChildStoreCategory(c.slug) || c.slug,
    slug: c.slug,
    name: c.name,
    name_ar: c.nameAr || "",
    subtitle: c.subtitle,
    description: c.description || "",
    icon_name: c.iconName || "Target",
    icon_url: c.iconUrl || "",
    badge_color: c.badgeColor || "#4B9393",
    image_url: "",
    sort_order: idx + 1,
    item_count: c.itemCount || 0,
    is_active: true,
  }));
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const adminRead = params.has("syncDefaults") || params.has("fresh");
  if (adminRead) {
    const auth = await requireAdminApiAuth(req);
    if (!auth.authorized) return auth.response;
  }

  try {
    const liveRead = [params.get("fresh"), params.get("syncDefaults")].some((value) => value === "true" || value === "1");
    if (!liveRead) {
      const cached = await getCachedPublicCategoriesData();
      return NextResponse.json(cached, {
        headers: adminRead ? NO_STORE_HEADERS : {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      });
    }

    const client = getCategoriesReadClient();

    const [{ rows, error }, countsMap] = await Promise.all([
      fetchSortedCategories(client),
      computeProductCountsByPillar(client),
    ]);

    if (error) {
      console.error("[GET /api/categories] Supabase read error:", error);
      // Graceful fallback to official defaults mapped with live counts
      const fallback = DEFAULT_PILLAR_CATEGORIES.map((c) =>
        mapDbRowToAdminCategory(c as unknown as Record<string, unknown>, countsMap)
      );
      return NextResponse.json(fallback, { status: 200, headers: NO_STORE_HEADERS });
    }

    if (rows.length === 0) {
      // Auto-seed the 6 official pillars if table is currently empty
      if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
        const seeded = await client
          .from("categories")
          .upsert(buildSeedRowsForDefaults(), { onConflict: "slug", ignoreDuplicates: true })
          .select("*");
        if (!seeded.error && Array.isArray(seeded.data) && seeded.data.length > 0) {
          revalidateStorefrontCategoryPaths();
          const mappedSeeded = (seeded.data as Record<string, unknown>[])
            .map((r) => mapDbRowToAdminCategory(r, countsMap))
            .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
          return NextResponse.json(mappedSeeded, { status: 200, headers: NO_STORE_HEADERS });
        }
      }

      const defaults = DEFAULT_PILLAR_CATEGORIES.map((c) =>
        mapDbRowToAdminCategory(c as unknown as Record<string, unknown>, countsMap)
      );
      return NextResponse.json(defaults, { status: 200, headers: NO_STORE_HEADERS });
    }

    const mapped = rows
      .filter((r) => r.is_active !== false)
      .map((r) => mapDbRowToAdminCategory(r, countsMap))
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

    return NextResponse.json(mapped, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[GET /api/categories] Unexpected error:", err);
    return NextResponse.json(DEFAULT_PILLAR_CATEGORIES, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  }
}

async function handleUpsertCategory(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canEdit = auth.isSuperAdmin || auth.permissions.categories.edit;
  if (!canEdit) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour modifier les catégories." },
      { status: 403 }
    );
  }

  const origin = req.headers.get("origin");
  const host = req.headers.get("host") ?? req.nextUrl.host;
  if ((origin && origin !== `${req.nextUrl.protocol}//${host}`) || req.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Origine de la requête invalide." }, { status: 403 });
  }

  try {
    let body;
    let cover: FormDataEntryValue | null = null;
    if (req.headers.get("content-type")?.startsWith("multipart/form-data;")) {
      const form = await publicBody(req, COLLECTION_COVER_UPLOAD_LIMIT + 64 * 1024, (request) => request.formData());
      const category = form.get("category");
      try {
        body = typeof category === "string" ? JSON.parse(category) : null;
      } catch {
        return NextResponse.json({ error: "Données de la collection invalides." }, { status: 400 });
      }
      cover = form.get("cover");
    } else {
      body = await req.json();
    }

    // Support one-click sync/reset to the 6 official pillars from Admin UI
    if (!cover && body?.action === "sync_official_pillars") {
      const writeClient = getCategoriesWriteClient(req);
      const { data, error } = await writeClient
        .from("categories")
        .upsert(buildSeedRowsForDefaults(), { onConflict: "slug" })
        .select("*");

      if (error) {
        return NextResponse.json(
          { error: `Erreur Supabase : ${error.message}` },
          { status: 500 }
        );
      }

      revalidateStorefrontCategoryPaths();
      const countsMap = await computeProductCountsByPillar(writeClient);
      const mapped = ((data || []) as Record<string, unknown>[])
        .map((r) => mapDbRowToAdminCategory(r, countsMap))
        .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
      return NextResponse.json({ success: true, categories: mapped }, { headers: NO_STORE_HEADERS });
    }

    const name = String(body?.name || "").trim();
    if (!name) {
      return NextResponse.json(
        { error: "Le nom du pilier est obligatoire." },
        { status: 400 }
      );
    }

    const slug = slugify(String(body?.slug || "")) || slugify(name);
    if (!slug) {
      return NextResponse.json(
        { error: "Identifiant d'URL (slug) invalide." },
        { status: 400 }
      );
    }

    const writeClient = getCategoriesWriteClient(req);
    const rawId = String(body?.id || "").trim();
    const isUuid = UUID_REGEX.test(rawId);

    const resolvedPillarKey =
      (typeof body?.pillarKey === "string" && body.pillarKey.trim()) ||
      resolveChildStoreCategory(slug) ||
      resolveChildStoreCategory(name) ||
      slug;

    const rawIconUrl = String(body?.iconUrl || "").trim();
    const rawCoverUrl: unknown = body?.imageUrl;
    const coverUrl = typeof rawCoverUrl === "string" && rawCoverUrl.trim()
      ? parseCategoryCoverUrl(rawCoverUrl)
      : null;
    if (rawCoverUrl !== undefined &&
        (typeof rawCoverUrl !== "string" || (rawCoverUrl.trim() && !coverUrl))) {
      return NextResponse.json({ error: CATEGORY_COVER_URL_ERROR }, { status: 400 });
    }
    const removeCover = body?.removeCover === true || (typeof rawCoverUrl === "string" && !rawCoverUrl.trim());
    if ((coverUrl && (cover !== null || removeCover)) || (cover !== null && removeCover)) {
      return NextResponse.json({ error: "Choisissez une seule action pour l’image de couverture." }, { status: 400 });
    }
    const changingCover = cover !== null || coverUrl !== null || removeCover;
    let coverBytes: Buffer | undefined;
    if (cover !== null) {
      const bytes = cover instanceof File ? await readCover(cover) : null;
      if (!bytes) {
        return NextResponse.json({ error: "L’image doit être un WebP fixe de 700 × 700 pixels maximum et de moins de 1 Mo." }, { status: 400 });
      }
      if (!r2Configured) {
        const missing = ["R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_PUBLIC_URL"]
          .filter((name) => !process.env[name]?.trim());
        const detail = missing.length ? `Variables manquantes (${missing.join(", ")}).` : "Vérifiez R2_PUBLIC_URL.";
        return NextResponse.json({ error: `Cloudflare R2 : ${detail}` }, { status: 503 });
      }
      coverBytes = bytes;
    }

    const safeIconRes = rawIconUrl
      ? await offloadSingleImageToStorage(rawIconUrl, {
          fileNameHint: `icon-${slug}`,
          folder: "categories",
        })
      : { url: "" };
    const dbPayload: Record<string, unknown> = {
      pillar_key: resolvedPillarKey,
      slug,
      name,
      ...(typeof body?.nameAr === "string" ? { name_ar: body.nameAr.trim() || null } : {}),
      subtitle: String(body?.subtitle || "Développement").trim(),
      description: String(body?.description || "").trim(),
      icon_name: String(body?.iconName || "Target").trim(),
      icon_url: safeIconRes.url,
      badge_color: String(body?.badgeColor || "#4B9393").trim(),
      sort_order: Number.isFinite(Number(body?.sortOrder))
        ? Math.max(1, Math.round(Number(body.sortOrder)))
        : 99,
      item_count: Number.isFinite(Number(body?.itemCount))
        ? Math.max(0, Math.round(Number(body.itemCount)))
        : 0,
      is_active: body?.isActive !== false,
      updated_at: new Date().toISOString(),
    };

    // Determine target row ID if editing an existing Supabase record
    let targetRowId: string | null = isUuid ? rawId : null;
    if (!targetRowId && typeof body?.originalSlug === "string" && body.originalSlug.trim()) {
      const { data: existingByOriginalSlug } = await writeClient
        .from("categories")
        .select("id")
        .eq("slug", body.originalSlug.trim())
        .maybeSingle();
      if (existingByOriginalSlug?.id) {
        targetRowId = String(existingByOriginalSlug.id);
      }
    }
    if (!targetRowId) {
      const { data: existingBySlug } = await writeClient
        .from("categories")
        .select("id")
        .eq("slug", slug)
        .maybeSingle();
      if (existingBySlug?.id) {
        targetRowId = String(existingBySlug.id);
      }
    }

    let previousCover: string | null = null;
    if (targetRowId && changingCover) {
      const { data, error } = await writeClient.from("categories").select("image_url").eq("id", targetRowId).single();
      if (error) {
        return NextResponse.json({ error: "Impossible de lire l’image actuelle de la collection." }, { status: 409 });
      }
      previousCover = data.image_url;
    }

    if (coverUrl || removeCover) dbPayload.image_url = coverUrl ?? "";
    const coverKey = coverBytes && `${COVER_PREFIX}${randomUUID()}.webp`;
    if (coverBytes && coverKey) {
      try {
        dbPayload.image_url = await uploadToR2({
          buffer: coverBytes,
          key: coverKey,
          contentType: "image/webp",
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        const { message, status } = describeCoverUploadError(error);
        console.error("[categories] Cloudflare R2 cover upload failed:", message);
        return NextResponse.json({ error: message }, { status });
      }
    }

    let write = targetRowId
      ? writeClient.from("categories").update(dbPayload).eq("id", targetRowId)
      : writeClient.from("categories").insert(dbPayload);
    if (targetRowId && changingCover) {
      // Reject concurrent cover edits made since reading the current URL.
      write = previousCover === null ? write.is("image_url", null) : write.eq("image_url", previousCover);
    }
    const result = await write.select("*").maybeSingle();

    if (!result.error && !result.data) {
      if (coverKey) removeCoverObject(coverKey);
      return NextResponse.json({ error: "La collection a changé. Actualisez la page et réessayez." }, { status: 409 });
    }

    if (result.error) {
      // A transport failure can occur after commit. Clean up only confirmed rejections.
      if (coverKey && /^[0-9A-Z]{5}$/.test(result.error.code)) removeCoverObject(coverKey);
      console.error("[POST /api/categories] Supabase save error:", result.error);
      if (result.error.code === "23505") {
        return NextResponse.json(
          { error: `Le slug "/${slug}" est déjà utilisé par un autre pilier.` },
          { status: 400 }
        );
      }
      if (result.error.code === "42703" || result.error.code === "PGRST204") {
        return NextResponse.json(
          {
            error:
              "Colonnes manquantes dans public.categories. Exécutez la migration SQL d'alignement des 6 piliers dans Supabase.",
          },
          { status: 500 }
        );
      }
      return NextResponse.json(
        { error: `Erreur Supabase : ${result.error.message}` },
        { status: 500 }
      );
    }

    revalidateStorefrontCategoryPaths();
    // Keep published R2 objects available because their URLs can be reused by other collections.
    const countsMap = await computeProductCountsByPillar(writeClient);
    const savedCategory: AdminCategory = mapDbRowToAdminCategory(
      result.data as Record<string, unknown>,
      countsMap
    );

    return NextResponse.json(
      { success: true, category: savedCategory },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof PublicRequestError) {
      return NextResponse.json({ error: err.fr }, { status: err.status });
    }
    console.error("[POST /api/categories] Unexpected error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erreur serveur lors de l'enregistrement de la catégorie.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleUpsertCategory(req);
}

export async function PUT(req: NextRequest) {
  return handleUpsertCategory(req);
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canDelete = auth.isSuperAdmin || auth.permissions.categories.delete;
  if (!canDelete) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour supprimer une catégorie." },
      { status: 403 }
    );
  }

  try {
    const id = req.nextUrl.searchParams.get("id")?.trim();
    const slug = req.nextUrl.searchParams.get("slug")?.trim();
    if (!id && !slug) {
      return NextResponse.json(
        { error: "Identifiant de catégorie manquant." },
        { status: 400 }
      );
    }

    const writeClient = getCategoriesWriteClient(req);
    const query =
      id && UUID_REGEX.test(id)
        ? writeClient.from("categories").delete().eq("id", id)
        : writeClient.from("categories").delete().eq("slug", slug || id || "");

    const { error } = await query;
    if (error) {
      return NextResponse.json(
        { error: `Erreur Supabase lors de la suppression : ${error.message}` },
        { status: 500 }
      );
    }

    revalidateStorefrontCategoryPaths();
    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[DELETE /api/categories] Error:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la suppression." },
      { status: 500 }
    );
  }
}
