"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Globe,
  Package,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Wallet,
} from "lucide-react";
import { AdminOrderRow, orderAmount } from "@/components/admin/AdminOrderRow";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import {
  DEFAULT_OVERVIEW_PERIOD,
  OVERVIEW_PERIODS,
  type AdminOverview,
  type OverviewPeriod,
} from "@/lib/admin-overview";
import { supabase } from "@/lib/supabase";
import { ADMIN_ORDERS_PATH } from "@/lib/admin-config";

const numberFormat = new Intl.NumberFormat("fr-FR");
const percentFormat = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });

export default function AdminDashboardPage() {
  const { fullName } = useAdminPermissions();
  const displayName = fullName.trim().replace(/\s+/g, " ");
  const [period, setPeriod] = useState<OverviewPeriod>(DEFAULT_OVERVIEW_PERIOD);

  return (
    <div className="min-w-0 space-y-4 md:space-y-8">
      <header className="space-y-4 border-b border-border pb-2 md:space-y-3 md:pb-4">
        <h1 className="font-display text-2xl font-black text-foreground sm:text-3xl">
          Bienvenue, {displayName && !displayName.includes("@") ? displayName : "Admin"}
        </h1>
        <div role="group" aria-label="Période" className="admin-overview-periods flex max-w-full flex-nowrap gap-0.5 overflow-x-auto px-0.5 py-1 max-md:[scrollbar-width:none] max-md:[-ms-overflow-style:none] max-md:[&::-webkit-scrollbar]:hidden min-[360px]:gap-1 min-[360px]:px-1 min-[384px]:gap-1.5 md:gap-2">
          {OVERVIEW_PERIODS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={period === id}
              onClick={() => setPeriod(id)}
              className="admin-overview-period rounded-full font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:shrink-0 md:whitespace-nowrap md:px-3.5 md:py-2 md:text-sm"
            >
              <span className="rounded-full max-md:px-[2px] max-md:py-1.5 max-md:text-[11px] max-md:leading-4 max-md:tracking-[-0.015em] min-[360px]:max-md:px-1.5 min-[384px]:max-md:px-2 min-[416px]:max-md:px-2.5 md:contents">
                {label}
              </span>
            </button>
          ))}
        </div>
      </header>
      <OverviewContent key={period} period={period} />
    </div>
  );
}

function OverviewContent({ period }: { period: OverviewPeriod }) {
  const [stats, setStats] = useState<AdminOverview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let request: AbortController | undefined;

    async function loadDashboard() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch(`/api/admin/overview?period=${period}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Overview request failed");
        const overview: AdminOverview = await response.json();
        if (controller.signal.aborted) return;
        setStats(overview);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }

    void loadDashboard();

    const channel = supabase
      .channel(`teflook-dashboard-orders-${period}-${crypto.randomUUID()}`)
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
    window.addEventListener("online", handleLocalSync);

    return () => {
      request?.abort();
      window.removeEventListener("teflook:cod-order-created", handleLocalSync);
      window.removeEventListener("online", handleLocalSync);
      void supabase.removeChannel(channel);
    };
  }, [period]);

  const recentOrders = stats?.recentOrders ?? [];
  const loading = !stats && !failed;

  return (
    <>
      {failed && <p role="status" className="text-sm text-muted-foreground">Impossible d’actualiser la vue d’ensemble.</p>}
      <section aria-label="Indicateurs clés" aria-busy={loading} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "Profit net",
            value: stats?.netProfit != null ? orderAmount.format(stats.netProfit) : null,
            detail: stats?.netProfit === null ? "Dépenses indisponibles" : stats?.missingProductCosts ? "Certains coûts produits manquent" : "Après coûts et dépenses saisis",
            icon: Wallet,
          },
          {
            label: "CA encaissé",
            value: stats && orderAmount.format(stats.collectedRevenue),
            detail: "Colis livrés",
            icon: Coins,
          },
          {
            label: "Commandes",
            value: stats && numberFormat.format(stats.orderCount),
            detail: stats && `${numberFormat.format(stats.pendingCount)} en attente`,
            icon: ShoppingBag,
          },
          {
            label: "Taux de confirmation",
            value: stats && percentFormat.format(stats.confirmationRate),
            detail: "Sur toutes les commandes",
            icon: CheckCircle2,
          },
          {
            label: "Taux de livraison",
            value: stats && percentFormat.format(stats.deliveryRate),
            detail: "Sur les commandes confirmées",
            icon: Truck,
          },
          {
            label: "Panier moyen (AOV)",
            value: stats && orderAmount.format(stats.averageOrderValue),
            detail: "Par commande",
            icon: ShoppingCart,
          },
          {
            label: "Visites",
            value: stats?.visits != null ? numberFormat.format(stats.visits) : null,
            detail: stats?.visits === null ? "Données indisponibles" : "Sessions uniques",
            icon: Globe,
          },
          {
            label: "Produits",
            value: stats && numberFormat.format(stats.activeProducts),
            detail: "Catalogue actif",
            icon: Package,
          },
        ].map(({ label, value, detail, icon: Icon }) => (
          <article key={label} className="admin-kpi min-w-0 p-3.5 md:p-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="min-w-0 leading-tight">{label}</h2>
              <Icon size={17} aria-hidden="true" className="shrink-0 text-[var(--admin-accent)]" />
            </div>
            <p className="admin-kpi-value mb-1 mt-1.5 text-xl font-semibold tracking-tight tabular-nums sm:mt-2 sm:text-2xl">{value ?? "—"}</p>
            <p className="text-xs text-muted-foreground">{detail}</p>
          </article>
        ))}
      </section>

      <section aria-labelledby="recent-orders-title" className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border p-3.5 md:gap-3 md:p-5">
          <div>
            <h2 id="recent-orders-title" className="font-display text-base sm:text-lg font-bold text-foreground">
              Commandes récentes
            </h2>
          </div>
          <Link prefetch={false}
            href={ADMIN_ORDERS_PATH}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-teal hover:text-brand-orange transition-colors max-md:min-h-11"
          >
            <span>Voir toutes les commandes</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p className="py-10 text-center text-xs text-muted-foreground">
            {loading ? "Chargement des commandes…" : !stats ? "Commandes indisponibles." : "Aucune commande sur cette période."}
          </p>
        ) : (
          <ul className="admin-order-rows divide-y divide-border/60">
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
    </>
  );
}
