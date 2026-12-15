"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Coins,
  Eye,
  FolderTree,
  MapPin,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Truck,
  Users,
  MessageCircle,
  Phone,
  Save,
  LoaderCircle,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  fetchSyncedCODOrders,
  getDashboardStats,
  type CODOrder,
} from "@/lib/cod-service";
import { supabase } from "@/lib/supabase";
import {
  fetchSiteSettings,
  saveSiteSettings,
  cleanWhatsAppNumber,
  normalizeInstagramUrl,
  DEFAULT_INSTAGRAM_URL,
  DEFAULT_SITE_SETTINGS,
  type SiteSettings,
} from "@/lib/site-settings";
import {
  ADMIN_CATEGORIES_PATH,
  ADMIN_CHECKOUT_FIELDS_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_UPSELLS_PATH,
} from "@/lib/admin-config";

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
  const [upsellStats, setUpsellStats] = useState({
    activeOffers: 0,
    totalOffers: 0,
    conversions: 0,
    extraRevenueMad: 0,
  });
  const [isMounted, setIsMounted] = useState(false);

  // WhatsApp Support Settings state
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [settingsToast, setSettingsToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  useEffect(() => {
    setIsMounted(true);

    async function loadDashboard() {
      const [orders, prodRes, revRes, upsellRes] = await Promise.all([
        fetchSyncedCODOrders(),
        fetch("/api/products", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/reviews", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/upsells?includeInactive=true", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const prodCount = Array.isArray(prodRes) ? prodRes.length : undefined;
      const revCount = Array.isArray(revRes) ? revRes.length : undefined;
      setStats(getDashboardStats(orders, prodCount, revCount));
      setRecentOrders(orders.slice(0, 5));

      if (upsellRes && Array.isArray(upsellRes.offers)) {
        const list = upsellRes.offers as Array<{
          is_active?: boolean;
          conversions_count?: number;
          revenue_generated_mad?: number;
        }>;
        setUpsellStats({
          activeOffers: list.filter((o) => o.is_active !== false).length,
          totalOffers: list.length,
          conversions: list.reduce(
            (sum, o) => sum + (Number(o.conversions_count) || 0),
            0
          ),
          extraRevenueMad: Math.round(
            list.reduce(
              (sum, o) => sum + (Number(o.revenue_generated_mad) || 0),
              0
            )
          ),
        });
      }
    }

    void loadDashboard();

    fetchSiteSettings().then((s) => {
      if (s) setSiteSettings(s);
    });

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

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    const res = await saveSiteSettings(siteSettings);
    setIsSavingSettings(false);

    if (res.success && res.data) {
      setSiteSettings(res.data);
      setSettingsToast({ message: "Numéro WhatsApp mis à jour avec succès !", type: "success" });
    } else {
      setSettingsToast({ message: res.error || "Erreur de sauvegarde", type: "error" });
    }

    setTimeout(() => {
      setSettingsToast(null);
    }, 4500);
  };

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
    <div className="space-y-8">
      {/* Settings Toast Notification */}
      {settingsToast && (
        <div
          className={`fixed top-5 right-5 z-50 flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white animate-in fade-in slide-in-from-top-4 ${
            settingsToast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          }`}
        >
          <CheckCircle2 size={18} />
          <span>{settingsToast.message}</span>
        </div>
      )}

      {/* 1. Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            Vue d?ensemble
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Pilotage des flux Cash on Delivery (COD), expéditions au Maroc et catalogue d'éveil.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link href={ADMIN_UPSELLS_PATH}>
            <Button
              variant="outline"
              size="sm"
              className="gap-2 rounded-xl text-xs border-[#2A7B7B]/40 text-[#2A7B7B] hover:bg-[#2A7B7B]/10"
            >
              <Sparkles size={14} className="text-[#F67D56]" />
              <span>Upsell &amp; Cross-sell</span>
            </Button>
          </Link>
          <Link href={ADMIN_PRODUCTS_PATH}>
            <Button variant="outline" size="sm" className="gap-2 rounded-xl text-xs">
              <Plus size={15} />
              Ajouter un produit
            </Button>
          </Link>
          <Link href={ADMIN_ORDERS_PATH}>
            <Button size="sm" className="gap-2 rounded-xl text-xs">
              <Truck size={15} />
              Gérer les commandes ({stats.pendingOrders} en attente)
            </Button>
          </Link>
        </div>
      </div>

      <section aria-label="Indicateurs cl?s" className="admin-kpi-grid">
        {[
          {
            label: "Chiffre d?affaires COD",
            value: stats.totalRevenue.toLocaleString("fr-FR") + " MAD",
            detail: "Commandes livr?es et encaiss?es",
            icon: Coins,
          },
          {
            label: "Commandes re?ues",
            value: stats.totalOrdersCount.toLocaleString("fr-FR"),
            detail: stats.pendingOrders.toLocaleString("fr-FR") + " en attente de confirmation",
            icon: Truck,
          },
          {
            label: "Taux de confirmation",
            value: stats.confirmationRate + "%",
            detail: "Validation t?l?phonique des commandes COD",
            icon: CheckCircle2,
          },
          {
            label: "Produits au catalogue",
            value: stats.productsCount.toLocaleString("fr-FR"),
            detail: "Sur 6 piliers de d?veloppement et d??veil",
            icon: Package,
          },
        ].map(({ label, value, detail, icon: Icon }) => (
          <article key={label} className="admin-kpi">
            <div className="flex items-start justify-between gap-2">
              <h2>{label}</h2>
              <Icon size={17} aria-hidden="true" className="shrink-0 text-[var(--admin-accent)]" />
            </div>
            <p className="admin-kpi-value">{value}</p>
            <p className="text-xs text-muted-foreground">{detail}</p>
          </article>
        ))}
      </section>

      {/* 3. Upsell & Cross-Sell AOV+ Quick Overview Card */}
      <div className="rounded-xl border border-border bg-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="grid size-11 shrink-0 place-items-center rounded-lg bg-[var(--admin-accent-soft)] text-[var(--admin-accent)]">
            <Sparkles size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-extrabold text-foreground">
                Module Upsell &amp; Cross-sell
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              <strong className="text-foreground">{upsellStats.activeOffers}</strong> offre(s) active(s) ·{" "}
              <strong className="text-foreground">{upsellStats.conversions}</strong> conversion(s) ·{" "}
              <strong className="text-[#2A7B7B]">+{upsellStats.extraRevenueMad.toLocaleString("fr-FR")} MAD</strong> de revenu additionnel
            </p>
          </div>
        </div>
        <Link href={ADMIN_UPSELLS_PATH}>
          <Button className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold text-xs rounded-xl gap-2 cursor-pointer">
            <span>Gérer Upsell &amp; Cross-sell</span>
            <ArrowRight size={14} />
          </Button>
        </Link>
      </div>

      {/* 4. Recent COD Orders Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-border">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-foreground">
              Dernières commandes Cash on Delivery (COD)
            </h2>
            <p className="text-xs text-muted-foreground">
              Flux des commandes passées avec règlement en espèces à la livraison
            </p>
          </div>
          <Link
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
                <th role="columnheader" className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border/60">
              {recentOrders.length === 0 ? (
                <tr role="row">
                  <td role="cell" colSpan={6} className="py-10 text-center text-muted-foreground">
                    Aucune commande enregistrée pour le moment.
                  </td>
                </tr>
              ) : (
                recentOrders.map((order) => {
                  const badgeInfo = statusBadges[order.status] || statusBadges.pending;
                  return (
                    <tr role="row" key={order.id} className="hover:bg-secondary/30 transition-colors">
                      <td data-label="N° Commande" role="cell" className="py-4 px-4 sm:px-6 font-bold text-foreground">
                        <Link href={`${ADMIN_ORDERS_PATH}?search=${order.id}`} className="hover:text-brand-teal">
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
                      <td data-label="Actions" role="cell" className="py-4 px-4 text-right whitespace-nowrap">
                        <Link href={`${ADMIN_ORDERS_PATH}?search=${order.id}`}>
                          <Button variant="ghost" size="sm" className="h-8 gap-1.5 rounded-lg text-xs">
                            <Eye size={14} />
                            <span>Détails</span>
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Configuration Support WhatsApp */}
      <div className="rounded-2xl border border-border bg-card p-6 shadow-xs">
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-xl bg-[#25D366]/15 text-[#25D366]">
                <MessageCircle size={22} />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-foreground">
                  Support Client WhatsApp
                </h3>
                <p className="text-xs text-muted-foreground">
                  Configurez le numéro WhatsApp pour le bouton flottant de support et les commandes directes
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                  siteSettings.whatsapp_enabled
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-muted text-muted-foreground border border-border"
                }`}
              >
                <span
                  className={`size-2 rounded-full ${
                    siteSettings.whatsapp_enabled ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground"
                  }`}
                />
                {siteSettings.whatsapp_enabled ? "Bouton Actif sur le site" : "Désactivé"}
              </span>

              <label className="relative inline-flex items-center cursor-pointer ml-2">
                <input
                  type="checkbox"
                  checked={siteSettings.whatsapp_enabled}
                  onChange={(e) =>
                    setSiteSettings({ ...siteSettings, whatsapp_enabled: e.target.checked })
                  }
                  className="sr-only peer"
                />
                <div className="w-10 h-5.5 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-[#25D366]" />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-4 items-end">
            <div className="sm:col-span-5 space-y-1">
              <label className="block text-xs font-bold text-foreground">
                Numéro WhatsApp / WhatsApp Phone *
              </label>
              <div className="relative">
                <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none">
                  <span className="text-sm">🇲🇦</span>
                  <Phone size={13} className="text-muted-foreground" />
                </div>
                <input
                  type="text"
                  required
                  value={siteSettings.whatsapp_phone}
                  onChange={(e) =>
                    setSiteSettings({ ...siteSettings, whatsapp_phone: e.target.value })
                  }
                  placeholder="+212600000000 ou 0661234567"
                  className="w-full h-10 pl-14 pr-3 rounded-xl border border-border bg-background text-xs sm:text-sm font-semibold outline-none focus:border-[#25D366]"
                />
              </div>
              <p className="text-[10px] text-muted-foreground">
                Format marocain local ou international supporté.
              </p>
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="block text-xs font-bold text-foreground">
                Position du bouton
              </label>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-background p-1 h-10">
                <button
                  type="button"
                  onClick={() => setSiteSettings({ ...siteSettings, whatsapp_position: "left" })}
                  className={`rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    siteSettings.whatsapp_position === "left"
                      ? "bg-[#25D366] text-white shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Bas à gauche
                </button>
                <button
                  type="button"
                  onClick={() => setSiteSettings({ ...siteSettings, whatsapp_position: "right" })}
                  className={`rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    siteSettings.whatsapp_position !== "left"
                      ? "bg-[#25D366] text-white shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Bas à droite
                </button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Haut de page placé à l&apos;opposé.
              </p>
            </div>

            <div className="sm:col-span-2 flex items-center sm:pb-4">
              <a
                href={`https://wa.me/${cleanWhatsAppNumber(siteSettings.whatsapp_phone)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border border-border hover:border-[#25D366] hover:text-[#25D366] text-xs font-bold text-foreground bg-secondary/50 transition-colors"
              >
                <ExternalLink size={13} />
                <span>Tester</span>
              </a>
            </div>

            <div className="sm:col-span-2 flex items-center sm:pb-4">
              <Button
                type="submit"
                disabled={isSavingSettings}
                className="w-full h-10 bg-brand-orange text-white hover:bg-brand-orange/90 font-bold text-xs sm:text-sm cursor-pointer"
              >
                {isSavingSettings ? (
                  <>
                    <LoaderCircle size={14} className="animate-spin mr-1.5" />
                    ...
                  </>
                ) : (
                  <>
                    <Save size={14} className="mr-1.5" />
                    Enregistrer
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Instagram URL Row */}
          <div className="pt-3 border-t border-border/70 grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-4 items-end">
            <div className="sm:col-span-9 space-y-1">
              <label className="block text-xs font-bold text-foreground">
                Lien Instagram / Instagram URL
              </label>
              <div className="relative">
                <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                  <span className="grid size-5 place-items-center rounded-md bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888] text-white">
                    <svg
                      viewBox="0 0 24 24"
                      className="size-3.5 fill-none stroke-current stroke-[2.2]"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                    </svg>
                  </span>
                </div>
                <input
                  type="text"
                  value={siteSettings.instagram_url}
                  onChange={(e) =>
                    setSiteSettings({ ...siteSettings, instagram_url: e.target.value })
                  }
                  placeholder="https://instagram.com/teflook"
                  className="w-full h-10 pl-11 pr-3 rounded-xl border border-border bg-background text-xs sm:text-sm font-medium outline-none focus:border-[#dc2743]"
                />
              </div>
              <p className="text-[10px] text-muted-foreground">
                Affiché dans le pied de page de la boutique. Laissez vide pour utiliser le compte officiel par défaut.
              </p>
            </div>

            <div className="sm:col-span-3 flex items-center sm:pb-4">
              <a
                href={normalizeInstagramUrl(siteSettings.instagram_url) || DEFAULT_INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border border-border hover:border-[#dc2743] hover:text-[#dc2743] text-xs font-bold text-foreground bg-secondary/50 transition-colors"
              >
                <ExternalLink size={13} />
                <span>Ouvrir Instagram</span>
              </a>
            </div>
          </div>
        </form>
      </div>

      {/* 5. Delivery Pipeline & Moroccan Coverage */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Column 1 & 2: Process Steps */}
        <div className="lg:col-span-2 rounded-2xl border border-border bg-card p-6 shadow-xs">
          <h3 className="font-display text-base font-bold text-foreground mb-1">
            Circuit Opérationnel Cash on Delivery (Maroc)
          </h3>
          <p className="text-xs text-muted-foreground mb-6">
            Procédure standard pour garantir 0 impayé et un taux de livraison maximal
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div className="rounded-xl border border-border p-4 bg-[#F9F8F6] relative">
              <div className="size-6 rounded-full bg-brand-teal text-white font-bold grid place-items-center mb-3 text-[11px]">
                1
              </div>
              <h4 className="font-bold text-foreground">Commande en ligne</h4>
              <p className="mt-1 text-muted-foreground text-[11px]">
                Le client valide son panier sans payer d'avance.
              </p>
            </div>

            <div className="rounded-xl border border-border p-4 bg-[#F9F8F6] relative">
              <div className="size-6 rounded-full bg-brand-teal text-white font-bold grid place-items-center mb-3 text-[11px]">
                2
              </div>
              <h4 className="font-bold text-foreground">Appel de confirmation</h4>
              <p className="mt-1 text-muted-foreground text-[11px]">
                Validation de l'adresse et de l'heure idéale de livraison.
              </p>
            </div>

            <div className="rounded-xl border border-border p-4 bg-[#F9F8F6] relative">
              <div className="size-6 rounded-full bg-brand-teal text-white font-bold grid place-items-center mb-3 text-[11px]">
                3
              </div>
              <h4 className="font-bold text-foreground">Expédition 24/48h</h4>
              <p className="mt-1 text-muted-foreground text-[11px]">
                Prise en charge par le transporteur local partout au Maroc.
              </p>
            </div>

            <div className="rounded-xl border border-emerald-300 p-4 bg-emerald-50/50 relative">
              <div className="size-6 rounded-full bg-emerald-600 text-white font-bold grid place-items-center mb-3 text-[11px]">
                4
              </div>
              <h4 className="font-bold text-emerald-950">Paiement en espèces</h4>
              <p className="mt-1 text-emerald-800 text-[11px]">
                Remise du colis et encaissement direct par le livreur.
              </p>
            </div>
          </div>
        </div>

        {/* Column 3: Quick Shortcuts */}
        <div className="rounded-2xl border border-border bg-card p-6 shadow-xs flex flex-col justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-foreground mb-1">
              Raccourcis Administrateur
            </h3>
            <p className="text-xs text-muted-foreground mb-4">
              Accès rapide aux modules de gestion
            </p>

            <div className="space-y-2.5">
              <Link
                href={ADMIN_ORDERS_PATH}
                className="flex items-center justify-between rounded-xl border border-border p-3 hover:border-brand-teal hover:bg-brand-mist/30 transition-all text-xs font-bold text-foreground"
              >
                <div className="flex items-center gap-2.5">
                  <Truck size={16} className="text-brand-orange" />
                  <span>Traiter les commandes COD</span>
                </div>
                <ArrowRight size={14} className="text-muted-foreground" />
              </Link>

              <Link
                href={ADMIN_CHECKOUT_FIELDS_PATH}
                className="flex items-center justify-between rounded-xl border border-border p-3 hover:border-brand-teal hover:bg-brand-mist/30 transition-all text-xs font-bold text-foreground"
              >
                <div className="flex items-center gap-2.5">
                  <ClipboardList size={16} className="text-brand-teal" />
                  <span>Personnaliser le formulaire COD</span>
                </div>
                <ArrowRight size={14} className="text-muted-foreground" />
              </Link>

              <Link
                href={ADMIN_PRODUCTS_PATH}
                className="flex items-center justify-between rounded-xl border border-border p-3 hover:border-brand-teal hover:bg-brand-mist/30 transition-all text-xs font-bold text-foreground"
              >
                <div className="flex items-center gap-2.5">
                  <Package size={16} className="text-brand-teal" />
                  <span>Ajouter / Modifier des produits</span>
                </div>
                <ArrowRight size={14} className="text-muted-foreground" />
              </Link>

              <Link
                href={ADMIN_UPSELLS_PATH}
                className="flex items-center justify-between rounded-xl border border-[#F67D56]/30 bg-[#F67D56]/5 p-3 hover:border-[#2A7B7B] hover:bg-[#2A7B7B]/10 transition-all text-xs font-bold text-foreground"
              >
                <div className="flex items-center gap-2.5">
                  <Sparkles size={16} className="text-[#F67D56]" />
                  <span>Upsell &amp; Cross-sell</span>
                </div>
                <ArrowRight size={14} className="text-muted-foreground" />
              </Link>

              <Link
                href={ADMIN_CATEGORIES_PATH}
                className="flex items-center justify-between rounded-xl border border-border p-3 hover:border-brand-teal hover:bg-brand-mist/30 transition-all text-xs font-bold text-foreground"
              >
                <div className="flex items-center gap-2.5">
                  <FolderTree size={16} className="text-brand-teal" />
                  <span>Configurer les 6 catégories</span>
                </div>
                <ArrowRight size={14} className="text-muted-foreground" />
              </Link>

              <Link
                href={ADMIN_REVIEWS_PATH}
                className="flex items-center justify-between rounded-xl border border-border p-3 hover:border-brand-teal hover:bg-brand-mist/30 transition-all text-xs font-bold text-foreground"
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 size={16} className="text-emerald-600" />
                  <span>Modérer les avis & Acheteurs vérifiés</span>
                </div>
                <ArrowRight size={14} className="text-muted-foreground" />
              </Link>

              <Link
                href={ADMIN_SETTINGS_PATH}
                className="flex items-center justify-between rounded-xl border border-border p-3 hover:border-brand-teal hover:bg-brand-mist/30 transition-all text-xs font-bold text-foreground"
              >
                <div className="flex items-center gap-2.5">
                  <MessageCircle size={16} className="text-[#25D366]" />
                  <span>Support & Numéro WhatsApp</span>
                </div>
                <ArrowRight size={14} className="text-muted-foreground" />
              </Link>
            </div>
          </div>

          <div className="pt-4 border-t border-border mt-4 text-[11px] text-muted-foreground text-center">
            TefLook E-Commerce v2.4 · Conçu pour les familles marocaines
          </div>
        </div>
      </div>
    </div>
  );
}
