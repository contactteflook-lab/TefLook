import { NextRequest, NextResponse } from "next/server";
import {
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import {
  getVapidConfig,
  normalizeWebPushEndpoint,
  sendTestPushToEndpoint,
} from "@/lib/admin-push-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const msg = (err.message || "").toLowerCase();
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

function isRlsPolicyError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const msg = (err.message || "").toLowerCase();
  return err.code === "42501" || msg.includes("row-level security");
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const vapid = getVapidConfig();

  try {
    const supabaseAdmin = createServiceRoleSupabaseClient();
    const { data, error } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .select(
        "id, endpoint, notify_orders, notify_messages, notify_reviews, notify_stock, is_enabled, updated_at"
      )
      .eq("user_id", auth.userId)
      .order("updated_at", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          {
            configured: vapid.configured,
            publicKey: vapid.publicKey,
            needsMigration: true,
            subscriptions: [],
            preferences: {
              notify_orders: true,
              notify_messages: true,
              notify_reviews: true,
              notify_stock: true,
              is_enabled: true,
            },
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const latest = data?.[0];
    return NextResponse.json(
      {
        configured: vapid.configured,
        publicKey: vapid.publicKey,
        needsMigration: false,
        subscriptions: data || [],
        preferences: latest
          ? {
              notify_orders: latest.notify_orders,
              notify_messages: latest.notify_messages,
              notify_reviews: latest.notify_reviews,
              notify_stock: latest.notify_stock,
              is_enabled: latest.is_enabled,
            }
          : {
              notify_orders: true,
              notify_messages: true,
              notify_reviews: true,
              notify_stock: true,
              is_enabled: true,
            },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/admin/push exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors du chargement des notifications." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const supabaseAdmin = createServiceRoleSupabaseClient();

    if (body?.action === "test") {
      const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
      if (!endpoint) {
        return NextResponse.json(
          { error: "Endpoint de souscription requis pour le test." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const { data: sub } = await supabaseAdmin
        .from("admin_push_subscriptions")
        .select("endpoint, p256dh, auth")
        .eq("user_id", auth.userId)
        .eq("endpoint", endpoint)
        .maybeSingle();

      if (!sub) {
        return NextResponse.json(
          { error: "Souscription introuvable pour cet appareil." },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }
      const result = await sendTestPushToEndpoint(sub);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error || "Impossible d'envoyer la notification test." },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
    }

    const subscription = body?.subscription;
    const endpoint = typeof subscription?.endpoint === "string"
      ? normalizeWebPushEndpoint(subscription.endpoint.trim())
      : null;
    const p256dh =
      typeof subscription?.keys?.p256dh === "string"
        ? subscription.keys.p256dh.trim()
        : "";
    const authKey =
      typeof subscription?.keys?.auth === "string"
        ? subscription.keys.auth.trim()
        : "";

    if (!endpoint || !p256dh || !authKey) {
      return NextResponse.json(
        { error: "Objet PushSubscription invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const prefs = body?.preferences || {};
    const fields = {
      user_email: auth.email,
      p256dh,
      auth: authKey,
      notify_orders: typeof prefs.notify_orders === "boolean" ? prefs.notify_orders : true,
      notify_messages:
        typeof prefs.notify_messages === "boolean" ? prefs.notify_messages : true,
      notify_reviews: typeof prefs.notify_reviews === "boolean" ? prefs.notify_reviews : true,
      notify_stock: typeof prefs.notify_stock === "boolean" ? prefs.notify_stock : true,
      is_enabled: typeof prefs.is_enabled === "boolean" ? prefs.is_enabled : true,
      user_agent: req.headers.get("user-agent")?.slice(0, 240) || null,
      updated_at: new Date().toISOString(),
    };

    const columns = "id, endpoint, notify_orders, notify_messages, notify_reviews, notify_stock, is_enabled";
    let { data: saved, error } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .insert({ ...fields, user_id: auth.userId, endpoint })
      .select(columns).maybeSingle();

    if (error?.code === "23505") {
      ({ data: saved, error } = await supabaseAdmin
        .from("admin_push_subscriptions")
        .update(fields).eq("endpoint", endpoint).eq("user_id", auth.userId)
        .select(columns).maybeSingle());
      if (!error && !saved) {
        return NextResponse.json({ error: "Cette souscription appartient à un autre compte." },
          { status: 409, headers: NO_STORE_HEADERS });
      }
    }

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          { error: "Table admin_push_subscriptions manquante.", needsMigration: true },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
      if (isRlsPolicyError(error)) {
        return NextResponse.json(
          {
            error:
              "Accès serveur refusé sur admin_push_subscriptions. Vérifiez la configuration Supabase.",
            needsMigration: true,
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, subscription: saved },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/push exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de l'enregistrement de la souscription." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const prefs = body?.preferences || body || {};
    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof prefs.notify_orders === "boolean") updates.notify_orders = prefs.notify_orders;
    if (typeof prefs.notify_messages === "boolean") updates.notify_messages = prefs.notify_messages;
    if (typeof prefs.notify_reviews === "boolean") updates.notify_reviews = prefs.notify_reviews;
    if (typeof prefs.notify_stock === "boolean") updates.notify_stock = prefs.notify_stock;
    if (typeof prefs.is_enabled === "boolean") updates.is_enabled = prefs.is_enabled;

      const supabaseAdmin = createServiceRoleSupabaseClient();
    const { error } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .update(updates)
      .eq("user_id", auth.userId);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("PATCH /api/admin/push exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la mise à jour des préférences." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const url = new URL(req.url);
    const endpoint = url.searchParams.get("endpoint")?.trim() || "";
    const supabaseAdmin = createServiceRoleSupabaseClient();

    const query = supabaseAdmin
      .from("admin_push_subscriptions")
      .delete()
      .eq("user_id", auth.userId);

    const { error } = endpoint ? await query.eq("endpoint", endpoint) : await query;
    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("DELETE /api/admin/push exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la désinscription." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
