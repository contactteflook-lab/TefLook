import { randomBytes } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { ADMIN_ORDERS_PATH } from "@/lib/admin-config";
import { sendAdminPushNotification } from "@/lib/admin-push-server";
import { getSupabaseAdmin } from "@/lib/review-server";
import { captureNewsletterSubscriber } from "@/lib/newsletter-capture";
import { isLegacyBundleLine } from "@/lib/legacy-order-items";
import { applyOrderStockAdjustment } from "@/lib/order-stock";
import { sendShippingNotifications } from "@/lib/whatsapp-server";
import { ORDER_REFERENCE } from "@/lib/order-confirmation";
import { createOrderConfirmationSession, ORDER_CONFIRMATION_COOKIE, ORDER_CONFIRMATION_MAX_AGE } from "@/lib/order-confirmation-session";
import { CACHE_TAGS, revalidateAllCatalogPaths, revalidateStorefrontTag } from "@/lib/storefront-cache";
import {
  isMissingOrderColumnError,
  mapRowToCODOrder,
  type CODOrder,
} from "@/lib/cod-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("GET /api/orders Supabase error:", error.message);
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json((data || []).map(mapRowToCODOrder), {
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    console.error("GET /api/orders exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des commandes." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<CODOrder>;
    if (Array.isArray(body.items) && body.items.some((item) => isLegacyBundleLine(item))) {
      return NextResponse.json(
        { error: "Un article de votre panier est indisponible. Veuillez actualiser la page." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const supabase = getSupabaseAdmin();

    const orderId = body.id || `CMD-${randomBytes(8).toString("hex").toUpperCase()}`;
    if (typeof orderId !== "string" || orderId.length > 64 || !ORDER_REFERENCE.test(orderId)) {
      return NextResponse.json({ error: "Référence de commande invalide." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const createdAt = new Date().toISOString();
    const session = createOrderConfirmationSession(orderId, createdAt);
    const corePayload = {
      id: orderId,
      created_at: createdAt,
      customer_name: body.customerName || "",
      customer_phone: body.customerPhone || "",
      customer_city: body.customerCity || "",
      customer_address: body.customerAddress || "",
      notes: body.notes || null,
      items: body.items || [],
      total_mad: Number(body.totalMad || 0),
      status: "pending",
      payment_method: "COD",
    };

    const customFieldsObj =
      body.customFields && typeof body.customFields === "object"
        ? { ...body.customFields, __stock_deducted: true }
        : { __stock_deducted: true };

    const fullPayload = {
      ...corePayload,
      shipping_fee: Number(body.shippingFee || 0),
      total_amount: Number(body.totalMad || 0),
      coupon_code: body.couponCode ? String(body.couponCode).trim().toUpperCase() : null,
      discount_mad: Number(body.discountMad || 0),
      custom_fields: customFieldsObj,
      custom_fields_summary: body.customFieldsSummary || [],
    };

    let { data, error } = await supabase
      .from("orders")
      .insert([{
        ...fullPayload, checkout_locale: body.checkoutLocale === "ar" ? "ar" : "fr",
      }])
      .select("*")
      .single();

    if (error && isMissingOrderColumnError(error) && /checkout_locale/.test(error.message)) {
      const retry = await supabase.from("orders").insert([fullPayload]).select("*").single();
      data = retry.data;
      error = retry.error;
    }
    if (error && isMissingOrderColumnError(error)) {
      const retry = await supabase
        .from("orders")
        .insert([corePayload])
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error("POST /api/orders Supabase error:", error.message);
      return NextResponse.json(
        { success: false, savedToSupabase: false, error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const mappedOrder = mapRowToCODOrder(data);

    // Decrement stock for the ordered products.
    try {
      const updatedStockCount = await applyOrderStockAdjustment({
        items: mappedOrder.items,
        db: supabase,
        direction: -1,
      });
      if (updatedStockCount > 0) {
        revalidateStorefrontTag(CACHE_TAGS.products);
        revalidateAllCatalogPaths();
      }
    } catch (stockErr) {
      console.warn("POST /api/orders stock deduction note:", stockErr);
    }
    // Capture checkout customer email if provided on the order / custom checkout fields
    const bodyRecord = body as Record<string, unknown>;
    const checkoutEmail =
      (typeof bodyRecord.email === "string" && bodyRecord.email) ||
      (typeof bodyRecord.customerEmail === "string" && bodyRecord.customerEmail) ||
      Object.entries((body.customFields || {}) as Record<string, unknown>).find(
        ([k, v]) => k.toLowerCase().includes("email") && typeof v === "string" && v.includes("@")
      )?.[1];
    if (typeof checkoutEmail === "string" && checkoutEmail.trim()) {
      await captureNewsletterSubscriber({
        email: checkoutEmail,
        source: "checkout",
      });
    }

    // Increment coupon used_count when a valid coupon code was applied
    if (body.couponCode) {
      const normalizedCode = String(body.couponCode).trim().toUpperCase();
      try {
        const { data: couponRow } = await supabase
          .from("coupons")
          .select("id, used_count")
          .eq("code", normalizedCode)
          .maybeSingle();
        if (couponRow?.id) {
          await supabase
            .from("coupons")
            .update({ used_count: Number(couponRow.used_count || 0) + 1 })
            .eq("id", couponRow.id);
        }
      } catch {}
    }
    const formattedTotal = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(mappedOrder.totalMad);
    const itemCount = mappedOrder.items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0);
    const summary = [
      mappedOrder.customerName,
      mappedOrder.customerCity,
      `${itemCount} ${itemCount === 1 ? "article" : "articles"}`,
    ].map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean).join(" · ");

    after(async () => {
      await sendAdminPushNotification({
        eventType: "orders_cod",
        title: `🛍️ Nouvelle commande #${mappedOrder.id} · ${formattedTotal} DH`,
        body: summary,
        icon: "https://teflook.com/logo-icon.png",
        badge: "https://teflook.com/logo-icon.png",
        url: `https://teflook.com${ADMIN_ORDERS_PATH}?orderId=${encodeURIComponent(mappedOrder.id)}`,
        tag: `order-${mappedOrder.id.slice(0, 64)}`,
        vibrate: [200, 100, 200],
        actions: [{ action: "view", title: "Voir la commande" }],
      });
    });

    const response = NextResponse.json(
      {
        success: true,
        savedToSupabase: true,
        order: mappedOrder,
      },
      { headers: NO_STORE_HEADERS }
    );
    response.cookies.set(ORDER_CONFIRMATION_COOKIE, session, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict",
      path: "/", maxAge: ORDER_CONFIRMATION_MAX_AGE,
    });
    return response;
  } catch (err) {
    console.error("POST /api/orders exception:", err);
    return NextResponse.json(
      {
        success: false,
        savedToSupabase: false,
        error: "Erreur serveur lors de l'enregistrement de la commande.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.orders.edit) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  try {
    const body = await req.json();
    if (!body?.id || !body?.status) {
      return NextResponse.json(
        { error: "id et status requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const supabase = getSupabaseAdmin();
    const { data: beforeRow } = await supabase
      .from("orders")
      .select("id, status, items, custom_fields")
      .eq("id", body.id)
      .maybeSingle();

    if (!beforeRow) return NextResponse.json({ error: "Commande introuvable." }, { status: 404, headers: NO_STORE_HEADERS });
    const { data: updated, error } = await supabase
      .from("orders")
      .update({ status: body.status })
      .eq("id", body.id)
      .eq("status", beforeRow.status)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("PATCH /api/orders Supabase error:", error.message);
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    if (!updated) {
      return NextResponse.json({ error: "Cette commande a changé. Veuillez actualiser." }, { status: 409, headers: NO_STORE_HEADERS });
    }

    // Adjust stock when an order is cancelled, returned or restored.
    if (beforeRow && beforeRow.status !== body.status) {
      try {
        const cf =
          beforeRow.custom_fields && typeof beforeRow.custom_fields === "object"
            ? (beforeRow.custom_fields as Record<string, unknown>)
            : {};
        const wasDeducted = cf.__stock_deducted === true;
        const nextStatus = String(body.status);
        const prevStatus = String(beforeRow.status || "");
        const items = Array.isArray(beforeRow.items) ? beforeRow.items : [];

        if (
          (nextStatus === "cancelled" || nextStatus === "returned") &&
          (wasDeducted || prevStatus === "delivered")
        ) {
          await applyOrderStockAdjustment({ items, db: supabase, direction: 1 });
          await supabase
            .from("orders")
            .update({ custom_fields: { ...cf, __stock_deducted: false } })
            .eq("id", body.id);
          revalidateStorefrontTag(CACHE_TAGS.products);
        } else if (
          (nextStatus === "confirmed" ||
            nextStatus === "preparing" ||
            nextStatus === "shipped" ||
            nextStatus === "delivered") &&
          !wasDeducted &&
          (prevStatus === "cancelled" ||
            prevStatus === "returned" ||
            nextStatus === "delivered")
        ) {
          await applyOrderStockAdjustment({ items, db: supabase, direction: -1 });
          await supabase
            .from("orders")
            .update({ custom_fields: { ...cf, __stock_deducted: true } })
            .eq("id", body.id);
          revalidateStorefrontTag(CACHE_TAGS.products);
        }
      } catch (stockErr) {
        console.warn("PATCH /api/orders stock sync note:", stockErr);
      }
    }
    if (beforeRow && beforeRow.status !== "shipped" && body.status === "shipped") {
      after(() => sendShippingNotifications([String(body.id)]));
    }
    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { success: false, error: "Erreur lors de la mise à jour." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json(
        { error: "id requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("orders").delete().eq("id", id);
    if (error) {
      console.error("DELETE /api/orders Supabase error:", error.message);
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { success: false, error: "Erreur lors de la suppression." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
