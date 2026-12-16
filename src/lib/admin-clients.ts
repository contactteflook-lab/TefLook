import { isDeliveredPaidOrder, type CODOrder, type OrderStatus } from "@/lib/cod-service";
import { mapCourierStatusToInternal } from "@/lib/data-transfer";
import { normalizeMoroccanPhone } from "@/lib/whatsapp-types";

export type ClientOrder = Pick<CODOrder, "id" | "createdAt" | "totalMad" | "items"> & {
  status: OrderStatus | "unknown";
};

export interface AdminClient {
  phone: string;
  name: string;
  city: string;
  orders: ClientOrder[];
  delivered: number;
  returned: number;
  cancelled: number;
  spentMad: number;
  lastOrderAt: string;
}

export function aggregateAdminClients(orders: CODOrder[]): AdminClient[] {
  const clients = new Map<string, AdminClient>();
  const newestFirst = [...orders].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  for (const order of newestFirst) {
    const phone = normalizeMoroccanPhone(order.customerPhone);
    if (!phone) continue;

    let client = clients.get(phone);
    if (!client) {
      client = {
        phone, name: "", city: "", orders: [], lastOrderAt: order.createdAt,
        delivered: 0, returned: 0, cancelled: 0, spentMad: 0,
      };
      clients.set(phone, client);
    }

    client.name ||= order.customerName.trim();
    client.city ||= order.customerCity.trim();
    const status = isDeliveredPaidOrder(order.status)
      ? "delivered"
      : mapCourierStatusToInternal(order.status) ?? "unknown";

    client.orders.push({
      id: order.id, createdAt: order.createdAt, totalMad: order.totalMad, items: order.items, status,
    });
    if (status === "delivered") {
      client.delivered++;
      client.spentMad += order.totalMad;
    }
    if (status === "returned") client.returned++;
    if (status === "cancelled") client.cancelled++;
  }

  return Array.from(clients.values());
}
