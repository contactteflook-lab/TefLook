import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { ADMIN_ORDERS_PATH } from "@/lib/admin-config";
import type { OrderStatus } from "@/lib/cod-service";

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
    const body = await req.json().catch(() => null);
    const rawIds: unknown[] = Array.isArray(body?.orderIds) ? body.orderIds : [];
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

    // Fetch existing statuses & items before update for safe stock adjustment
    const { data: beforeRows } = await db
      .from("orders")
      .select("id, status, items")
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

    // Adjust product stock quantities when orders transition into/out of 'delivered'
    if (Array.isArray(beforeRows) && beforeRows.length > 0) {
      try {
        const qtyDeltas = new Map<string, number>();
        for (const row of beforeRows) {
          const prevStatus = String(row.status || "");
          if (prevStatus === status) continue;

          let direction = 0;
          if (status === "delivered" && prevStatus !== "delivered") {
            direction = -1; // Deduct stock on delivery
          } else if (
            prevStatus === "delivered" &&
            (status === "cancelled" || status === "returned")
          ) {
            direction = 1; // Restore stock on return/RTO/cancel
          }
          if (direction === 0) continue;

          const items = Array.isArray(row.items) ? row.items : [];
          for (const item of items) {
            const pid = String(item?.productId || "").trim();
            const qty = Math.max(1, Number(item?.quantity || 1));
            if (pid) {
              qtyDeltas.set(pid, (qtyDeltas.get(pid) || 0) + direction * qty);
            }
          }
        }

        if (qtyDeltas.size > 0) {
          const { data: prodRows } = await db
            .from("products")
            .select("id, stock_quantity")
            .in("id", Array.from(qtyDeltas.keys()));
          for (const p of prodRows || []) {
            const delta = qtyDeltas.get(String(p.id)) || 0;
            if (delta === 0) continue;
            const currentQty = p.stock_quantity != null ? Number(p.stock_quantity) : 25;
            const nextQty = Math.max(0, currentQty + delta);
            await db
              .from("products")
              .update({ stock_quantity: nextQty, in_stock: nextQty > 0 })
              .eq("id", p.id);
          }
        }
      } catch (stockErr) {
        console.warn("Bulk order stock sync note:", stockErr);
      }
    }

    try {
      revalidatePath(ADMIN_ORDERS_PATH);
    } catch {}

    return NextResponse.json(
      {
        success: true,
        updatedCount: Array.isArray(updatedRows) ? updatedRows.length : orderIds.length,
        status,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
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
    const body = await req.json().catch(() => null);
    const rawIds: unknown[] = Array.isArray(body?.orderIds) ? body.orderIds : [];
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
    console.error("DELETE /api/orders/bulk exception:", err);
    return NextResponse.json(
      { success: false, error: "Erreur serveur lors de la suppression en lot." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
