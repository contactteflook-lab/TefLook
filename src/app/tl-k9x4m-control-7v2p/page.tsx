"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Package,
  Truck,
} from "lucide-react";
import { AdminOrderRow } from "@/components/admin/AdminOrderRow";
import {
  fetchSyncedCODOrders,
  getDashboardStats,
  type CODOrder,
} from "@/lib/cod-service";
import { supabase } from "@/lib/supabase";
import { ADMIN_ORDERS_PATH } from "@/lib/admin-config";

const INITIAL_STATS: ReturnType<typeof getDashboardStats> = {
  totalRevenue: 0,
  totalOrdersCount: 0,
  pendingOrders: 0,
  confirmedOrders: 0,
  shippedOrders: 0,
  deliveredOrders: 0,
  confirmationRate: 100,
  productsCount: 0,
  reviewsCount: 0,
  recentOrders: [],
};

export default function AdminDashboardPage() {
  const [stats, setStats] = useState(INITIAL_STATS);
  const [recentOrders, setRecentOrders] = useState<CODOrder[]>([]);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);

    async function loadDashboard() {
      const [orders, prodRes, revRes] = await Promise.all([
        fetchSyncedCODOrders(),
        fetch("/api/products", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/reviews", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const prodCount = Array.isArray(prodRes) ? prodRes.length : undefined;
      const revCount = Array.isArray(revRes) ? revRes.length : undefined;
      setStats(getDashboardStats(orders, prodCount, revCount));
      setRecentOrders(orders.slice(0, 5));
    }

    void loadDashboard();

    const channel = supabase
      .channel("teflook-dashboard-orders")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        () => {
          void loadDashboard();
        }
      )
      .subscribe();

    const handleLocalSync = () => {
      void loadDashboard();
    };
    window.addEventListener("teflook:cod-order-created", handleLocalSync);

    return () => {
      window.removeEventListener("teflook:cod-order-created", handleLocalSync);
      void supabase.removeChannel(channel);
    };
  }, []);

  return (
    <div className="space-y-3 md:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 md:pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            Vue d’ensemble
          </h1>
        </div>
      </div>

      <section aria-label="Indicateurs clés" className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        {[
          {
            label: "CA encaissé",
            value: stats.totalRevenue.toLocaleString("fr-FR") + " MAD",
            detail: "Colis livrés",
            icon: Coins,
          },
          {
            label: "Commandes",
            value: stats.totalOrdersCount.toLocaleString("fr-FR"),
            detail: stats.pendingOrders.toLocaleString("fr-FR") + " en attente",
            icon: Truck,
          },
          {
            label: "Confirmation COD",
            value: stats.confirmationRate + "%",
            detail: "Taux de confirmation",
            icon: CheckCircle2,
          },
          {
            label: "Produits",
            value: stats.productsCount.toLocaleString("fr-FR"),
            detail: "6 piliers",
            icon: Package,
          },
        ].map(({ label, value, detail, icon: Icon }) => (
          <article key={label} className="admin-kpi p-3 sm:p-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="admin-kpi-label">{label}</h2>
              <Icon size={17} aria-hidden="true" className="shrink-0 text-[var(--admin-accent)]" />
            </div>
            <p className="admin-kpi-value mb-1 mt-1.5 text-2xl font-semibold tracking-tight tabular-nums sm:mt-2">{value}</p>
            <p className="text-xs text-muted-foreground">{detail}</p>
          </article>
        ))}
      </section>

      <section aria-labelledby="recent-orders-title" className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-border">
          <div>
            <h2 id="recent-orders-title" className="font-display text-base sm:text-lg font-bold text-foreground">
              Commandes récentes
            </h2>
          </div>
          <Link prefetch={false}
            href={ADMIN_ORDERS_PATH}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-teal hover:text-brand-orange transition-colors"
          >
            <span>Voir toutes les commandes</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p className="py-10 text-center text-xs text-muted-foreground">
            Aucune commande enregistrée pour le moment.
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {recentOrders.map((order) => (
              <li key={order.id} className="flex">
                <AdminOrderRow
                  order={order}
                  href={`${ADMIN_ORDERS_PATH}?orderId=${encodeURIComponent(order.id)}`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
