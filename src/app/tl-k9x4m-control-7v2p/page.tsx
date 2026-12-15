"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Coins,
  MapPin,
  Package,
  ShoppingBag,
  Truck,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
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

  const statusBadges: Record<
    string,
    { label: string; color: string; icon: React.ReactNode }
  > = {
    pending: {
      label: "En attente d'appel",
      color: "bg-amber-100 text-amber-800 border-amber-300",
      icon: <Clock size={12} />,
    },
    confirmed: {
      label: "Confirmée",
      color: "bg-blue-100 text-blue-800 border-blue-300",
      icon: <CheckCircle2 size={12} />,
    },
    shipped: {
      label: "En cours de livraison",
      color: "bg-purple-100 text-purple-800 border-purple-300",
      icon: <Truck size={12} />,
    },
    delivered: {
      label: "Livrée & Encaissée",
      color: "bg-emerald-100 text-emerald-800 border-emerald-300",
      icon: <Coins size={12} />,
    },
    cancelled: {
      label: "Annulée",
      color: "bg-rose-100 text-rose-800 border-rose-300",
      icon: <AlertCircle size={12} />,
    },
  };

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

      {/* Recent COD orders */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-border">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-foreground">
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

        <div className="overflow-x-auto">
          <table role="table" className="admin-responsive-table w-full text-left border-collapse text-xs">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-border bg-secondary/40 text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <th role="columnheader" className="py-3.5 px-4 sm:px-6">N° Commande</th>
                <th role="columnheader" className="py-3.5 px-4">Client & Ville</th>
                <th role="columnheader" className="py-3.5 px-4">Articles</th>
                <th role="columnheader" className="py-3.5 px-4">Montant (MAD)</th>
                <th role="columnheader" className="py-3.5 px-4">Statut COD</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border/60">
              {recentOrders.length === 0 ? (
                <tr role="row">
                  <td role="cell" colSpan={5} className="py-10 text-center text-muted-foreground">
                    Aucune commande enregistrée pour le moment.
                  </td>
                </tr>
              ) : (
                recentOrders.map((order) => {
                  const badgeInfo = statusBadges[order.status] || statusBadges.pending;
                  return (
                    <tr role="row" key={order.id} className="hover:bg-secondary/30 transition-colors">
                      <td data-label="N° Commande" role="cell" className="py-4 px-4 sm:px-6 font-bold text-foreground">
                        <Link prefetch={false} href={`${ADMIN_ORDERS_PATH}?search=${encodeURIComponent(order.id)}`} className="hover:text-brand-teal">
                          #{order.id}
                        </Link>
                        <span className="block text-[10px] text-muted-foreground font-normal">
                          {new Date(order.createdAt).toLocaleDateString("fr-FR", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </td>
                      <td data-label="Client & Ville" role="cell" className="py-4 px-4">
                        <div className="font-semibold text-foreground">{order.customerName}</div>
                        <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <MapPin size={11} className="text-brand-teal" />
                          <span>{order.customerCity}</span>
                          <span>· {order.customerPhone}</span>
                        </div>
                      </td>
                      <td data-label="Articles" role="cell" className="py-4 px-4 text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {order.items.reduce((s, i) => s + i.quantity, 0)} article(s)
                        </span>
                        <span className="block truncate max-w-[200px] text-[11px]">
                          {order.items.map((i) => i.title).join(", ")}
                        </span>
                      </td>
                      <td data-label="Montant (MAD)" role="cell" className="py-4 px-4 font-bold text-brand-orange-deep text-sm whitespace-nowrap">
                        {order.totalMad} MAD
                      </td>
                      <td data-label="Statut COD" role="cell" className="py-4 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${badgeInfo.color}`}
                        >
                          {badgeInfo.icon}
                          <span>{badgeInfo.label}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
