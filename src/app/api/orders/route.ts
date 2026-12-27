import { listPage, listPagination } from "@/lib/list-pagination";
import { createOrderProjection } from "@/app/api/admin/order-projection";
import { createHash, randomBytes } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth, createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { ADMIN_ORDERS_PATH } from "@/lib/admin-config";
import { sendAdminPushNotification } from "@/lib/admin-push-server";
import { getSupabaseAdmin } from "@/lib/review-server";
import { captureNewsletterSubscriber } from "@/lib/newsletter-capture";
import { applyOrderStockAdjustment } from "@/lib/order-stock";
import { sendShippingNotifications } from "@/lib/whatsapp-server";
import { createOrderConfirmationSession, ORDER_CONFIRMATION_COOKIE, ORDER_CONFIRMATION_MAX_AGE } from "@/lib/order-confirmation-session";
import { CACHE_TAGS, revalidateAllCatalogPaths, revalidateStorefrontTag } from "@/lib/storefront-cache";
import { COD_ORDER_LIST_COLUMNS, mapRowToCODOrder } from "@/lib/cod-service";
import { cents, changedQuote, invalidCheckout, invalidCoupon, orderInput, priceCoupon, pricePublicCart, readCheckoutDetails, unavailable } from "@/lib/public-checkout";
import { limitPublicRequests, publicBody, publicError, PublicRequestError, requestLocale } from "@/lib/public-request";
import { checkoutDevice, clientCountry } from "@/lib/checkout-security";
import { normalizeSecurityIp } from "@/lib/security-identifiers";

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
    const pagination = listPagination(req.nextUrl.searchParams);
    const canViewRisk = auth.isSuperAdmin || auth.permissions.orders.view;
    const project = createOrderProjection(canViewRisk
      ? [...COD_ORDER_LIST_COLUMNS, "client_ip", "client_device_id", "risk_flag", "risk_reason"]
      : COD_ORDER_LIST_COLUMNS);
    const { data, error } = await project((columns) => supabase.from("orders").select(columns)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(pagination.from, pagination.to).overrideTypes<Record<string, unknown>[], { merge: false }>());

    if (error) {
      console.error("GET /api/orders Supabase error:", error.message);
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const { rows, headers } = listPage(data ?? [], pagination, NO_STORE_HEADERS);
    return NextResponse.json(rows.map((row) => {
      const order = mapRowToCODOrder(row);
      if (!canViewRisk) return order;
      return {
        ...order,
        riskFlag: typeof row.risk_flag === "string" ? row.risk_flag : null,
        riskReason: typeof row.risk_reason === "string" ? row.risk_reason : null,
        hasClientIp: Boolean(row.client_ip),
        hasClientDevice: Boolean(row.client_device_id),
      };
    }), { headers });
  } catch (err) {
    console.error("GET /api/orders exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des commandes." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

function checkoutReceipt(id: string, createdAt: string) {
  const response = NextResponse.json(
    { success: true, savedToSupabase: true, order: { id } },
    { headers: NO_STORE_HEADERS },
  );
  response.cookies.set(ORDER_CONFIRMATION_COOKIE, createOrderConfirmationSession(id, createdAt), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict",
    path: "/", maxAge: ORDER_CONFIRMATION_MAX_AGE,
  });
  return response;
}

export async function POST(req: NextRequest) {
  const device = checkoutDevice(req);
  const ip = normalizeSecurityIp(req.headers.get("cf-connecting-ip"));
  const limited = limitPublicRequests(req, "orders", 20, ip);
  if (limited) return device.setCookie(limited);
  let locale = requestLocale(req);
  try {
    const body = await publicBody(req, 64 * 1024, (body) => body.json());
    const trap = body?.honeypot;
    if (trap != null && (typeof trap !== "string" || trap.trim())) throw invalidCheckout;
    const parsed = orderInput.safeParse(body);
    const key = req.headers.get("idempotency-key") ?? "";
    if (!parsed.success || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
      throw invalidCheckout;
    }
    const input = parsed.data;
    locale = input.checkoutLocale;
    const hash = createHash("sha256").update(JSON.stringify({
      items: input.items.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
      customFields: Object.entries(input.customFields).sort(),
      couponCode: input.couponCode ?? "",
    })).digest("hex");
    const db = createServiceRoleSupabaseClient();
    const readAttempt = () => db.from("orders").select("id, created_at, checkout_request_hash")
      .eq("checkout_idempotency_key", key).maybeSingle();
    const existing = await readAttempt();
    if (existing.error) throw existing.error;
    if (existing.data) {
      if (existing.data.checkout_request_hash !== hash) throw changedQuote;
      return device.setCookie(checkoutReceipt(existing.data.id, existing.data.created_at));
    }

    let saved;
    let orderDetails;
    let total;
    try {
      const cart = await pricePublicCart(db, input.items, locale);
      const { coupon, discount } = await priceCoupon(db, input.couponCode, cart.subtotal);
      orderDetails = await readCheckoutDetails(db, input, cart.subtotal - discount);
      total = cart.subtotal - discount + orderDetails.shipping;
      if (cents(input.discountMad) !== discount) throw invalidCoupon;
      if (cents(input.shippingFee) !== orderDetails.shipping || cents(input.totalMad) !== total) throw changedQuote;

      const id = `CMD-${randomBytes(8).toString("hex").toUpperCase()}`;
      createOrderConfirmationSession(id, new Date().toISOString());
      const args = {
        p_key: key,
        p_hash: hash,
        p_order: {
          id, name: orderDetails.name, phone: orderDetails.phone, city: orderDetails.city,
          address: orderDetails.address, notes: orderDetails.notes, items: cart.priced,
          total: total / 100, shipping: orderDetails.shipping / 100, discount: discount / 100,
          locale, customFields: orderDetails.customFields, summary: orderDetails.summary,
        },
        p_reservations: cart.reservations,
        p_coupon: coupon,
        p_shipping_settings: orderDetails.shippingSettings,
        p_ip: ip,
        p_device: device.id,
        p_country: clientCountry(req),
      };
      const { data, error } = await (cart.bundles.length
        ? db.rpc("create_bundled_cod_order", { ...args, p_bundles: cart.bundles })
        : db.rpc("create_protected_cod_order", args));
      if (error?.message === "checkout_phone_invalid") throw new PublicRequestError(400,
        "Veuillez saisir un numéro de mobile marocain valide.",
        "يرجى إدخال رقم هاتف محمول مغربي صالح.",
      );
      if (error?.message === "checkout_refused") throw new PublicRequestError(403,
        "Votre commande n’a pas pu être enregistrée. Veuillez contacter notre assistance.",
        "تعذّر تسجيل طلبك. يرجى التواصل مع خدمة العملاء.",
      );
      if (error?.message === "checkout_rate_limited") throw new PublicRequestError(429,
        "Veuillez patienter avant de passer une nouvelle commande.",
        "يرجى الانتظار قبل تقديم طلب جديد.",
      );
      if (error?.message === "checkout_coupon_changed") throw invalidCoupon;
      if (error?.message === "checkout_first_coupon_used") throw new PublicRequestError(409,
        "Ce code est réservé à la première commande et a déjà été utilisé avec ce numéro ou cette adresse e-mail.",
        "هذا الرمز مخصص للطلب الأول، وقد سبق استخدامه مع رقم الهاتف أو البريد الإلكتروني هذا.",
      );
      if (error?.message === "checkout_stock_unavailable") throw unavailable;
      if (error?.code === "PT409") throw changedQuote;
      if (error) throw error;
      saved = data as { id: string; createdAt: string; replayed: boolean };
    } catch (error) {
      // An identical in-flight request can commit between the first lookup and pricing.
      if (error instanceof PublicRequestError) {
        const { data: replay } = await readAttempt();
        if (replay?.checkout_request_hash === hash) return device.setCookie(checkoutReceipt(replay.id, replay.created_at));
      }
      throw error;
    }
    if (!saved.replayed) {
      try {
        revalidateStorefrontTag(CACHE_TAGS.products);
        revalidateAllCatalogPaths();
      } catch (error) {
        console.error("Order catalog invalidation failed", error);
      }
      const { id } = saved;
      const { name, city, email, customFields } = orderDetails;
      after(async () => {
        await Promise.all([
          email ? captureNewsletterSubscriber({ email: String(customFields[email]), source: "checkout" }) : undefined,
          sendAdminPushNotification({
            eventType: "orders_cod",
            orderId: id,
            title: `??? Nouvelle commande #${id} ? ${new Intl.NumberFormat("fr-MA").format(total / 100)} DH`,
            body: `${name} ? ${city}`,
            icon: "https://teflook.com/logo-icon.png",
            badge: "https://teflook.com/logo-icon.png",
            url: `https://teflook.com${ADMIN_ORDERS_PATH}?orderId=${encodeURIComponent(id)}`,
            tag: `order-${id}`,
            vibrate: [200, 100, 200],
            actions: [{ action: "view", title: "Voir la commande" }],
          }),
        ]);
      });
    }
    return device.setCookie(checkoutReceipt(saved.id, saved.createdAt));
  } catch (error) {
    if (error instanceof PublicRequestError) return device.setCookie(publicError(error, locale));
    console.error("POST /api/orders failed", error);
    return device.setCookie(publicError(new PublicRequestError(500,
      "Erreur serveur lors de l'enregistrement de la commande.",
      "???? ????? ?????. ???? ????? ????????.",
    ), locale));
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
