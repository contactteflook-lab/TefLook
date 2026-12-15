"use client";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Edit2,
  Eye,
  EyeOff,
  Flame,
  Layers,
  LoaderCircle,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import {
  ArabicFieldInput,
  useArabicKeyboard,
} from "@/components/admin/ArabicVirtualKeyboard";
import {
  ProductCombobox,
  ProductMultiSelectPicker,
} from "@/components/admin/ProductCombobox";
import { getAdminProducts, type AdminProduct } from "@/lib/cod-service";
import {
  computeUpsellPricing,
  type UpsellDiscountType,
  type UpsellOffer,
  type UpsellOfferType,
  type UpsellTriggerMode,
} from "@/lib/upsells";
import { cn } from "@/lib/utils";

const OFFER_TYPE_OPTIONS: {
  value: UpsellOfferType;
  label: string;
  desc: string;
  badgeClass: string;
}[] = [
  {
    value: "product_bundle",
    label: "Page Produit (Upsell)",
    desc: "Au-dessus du bouton Ajouter au panier",
    badgeClass: "bg-[#4B9393]/15 text-[#2E7D70] border-[#4B9393]/30",
  },
  {
    value: "cart_cross_sell",
    label: "Tiroir Panier (Cross-sell)",
    desc: "Recommandation 1-clic dans le panier",
    badgeClass: "bg-[#F67D56]/15 text-[#D65A32] border-[#F67D56]/30",
  },
  {
    value: "post_purchase_cod",
    label: "Post-Commande COD (1-Clic)",
    desc: "Après validation sur la page merci",
    badgeClass: "bg-amber-500/15 text-amber-800 border-amber-500/30",
  },
];

export default function AdminUpsellsPage() {
  const router = useRouter();
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const arabicKbd = useArabicKeyboard();
  const canEdit =
    isSuperAdmin || permissions.products.edit || permissions.orders.edit;
  const canDelete =
    isSuperAdmin || permissions.products.delete || permissions.orders.delete;

  const [offers, setOffers] = useState<UpsellOffer[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [typeFilter, setTypeFilter] = useState<"all" | UpsellOfferType>("all");
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOffer, setEditingOffer] = useState<UpsellOffer | null>(null);
  const [offerToDelete, setOfferToDelete] = useState<UpsellOffer | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    title: "",
    title_ar: "",
    subtitle: "",
    subtitle_ar: "",
    offer_type: "cart_cross_sell" as UpsellOfferType,
    trigger_mode: "all_products" as UpsellTriggerMode,
    trigger_product_ids: [] as string[],
    min_cart_amount: "200",
    offered_product_id: "",
    discount_type: "percentage" as UpsellDiscountType,
    discount_value: "15",
    badge_text: "-15% OFFRE SPÉCIALE",
    priority: "1",
    is_active: true,
  });

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setProducts(getAdminProducts());
      const [upsellsRes, prodRes] = await Promise.all([
        fetch("/api/upsells?includeInactive=true", { cache: "no-store" }),
        fetch("/api/products?includeInactive=true", { cache: "no-store" }),
      ]);
      const upsellsJson = await upsellsRes.json().catch(() => ({}));
      const prodJson = await prodRes.json().catch(() => null);

      if (Array.isArray(prodJson) && prodJson.length > 0) {
        setProducts(prodJson);
      }
      setOffers(Array.isArray(upsellsJson?.offers) ? upsellsJson.offers : []);
      setNeedsMigration(Boolean(upsellsJson?.needsMigration));
    } catch {
      showToast("Erreur lors du chargement des offres upsell.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openCreateModal() {
    setEditingOffer(null);
    setForm({
      title: "",
      title_ar: "",
      subtitle: "Ajoutez ce kit complémentaire à tarif préférentiel",
      subtitle_ar: "أضف هذه المجموعة التكميلية بسعر حصري",
      offer_type: typeFilter === "all" ? "cart_cross_sell" : typeFilter,
      trigger_mode: "all_products",
      trigger_product_ids: [],
      min_cart_amount: "200",
      offered_product_id: products[0]?.id || "",
      discount_type: "percentage",
      discount_value: "15",
      badge_text: "-15% OFFRE SPÉCIALE",
      priority: String(offers.length + 1),
      is_active: true,
    });
    setModalOpen(true);
  }

  function openEditModal(offer: UpsellOffer) {
    setEditingOffer(offer);
    setForm({
      title: offer.title,
      title_ar: offer.title_ar || "",
      subtitle: offer.subtitle || "",
      subtitle_ar: offer.subtitle_ar || "",
      offer_type: offer.offer_type,
      trigger_mode: offer.trigger_mode,
      trigger_product_ids: offer.trigger_product_ids || [],
      min_cart_amount: String(offer.min_cart_amount || 0),
      offered_product_id: offer.offered_product_id || products[0]?.id || "",
      discount_type: offer.discount_type,
      discount_value: String(offer.discount_value || 0),
      badge_text: offer.badge_text || "",
      priority: String(offer.priority || 1),
      is_active: offer.is_active,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || saving) return;

    if (!form.title.trim()) {
      showToast("Veuillez saisir le titre de l'offre.", "error");
      return;
    }
    if (!form.offered_product_id) {
      showToast("Veuillez sélectionner le produit proposé en upsell.", "error");
      return;
    }
    if (
      form.trigger_mode === "specific_products" &&
      form.trigger_product_ids.length === 0
    ) {
      showToast("Sélectionnez au moins un produit déclencheur.", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(editingOffer ? { id: editingOffer.id } : {}),
        title: form.title.trim(),
        title_ar: form.title_ar.trim(),
        subtitle: form.subtitle.trim(),
        subtitle_ar: form.subtitle_ar.trim(),
        offer_type: form.offer_type,
        trigger_mode: form.trigger_mode,
        trigger_product_ids:
          form.trigger_mode === "specific_products" ? form.trigger_product_ids : [],
        min_cart_amount:
          form.trigger_mode === "min_cart_amount"
            ? Number(form.min_cart_amount || 0)
            : 0,
        offered_product_id: form.offered_product_id,
        discount_type: form.discount_type,
        discount_value:
          form.discount_type === "none" ? 0 : Number(form.discount_value || 0),
        badge_text: form.badge_text.trim(),
        priority: Math.max(1, Number(form.priority || 1)),
        is_active: form.is_active,
      };

      const res = await adminFetch("/api/upsells", {
        method: editingOffer ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        showToast(json?.error || "Erreur lors de l'enregistrement.", "error");
        return;
      }

      setModalOpen(false);
      showToast(
        editingOffer
          ? "Offre upsell mise à jour !"
          : "Nouvelle offre upsell créée !"
      );
      await loadData();
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(offer: UpsellOffer) {
    if (!canEdit) return;
    const prevActive = offer.is_active;
    const nextActive = !prevActive;

    setOffers((prev) =>
      prev.map((o) => (o.id === offer.id ? { ...o, is_active: nextActive } : o))
    );

    try {
      const res = await adminFetch("/api/upsells", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: offer.id, is_active: nextActive }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        setOffers((prev) =>
          prev.map((o) => (o.id === offer.id ? { ...o, is_active: prevActive } : o))
        );
        showToast(json?.error || "Erreur lors de la mise à jour.", "error");
        return;
      }
      showToast(nextActive ? "Offre activée sur la boutique." : "Offre masquée.");
      router.refresh();
    } catch {
      setOffers((prev) =>
        prev.map((o) => (o.id === offer.id ? { ...o, is_active: prevActive } : o))
      );
      showToast("Erreur réseau.", "error");
    }
  }

  async function handleConfirmDelete() {
    if (!canDelete || !offerToDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await adminFetch(
        `/api/upsells?id=${encodeURIComponent(offerToDelete.id)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        showToast(json?.error || "Erreur lors de la suppression.", "error");
        return;
      }
      setOffers((prev) => prev.filter((o) => o.id !== offerToDelete.id));
      setOfferToDelete(null);
      showToast("Offre upsell supprimée avec succès.");
      router.refresh();
    } catch {
      showToast("Erreur réseau lors de la suppression.", "error");
    } finally {
      setDeleting(false);
    }
  }

  const activeOffersCount = offers.filter((o) => o.is_active).length;
  const totalConversions = offers.reduce(
    (sum, o) => sum + (Number(o.conversions_count) || 0),
    0
  );
  const totalExtraRevenue = Math.round(
    offers.reduce((sum, o) => sum + (Number(o.revenue_generated_mad) || 0), 0)
  );

  const filteredOffers = useMemo(() => {
    if (typeFilter === "all") return offers;
    return offers.filter((o) => o.offer_type === typeFilter);
  }, [offers, typeFilter]);

  const previewProduct = useMemo(
    () => products.find((p) => p.id === form.offered_product_id) || products[0] || null,
    [products, form.offered_product_id]
  );

  const previewPricing = useMemo(
    () =>
      computeUpsellPricing(
        previewProduct?.priceMad || 199,
        form.discount_type,
        Number(form.discount_value || 0)
      ),
    [previewProduct, form.discount_type, form.discount_value]
  );

  return (
    <div className="space-y-6">
      {toast && (
        <div
          className={cn(
            "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs font-bold text-white",
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          )}
        >
          <CheckCircle2 size={16} />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
            <Sparkles size={26} className="text-[#F67D56]" />
            <span>Upsell &amp; Cross-sell</span>
          </h1>
        </div>

        <div className="admin-page-actions">
          {canEdit && (
              <Button
                type="button"
                onClick={openCreateModal}
                className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl cursor-pointer"
              >
                <Plus size={16} className="mr-1.5" />
                Nouvelle Offre
              </Button>
          )}
        </div>
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      {needsMigration && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
          La table <code className="font-mono font-bold">public.upsell_offers</code>{" "}
          n&apos;est pas encore créée dans Supabase. Exécutez la migration{" "}
          <code className="font-mono font-bold">
            20261206050000_create_upsell_offers.sql
          </code>{" "}
          dans votre Supabase SQL Editor.
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="admin-kpi-label block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Offres Actives
            </p>
            <p className="mt-1.5 admin-kpi-value font-display text-2xl font-black text-foreground tabular-nums">
              {activeOffersCount}
              <span className="text-sm font-semibold text-muted-foreground ml-1.5">
                / {offers.length}
              </span>
            </p>
          </div>
          <div className="hidden shrink-0 place-items-center sm:grid sm:size-11 rounded-2xl bg-[#3D998A]/12 text-[#3D998A]">
            <Layers size={20} />
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="admin-kpi-label block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Conversions
            </p>
            <p className="mt-1.5 admin-kpi-value font-display text-2xl font-black text-[#2E7D70] tabular-nums">
              {totalConversions.toLocaleString("fr-FR")}
            </p>
          </div>
          <div className="hidden shrink-0 place-items-center sm:grid sm:size-11 rounded-2xl bg-emerald-500/12 text-emerald-600">
            <TrendingUp size={20} />
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="admin-kpi-label block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Revenu upsell
            </p>
            <p className="mt-1.5 admin-kpi-value font-display text-2xl font-black text-[#F67D56] tabular-nums">
              {totalExtraRevenue.toLocaleString("fr-FR")}{" "}
              <span className="text-sm font-bold">MAD</span>
            </p>
          </div>
          <div className="hidden shrink-0 place-items-center sm:grid sm:size-11 rounded-2xl bg-[#F67D56]/12 text-[#F67D56]">
            <Wallet size={20} />
          </div>
        </div>
      </div>

      {/* Type Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: "all" as const, label: `Toutes (${offers.length})` },
          {
            id: "product_bundle" as const,
            label: `Page Produit (${offers.filter((o) => o.offer_type === "product_bundle").length})`,
          },
          {
            id: "cart_cross_sell" as const,
            label: `Tiroir Panier (${offers.filter((o) => o.offer_type === "cart_cross_sell").length})`,
          },
          {
            id: "post_purchase_cod" as const,
            label: `Post-Commande COD (${offers.filter((o) => o.offer_type === "post_purchase_cod").length})`,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setTypeFilter(tab.id)}
            className={cn(
              "px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer",
              typeFilter === tab.id
                ? "bg-[#3D998A] text-white border-[#3D998A] shadow-xs"
                : "bg-card text-muted-foreground border-border hover:text-foreground"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Offers List */}
      {loading ? (
        <div className="py-12 grid place-items-center">
          <LoaderCircle size={26} className="animate-spin text-[#3D998A]" />
        </div>
      ) : filteredOffers.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/60 p-10 text-center space-y-3">
          <Sparkles size={32} className="mx-auto text-[#F67D56]/70" />
          <p className="text-sm font-bold text-foreground">
            Aucune offre.
          </p>
          {canEdit && (
            <Button
              type="button"
              onClick={openCreateModal}
              variant="outline"
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              <Plus size={14} className="mr-1.5" />
              Créer ma première offre AOV+
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredOffers.map((offer) => {
            const typeMeta =
              OFFER_TYPE_OPTIONS.find((t) => t.value === offer.offer_type) ||
              OFFER_TYPE_OPTIONS[0];
            const prod = offer.offered_product;
            const pricing = computeUpsellPricing(
              prod?.priceMad || 0,
              offer.discount_type,
              offer.discount_value
            );

            return (
              <div
                key={offer.id}
                className={cn(
                  "rounded-2xl border p-5 shadow-xs transition-all flex flex-col justify-between gap-4",
                  offer.is_active
                    ? "border-border bg-card"
                    : "border-slate-200 bg-slate-50/70 opacity-80"
                )}
              >
                <div className="space-y-3">
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[10px] font-bold",
                          typeMeta.badgeClass
                        )}
                      >
                        {typeMeta.label}
                      </span>
                      <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                        Priorité #{offer.priority}
                      </span>
                      {offer.badge_text && (
                        <span className="rounded-full bg-[#F67D56] px-2.5 py-0.5 text-[10px] font-bold text-white">
                          {offer.badge_text}
                        </span>
                      )}
                    </div>

                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold",
                        offer.is_active
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-200 text-slate-600 border-slate-300"
                      )}
                    >
                      {offer.is_active ? <Eye size={11} /> : <EyeOff size={11} />}
                      {offer.is_active ? "Active" : "Masquée"}
                    </span>
                  </div>

                  {/* Offer Info + Offered Product */}
                  <div className="flex items-start gap-3.5">
                    {prod?.imageUrl ? (
                      <img
                        src={prod.imageUrl}
                        alt=""
                        className="size-16 rounded-xl object-cover border border-border shrink-0 bg-white"
                      />
                    ) : (
                      <div className="size-16 rounded-xl bg-[#F3EFE6] text-[#3D998A] grid place-items-center shrink-0">
                        <Package size={24} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 className="font-display text-base font-bold text-foreground leading-snug">
                        {offer.title}
                      </h3>
                      {offer.subtitle && (
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {offer.subtitle}
                        </p>
                      )}
                      {prod && (
                        <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[#1A3C34] truncate max-w-[200px]">
                            → {prod.title}
                          </span>
                          <span className="font-extrabold text-[#F67D56] tabular-nums">
                            {pricing.finalPriceMad} MAD
                          </span>
                          {pricing.savingsMad > 0 && (
                            <span className="line-through text-[11px] text-muted-foreground tabular-nums">
                              {pricing.originalPriceMad} MAD
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Trigger Summary & Stats */}
                  <div className="rounded-xl bg-[#F9F8F6] border border-border/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-muted-foreground">
                      Déclencheur :{" "}
                      <strong className="text-foreground">
                        {offer.trigger_mode === "all_products"
                          ? "Tous les produits"
                          : offer.trigger_mode === "min_cart_amount"
                            ? `Panier ≥ ${offer.min_cart_amount} MAD`
                            : `${offer.trigger_product_ids.length} produit(s) spécifique(s)`}
                      </strong>
                    </span>

                    <div className="flex items-center gap-3 font-bold tabular-nums">
                      <span className="text-[#2E7D70]">
                        {offer.conversions_count} conversion
                        {offer.conversions_count > 1 ? "s" : ""}
                      </span>
                      <span className="text-[#F67D56]">
                        +{Math.round(offer.revenue_generated_mad)} MAD
                      </span>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                {(canEdit || canDelete) && (
                  <div className="pt-3 border-t border-border/60 flex items-center justify-between gap-2 text-xs">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(offer)}
                        className={cn(
                          "inline-flex items-center gap-2 h-8 px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer",
                          offer.is_active
                            ? "border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100"
                            : "border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200"
                        )}
                      >
                        {offer.is_active ? "Masquer" : "Activer"}
                      </button>
                    )}

                    <div className="flex items-center gap-1.5 ml-auto">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditModal(offer)}
                          className="size-8 rounded-xl border border-border grid place-items-center hover:border-[#3D998A] cursor-pointer"
                          title="Modifier"
                        >
                          <Edit2 size={14} />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setOfferToDelete(offer)}
                          className="size-8 rounded-xl border border-rose-500/30 text-rose-600 grid place-items-center hover:bg-rose-500/10 cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT MODAL WITH LIVE VISUAL PREVIEW */}
      {modalOpen && (
        <div
          className={cn(
            "fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex justify-center p-4 overflow-y-auto",
            arabicKbd?.isOpen ? "items-start pt-6 pb-64" : "items-center"
          )}
        >
          <div className="w-full max-w-3xl rounded-3xl border border-border bg-card p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                {editingOffer
                  ? "Modifier l'offre Upsell"
                  : "Créer une offre Upsell / Cross-sell"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-5 text-xs">
              {/* Live Storefront Offer Preview */}
              <div className="rounded-2xl border border-[#3D998A]/25 bg-gradient-to-br from-[#F4F9F9] to-[#F3EFE6]/60 p-4 space-y-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#2E7D70]">
                  <Flame size={12} className="text-[#F67D56]" />
                  Aperçu visuel client en direct
                </span>

                <div className="rounded-2xl border border-[#4B9393]/25 bg-white p-3.5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {previewProduct?.images?.[0] ? (
                      <img
                        src={previewProduct.images[0]}
                        alt=""
                        className="size-14 rounded-xl object-cover border border-border shrink-0"
                      />
                    ) : (
                      <div className="size-14 rounded-xl bg-[#F3EFE6] text-[#3D998A] grid place-items-center shrink-0">
                        <Package size={20} />
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(form.badge_text || previewPricing.discountLabel) && (
                          <span className="rounded-full bg-[#F67D56] px-2 py-0.5 text-[10px] font-extrabold text-white">
                            {form.badge_text || previewPricing.discountLabel}
                          </span>
                        )}
                        <span className="font-display text-sm font-bold text-[#1A3C34] truncate">
                          {form.title || "Titre de votre offre"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 line-clamp-1">
                        {form.subtitle ||
                          previewProduct?.title ||
                          "Complétez votre commande"}
                      </p>
                      <div className="flex items-center gap-2 pt-0.5">
                        <span className="text-sm font-black text-[#F67D56] tabular-nums">
                          {previewPricing.finalPriceMad} MAD
                        </span>
                        {previewPricing.savingsMad > 0 && (
                          <span className="text-[11px] line-through text-slate-400 tabular-nums">
                            {previewPricing.originalPriceMad} MAD
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <span className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#3D998A] px-3.5 py-2 text-xs font-bold text-white">
                    <ShoppingBag size={13} />
                    {form.offer_type === "post_purchase_cod"
                      ? "Ajouter en 1 clic"
                      : "+ Ajouter"}
                  </span>
                </div>
              </div>

              {/* Offer Type Selector */}
              <div className="space-y-2">
                <label className="block font-bold text-foreground">
                  Emplacement &amp; Type d&apos;offre *
                </label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {OFFER_TYPE_OPTIONS.map((opt) => {
                    const active = form.offer_type === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, offer_type: opt.value }))
                        }
                        className={cn(
                          "rounded-2xl border p-3 text-left transition-all cursor-pointer",
                          active
                            ? "border-[#3D998A] bg-[#3D998A]/10 ring-1 ring-[#3D998A]/30"
                            : "border-border bg-background hover:border-[#3D998A]/40"
                        )}
                      >
                        <p className="font-bold text-foreground">{opt.label}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Title FR / AR */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Titre de l&apos;offre (FR) *</label>
                  <input
                    required
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Ex: Offre Duo"
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs outline-none focus:border-[#3D998A]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Titre de l&apos;offre (Arabe)</label>
                  <ArabicFieldInput
                    value={form.title_ar}
                    onChange={(nextVal) => setForm({ ...form, title_ar: nextVal })}
                    placeholder="مثال: باقة الاكتشاف الثنائية"
                    className="w-full h-10 rounded-xl border border-border bg-background text-xs outline-none focus:border-[#3D998A]"
                  />
                </div>
              </div>

              {/* Subtitle FR / AR */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Accroche / Sous-titre (FR)</label>
                  <input
                    type="text"
                    value={form.subtitle}
                    onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                    placeholder="Ex: Complétez avec la Builder Quest Box à -15%"
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs outline-none focus:border-[#3D998A]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Accroche / Sous-titre (Arabe)</label>
                  <ArabicFieldInput
                    value={form.subtitle_ar}
                    onChange={(nextVal) =>
                      setForm({ ...form, subtitle_ar: nextVal })
                    }
                    placeholder="أضف هذه المجموعة بسعر مخفض"
                    className="w-full h-10 rounded-xl border border-border bg-background text-xs outline-none focus:border-[#3D998A]"
                  />
                </div>
              </div>

              {/* Target Offered Product & Discount */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-2xl border border-border bg-background/60">
                <div className="md:col-span-3">
                  <label className="block font-bold mb-1">
                    Produit proposé en Upsell / Cross-sell *
                  </label>
                  <ProductCombobox
                    products={products}
                    value={form.offered_product_id}
                    onChange={(pid) =>
                      setForm((prev) => ({ ...prev, offered_product_id: pid }))
                    }
                    placeholder="Sélectionner le produit à recommander..."
                    allowClear={false}
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">Type de remise</label>
                  <select
                    value={form.discount_type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        discount_type: e.target.value as UpsellDiscountType,
                      })
                    }
                    className="w-full h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold outline-none"
                  >
                    <option value="none">Aucune (Prix normal)</option>
                    <option value="percentage">Pourcentage (%)</option>
                    <option value="fixed_mad">Réduction fixe (MAD)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">
                    Valeur ({form.discount_type === "percentage" ? "%" : "MAD"})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    disabled={form.discount_type === "none"}
                    value={form.discount_value}
                    onChange={(e) =>
                      setForm({ ...form, discount_value: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border border-border bg-card px-3 text-xs font-bold outline-none disabled:opacity-50"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">Texte du badge</label>
                  <input
                    type="text"
                    value={form.badge_text}
                    onChange={(e) =>
                      setForm({ ...form, badge_text: e.target.value })
                    }
                    placeholder="Ex: -20% OFFRE SPÉCIALE"
                    className="w-full h-10 rounded-xl border border-border bg-card px-3 text-xs outline-none"
                  />
                </div>
              </div>

              {/* Trigger Rules */}
              <div className="space-y-3 p-3.5 rounded-2xl border border-border bg-background/60">
                <label className="block font-bold text-foreground">
                  Règle de déclenchement
                </label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  {[
                    { id: "all_products" as const, label: "Tous les produits" },
                    {
                      id: "specific_products" as const,
                      label: "Produits spécifiques",
                    },
                    {
                      id: "min_cart_amount" as const,
                      label: "Montant minimum panier",
                    },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, trigger_mode: mode.id }))
                      }
                      className={cn(
                        "h-9 px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer",
                        form.trigger_mode === mode.id
                          ? "border-[#3D998A] bg-[#3D998A] text-white"
                          : "border-border bg-card text-foreground hover:border-[#3D998A]/50"
                      )}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {form.trigger_mode === "specific_products" && (
                  <div>
                    <label className="block font-bold mb-1 text-[11px] text-muted-foreground">
                      Afficher cette offre lorsque le client consulte ou a dans son panier :
                    </label>
                    <ProductMultiSelectPicker
                      products={products}
                      selectedIds={form.trigger_product_ids}
                      applyToAll={false}
                      onChange={({ selectedIds, applyToAll }) => {
                        if (applyToAll) {
                          setForm((prev) => ({
                            ...prev,
                            trigger_mode: "all_products",
                            trigger_product_ids: [],
                          }));
                        } else {
                          setForm((prev) => ({
                            ...prev,
                            trigger_product_ids: selectedIds,
                          }));
                        }
                      }}
                      placeholder="Sélectionner un ou plusieurs produits déclencheurs..."
                    />
                  </div>
                )}

                {form.trigger_mode === "min_cart_amount" && (
                  <div className="max-w-xs">
                    <label className="block font-bold mb-1 text-[11px] text-muted-foreground">
                      Sous-total minimum requis (MAD)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={form.min_cart_amount}
                      onChange={(e) =>
                        setForm({ ...form, min_cart_amount: e.target.value })
                      }
                      className="w-full h-10 rounded-xl border border-border bg-card px-3 text-xs font-bold outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Priority & Active Toggle */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block font-bold mb-1">
                    Priorité d&apos;affichage (1 = premier)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value })}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold outline-none"
                  />
                </div>

                <label className="pt-4 inline-flex items-center gap-2.5 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) =>
                      setForm({ ...form, is_active: e.target.checked })
                    }
                    className="size-4 accent-[#3D998A] cursor-pointer"
                  />
                  <span>Offre active et visible sur la boutique</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl text-xs cursor-pointer"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#3D998A] hover:bg-[#2E7D70] text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  {saving && <LoaderCircle size={14} className="animate-spin mr-1.5" />}
                  {editingOffer ? "Enregistrer les modifications" : "Créer l'offre"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {offerToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => !deleting && setOfferToDelete(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-rose-500/12 text-rose-600">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-foreground">
                  Supprimer cette offre upsell ?
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  L&apos;offre « {offerToDelete.title} » sera retirée définitivement du site.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                onClick={() => setOfferToDelete(null)}
                className="rounded-xl text-xs cursor-pointer"
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold gap-1.5 cursor-pointer"
              >
                {deleting ? (
                  <>
                    <LoaderCircle size={14} className="animate-spin" />
                    Suppression...
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    Oui, supprimer
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
