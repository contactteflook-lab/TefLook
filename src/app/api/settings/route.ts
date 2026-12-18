import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import {
  DEFAULT_INSTAGRAM_URL,
  DEFAULT_SHIPPING_SETTINGS,
  DEFAULT_SITE_SETTINGS,
  normalizeInstagramUrl,
  normalizeShippingSettings,
  type WhatsAppPosition,
} from "@/lib/site-settings";
import {
  ADMIN_BASE_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_SHIPPING_PATH,
} from "@/lib/admin-config";
import {
  CACHE_TAGS,
  PUBLIC_CACHE_HEADERS,
  getCachedPublicSettingsData,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function getSupabaseReadClient() {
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

function getSupabaseWriteClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

function normalizePosition(pos: unknown): WhatsAppPosition {
  return pos === "left" ? "left" : "right";
}

export async function GET(req: NextRequest) {
  try {
    const fresh = req.nextUrl.searchParams.get("fresh") === "true";
    if (!fresh) {
      const cachedSettings = await getCachedPublicSettingsData();
      return NextResponse.json(cachedSettings, { headers: PUBLIC_CACHE_HEADERS });
    }

    const supabase = getSupabaseReadClient();
    const { data, error } = await supabase
      .from("site_settings")
      .select("whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url, shipping_settings, updated_at")
      .eq("id", "default")
      .maybeSingle();

    if (error) {
      console.error("GET /api/settings Supabase error:", error.message);
      return NextResponse.json(
        { error: "Erreur lors de la lecture des paramètres." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!data) {
      return NextResponse.json(DEFAULT_SITE_SETTINGS, { headers: NO_STORE_HEADERS });
    }

    return NextResponse.json(
      {
        whatsapp_phone:
          typeof data.whatsapp_phone === "string" && data.whatsapp_phone.trim().length > 0
            ? data.whatsapp_phone.trim()
            : DEFAULT_SITE_SETTINGS.whatsapp_phone,
        whatsapp_enabled: data.whatsapp_enabled !== false,
        whatsapp_position: normalizePosition(data.whatsapp_position),
        instagram_url:
          typeof data.instagram_url === "string"
            ? data.instagram_url.trim()
            : DEFAULT_INSTAGRAM_URL,
        shipping_settings: normalizeShippingSettings(data.shipping_settings),
        updated_at: data.updated_at,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("GET /api/settings unexpected error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la lecture des paramètres." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleUpsertSettings(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const supabase = getSupabaseWriteClient(req);

    // Fetch existing row to merge partial updates cleanly
    const { data: existing } = await supabase
      .from("site_settings")
      .select("*")
      .eq("id", "default")
      .maybeSingle();

    const isShippingOnlyUpdate =
      body.shipping_settings !== undefined && body.whatsapp_phone === undefined;

    const phoneRaw =
      typeof body.whatsapp_phone === "string"
        ? body.whatsapp_phone.trim()
        : existing?.whatsapp_phone || DEFAULT_SITE_SETTINGS.whatsapp_phone;

    if (!isShippingOnlyUpdate && !phoneRaw) {
      return NextResponse.json(
        { error: "Le numéro WhatsApp est obligatoire." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const enabled =
      body.whatsapp_enabled !== undefined
        ? Boolean(body.whatsapp_enabled)
        : existing?.whatsapp_enabled !== false;

    const position: WhatsAppPosition = normalizePosition(
      body.whatsapp_position ?? existing?.whatsapp_position
    );

    const instagramRaw =
      typeof body.instagram_url === "string"
        ? body.instagram_url.trim()
        : existing?.instagram_url ?? DEFAULT_INSTAGRAM_URL;
    const normalizedInstagram = instagramRaw ? normalizeInstagramUrl(instagramRaw) : "";

    const shippingSettings =
      body.shipping_settings !== undefined
        ? normalizeShippingSettings(body.shipping_settings)
        : normalizeShippingSettings(existing?.shipping_settings ?? DEFAULT_SHIPPING_SETTINGS);

    const payload: Record<string, unknown> = {
      id: "default",
      whatsapp_phone: phoneRaw,
      whatsapp_enabled: enabled,
      whatsapp_position: position,
      instagram_url: normalizedInstagram,
      shipping_settings: shippingSettings,
      updated_at: new Date().toISOString(),
    };

    let { data, error } = await supabase
      .from("site_settings")
      .upsert(payload, { onConflict: "id" })
      .select("*")
      .single();

    // Compatibility fallback if shipping_settings column hasn't been added yet and user only saved WhatsApp/Instagram
    if (
      error &&
      !isShippingOnlyUpdate &&
      (error.code === "42703" || error.message?.toLowerCase().includes("shipping_settings"))
    ) {
      const { shipping_settings: _ignored, ...legacyPayload } = payload;
      const retry = await supabase
        .from("site_settings")
        .upsert(legacyPayload, { onConflict: "id" })
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error("Supabase upsert site_settings error:", error.message);
      return NextResponse.json(
        {
          error: `Échec de la sauvegarde dans Supabase : ${error.message}`,
        },
        { status: error.code === "42501" ? 403 : 500, headers: NO_STORE_HEADERS }
      );
    }

    try {
      revalidateStorefrontTag(CACHE_TAGS.settings);
      revalidateAllCatalogPaths();
      revalidatePath(ADMIN_BASE_PATH);
      revalidatePath(ADMIN_SETTINGS_PATH);
      revalidatePath(ADMIN_SHIPPING_PATH);
    } catch {}

    return NextResponse.json(
      {
        success: true,
        data: {
          whatsapp_phone: data?.whatsapp_phone || phoneRaw,
          whatsapp_enabled: data?.whatsapp_enabled !== false,
          whatsapp_position: normalizePosition(data?.whatsapp_position ?? position),
          instagram_url:
            typeof data?.instagram_url === "string"
              ? data.instagram_url.trim()
              : normalizedInstagram,
          shipping_settings: normalizeShippingSettings(
            data?.shipping_settings ?? shippingSettings
          ),
          updated_at: data?.updated_at || (payload.updated_at as string),
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("POST/PUT /api/settings error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors de l'enregistrement des paramètres." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleUpsertSettings(req);
}

export async function PUT(req: NextRequest) {
  return handleUpsertSettings(req);
}
