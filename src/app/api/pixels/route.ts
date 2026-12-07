import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { ADMIN_PIXELS_PATH } from "@/lib/admin-config";
import {
  CACHE_TAGS,
  NO_STORE_HEADERS,
  PUBLIC_CACHE_HEADERS,
  getCachedTrackingPixelsData,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";
import {
  DEFAULT_TRACKING_PIXELS,
  normalizeTrackingPixelsConfig,
} from "@/lib/tracking-pixels";

export const runtime = "nodejs";

function getDbWriteClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = (err.code || "").toUpperCase();
  const msg = (err.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("tracking_pixels") ||
    msg.includes("does not exist")
  );
}

export async function GET(req: NextRequest) {
  try {
    const includePrivate = req.nextUrl.searchParams.get("includePrivate") === "true";

    if (includePrivate) {
      const auth = await requireAdminApiAuth(req);
      if (!auth.authorized) return auth.response;

      const db = getDbWriteClient(req);
      const { data, error } = await db
        .from("site_settings")
        .select("tracking_pixels, updated_at")
        .eq("id", "default")
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          return NextResponse.json(
            {
              pixels: DEFAULT_TRACKING_PIXELS,
              needsMigration: true,
            },
            { headers: NO_STORE_HEADERS }
          );
        }
        return NextResponse.json(
          { error: error.message, pixels: DEFAULT_TRACKING_PIXELS },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      const config = normalizeTrackingPixelsConfig({
        ...(data?.tracking_pixels || {}),
        updated_at: data?.updated_at,
      });

      return NextResponse.json(
        { pixels: config, needsMigration: false },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Public read: cached via Next.js unstable_cache (300s) with zero secrets exposed
    const publicPixels = await getCachedTrackingPixelsData();
    return NextResponse.json(
      { pixels: publicPixels },
      { headers: PUBLIC_CACHE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/pixels error:", err);
    return NextResponse.json(
      { pixels: DEFAULT_TRACKING_PIXELS },
      { headers: PUBLIC_CACHE_HEADERS }
    );
  }
}

async function handleUpsertPixels(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canEdit =
    auth.isSuperAdmin ||
    auth.permissions.funnel_analytics.edit ||
    auth.permissions.whatsapp_support.edit ||
    auth.permissions.products.edit ||
    auth.permissions.orders.edit;

  if (!canEdit) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour modifier les pixels." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Corps JSON invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const normalized = normalizeTrackingPixelsConfig(body);
    const { updated_at: _unused, ...trackingPixelsJson } = normalized;

    const db = getDbWriteClient(req);
    const { data: existing } = await db
      .from("site_settings")
      .select("id, whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url")
      .eq("id", "default")
      .maybeSingle();

    const upsertPayload = {
      id: "default",
      whatsapp_phone: existing?.whatsapp_phone || "+212600000000",
      whatsapp_enabled: existing?.whatsapp_enabled !== false,
      whatsapp_position: existing?.whatsapp_position || "right",
      instagram_url: existing?.instagram_url || "https://instagram.com/teflook",
      tracking_pixels: trackingPixelsJson,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await db
      .from("site_settings")
      .upsert(upsertPayload, { onConflict: "id" })
      .select("tracking_pixels, updated_at")
      .single();

    if (error) {
      if (isMissingColumnError(error)) {
        return NextResponse.json(
          {
            error:
              "La colonne tracking_pixels est absente de public.site_settings. Exécutez la migration SQL 20261207010000_tracking_pixels.sql dans Supabase.",
            needsMigration: true,
          },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    revalidateStorefrontTag(CACHE_TAGS.pixels);
    revalidateAllCatalogPaths();
    try {
      revalidatePath("/", "layout");
      revalidatePath(ADMIN_PIXELS_PATH);
    } catch {}

    const saved = normalizeTrackingPixelsConfig({
      ...(data?.tracking_pixels || trackingPixelsJson),
      updated_at: data?.updated_at,
    });

    return NextResponse.json(
      { success: true, pixels: saved },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST/PUT /api/pixels error:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de l'enregistrement des pixels." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleUpsertPixels(req);
}

export async function PUT(req: NextRequest) {
  return handleUpsertPixels(req);
}
