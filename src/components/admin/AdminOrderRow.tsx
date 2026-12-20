"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Circle, ImageIcon } from "lucide-react";
import type { CODOrder, OrderStatus } from "@/lib/cod-service";

export const ORDER_TIME_ZONE = "Africa/Casablanca";

const orderTime = new Intl.DateTimeFormat("fr-FR", {
  timeZone: ORDER_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

export const orderAmount = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "MAD",
  currencyDisplay: "code",
});

const CONFIRMATION = {
  confirmed: ["Confirmée", "text-(--admin-success)"],
  pending: ["En attente", "text-(--admin-warning)"],
  needs_review: ["À vérifier", "text-(--admin-warning)"],
} as const;

const FULFILLMENT = {
  pending: ["Non expédiée", "text-muted-foreground"],
  confirmed: ["Non expédiée", "text-muted-foreground"],
  preparing: ["En préparation", "text-(--admin-info)"],
  shipped: ["Expédiée", "text-(--admin-info)"],
  delivered: ["Livrée", "text-(--admin-success)"],
  cancelled: ["Annulée", "text-destructive"],
  returned: ["Retournée", "text-(--admin-warning)"],
} as const satisfies Record<OrderStatus, readonly [string, string]>;

export function getConfirmationStatus(order: CODOrder) {
  return order.confirmationStatus ?? (
    ["confirmed", "preparing", "shipped", "delivered", "returned"].includes(order.status) ? "confirmed" : "needs_review"
  );
}

function OrderStatusDot({ status }: { status: readonly [string, string] }) {
  const [label, color] = status;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 [white-space:nowrap]">
      <Circle aria-hidden="true" size={6} fill="currentColor" strokeWidth={0} className={color} />
      {label}
    </span>
  );
}

type AdminOrderRowProps = { order: CODOrder; statusBadge?: ReactNode } & (
  | { href: string; onOpen?: never }
  | { href?: never; onOpen: () => void }
);

export function AdminOrderRow({ order, href, onOpen, statusBadge }: AdminOrderRowProps) {
  const imageUrl = order.items[0]?.imageUrl;
  const customer = [order.customerName, order.customerCity].filter(Boolean).join(" / ");
  const createdAt = new Date(order.createdAt);
  const hasDate = Number.isFinite(createdAt.getTime());
  const className = "flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/30 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:gap-4 md:px-5 md:py-3";

  const content = (
    <>
      <span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        <ImageIcon aria-hidden="true" size={18} />
        {imageUrl && (
          <img
            key={imageUrl}
            src={imageUrl}
            alt=""
            loading="lazy"
            onError={(event) => { event.currentTarget.hidden = true; }}
            className="absolute inset-0 size-full object-cover"
          />
        )}
      </span>
      <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-0.5">
        <span className="overflow-hidden text-ellipsis [white-space:nowrap] text-sm leading-4 font-semibold text-foreground">
          #{order.id}
        </span>
        <span className="[white-space:nowrap] text-right text-sm leading-4 font-semibold text-foreground tabular-nums">
          {orderAmount.format(order.totalMad)}
        </span>
        <span className="col-span-2 flex min-w-0 items-center gap-1 text-[13px] leading-4 text-muted-foreground">
          <span className="min-w-0 overflow-hidden text-ellipsis [white-space:nowrap]">{customer}</span>
          {hasDate && (
            <time dateTime={createdAt.toISOString()} className="shrink-0 tabular-nums">
              {customer && <span aria-hidden="true">· </span>}{orderTime.format(createdAt)}
            </time>
          )}
        </span>
        <span className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-4 text-muted-foreground">
          <OrderStatusDot status={CONFIRMATION[getConfirmationStatus(order)]} />
          <OrderStatusDot status={FULFILLMENT[order.status] ?? FULFILLMENT.pending} />
          {statusBadge}
        </span>
      </span>
    </>
  );

  return href ? (
    <Link href={href} prefetch={false} className={className}>{content}</Link>
  ) : (
    <button type="button" onClick={onOpen} aria-haspopup="dialog" className={className}>
      {content}
    </button>
  );
}
