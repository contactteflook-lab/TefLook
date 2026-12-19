import { PublicRequestError, publicBody } from "@/lib/public-request";
import { MAX_BULK_ORDER_IDS } from "@/lib/list-pagination";
import { after, NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { ADMIN_ORDERS_PATH } from "@/lib/admin-config";
import type { OrderStatus } from "@/lib/cod-service";
import { applyOrderStockAdjustment } from "@/lib/order-stock";
import { sendShippingNotifications } from "@/lib/whatsapp-server";
import { CACHE_TAGS, revalidateStorefrontTag } from "@/lib/storefront-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const VALID_STATUSES = new Set<OrderStatus>([
  "pending",
  "confirmed",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
]);

function getOrdersWriteClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.orders.edit) {
    return NextResponse.json(
      { success: false, error: "Permission insuffisante pour modifier les commandes." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await publicBody(req, 64 * 1024, (body) => body.json());
    const rawIds: unknown[] = Array.isArray(body?.orderIds) ? body.orderIds : [];
    if (rawIds.length > MAX_BULK_ORDER_IDS) {
      return NextResponse.json({ success: false, error: `Maximum ${MAX_BULK_ORDER_IDS} commandes par requête.` },
        { status: 400, headers: NO_STORE_HEADERS });
    }
    const orderIds = Array.from(
      new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))
    );
    const status = String(body?.status || "").trim() as OrderStatus;

    if (orderIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "Aucune commande sélectionnée." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!VALID_STATUSES.has(status)) {
      return NextResponse.json(
        { success: false, error: "Statut de commande invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getOrdersWriteClient(req);

    // Fetch existing statuses, items, and custom_fields before update for stock adjustment
    const { data: beforeRows } = await db
      .from("orders")
      .select("id, status, items, custom_fields")
      .in("id", orderIds);

    const { data: updatedRows, error } = await db
      .from("orders")
      .update({ status })
      .in("id", orderIds)
      .select("id");

    if (error) {
      console.error("PATCH /api/orders/bulk Supabase error:", error);
      return NextResponse.json(
        {
          success: false,
          error:
            error.code === "23514"
              ? `Le statut "${status}" requiert la migration SQL 20261206000000_orders_bulk_statuses.sql.`
              : error.message,
        },
        { status: error.code === "42501" ? 403 : 500, headers: NO_STORE_HEADERS }
      );
    }

    // Adjust product stock idempotently
    if (Array.isArray(beforeRows) && beforeRows.length > 0) {
      try {
        let anyStockChanged = false;
        for (const row of beforeRows) {
          const prevStatus = String(row.status || "");
          if (prevStatus === status) continue;

          const cf =
            row.custom_fields && typeof row.custom_fields === "object"
              ? (row.custom_fields as Record<string, unknown>)
              : {};
          const wasDeducted = cf.__stock_deducted === true;
          const items = Array.isArray(row.items) ? row.items : [];

          if (
            (status === "cancelled" || status === "returned") &&
            (wasDeducted || prevStatus === "delivered")
          ) {
            await applyOrderStockAdjustment({ items, db, direction: 1 });
            await db
              .from("orders")
              .update({ custom_fields: { ...cf, __stock_deducted: false } })
              .eq("id", row.id);
            anyStockChanged = true;
          } else if (
            (status === "confirmed" ||
              status === "preparing" ||
              status === "shipped" ||
              status === "delivered") &&
            !wasDeducted &&
            (prevStatus === "cancelled" ||
              prevStatus === "returned" ||
              status === "delivered")
          ) {
            await applyOrderStockAdjustment({ items, db, direction: -1 });
            await db
              .from("orders")
              .update({ custom_fields: { ...cf, __stock_deducted: true } })
              .eq("id", row.id);
            anyStockChanged = true;
          }
        }
        if (anyStockChanged) {
          revalidateStorefrontTag(CACHE_TAGS.products);
        }
      } catch (stockErr) {
        console.warn("Bulk order stock sync note:", stockErr);
      }
    }

    try {
      revalidatePath(ADMIN_ORDERS_PATH);
    } catch {}

    if (status === "shipped") {
      const updatedIds = new Set(updatedRows?.map((row) => row.id));
      after(() => sendShippingNotifications((beforeRows ?? [])
        .filter((row) => row.status !== "shipped" && updatedIds.has(row.id)).map((row) => String(row.id))));
    }

    return NextResponse.json(
      {
        success: true,
        updatedCount: Array.isArray(updatedRows) ? updatedRows.length : orderIds.length,
        status,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof PublicRequestError) {
      return NextResponse.json({ success: false, error: err.fr }, { status: err.status, headers: NO_STORE_HEADERS });
    }
    console.error("PATCH /api/orders/bulk exception:", err);
    return NextResponse.json(
      { success: false, error: "Erreur serveur lors de la mise à jour en lot." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.orders.delete) {
    return NextResponse.json(
      { success: false, error: "Permission insuffisante pour supprimer des commandes." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await publicBody(req, 64 * 1024, (body) => body.json());
    const rawIds: unknown[] = Array.isArray(body?.orderIds) ? body.orderIds : [];
    if (rawIds.length > MAX_BULK_ORDER_IDS) {
      return NextResponse.json({ success: false, error: `Maximum ${MAX_BULK_ORDER_IDS} commandes par requête.` },
        { status: 400, headers: NO_STORE_HEADERS });
    }
    const orderIds = Array.from(
      new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))
    );

    if (orderIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "Aucune commande sélectionnée." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getOrdersWriteClient(req);
    const { error } = await db.from("orders").delete().in("id", orderIds);

    if (error) {
      console.error("DELETE /api/orders/bulk Supabase error:", error);
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.code === "42501" ? 403 : 500, headers: NO_STORE_HEADERS }
      );
    }

    try {
      revalidatePath(ADMIN_ORDERS_PATH);
    } catch {}

    return NextResponse.json(
      { success: true, deletedCount: orderIds.length },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof PublicRequestError) {
      return NextResponse.json({ success: false, error: err.fr }, { status: err.status, headers: NO_STORE_HEADERS });
    }
    console.error("DELETE /api/orders/bulk exception:", err);
    return NextResponse.json(
      { success: false, error: "Erreur serveur lors de la suppression en lot." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
