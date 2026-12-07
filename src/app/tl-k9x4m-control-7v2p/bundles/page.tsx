"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Database,
  Edit2,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  LoaderCircle,
  Minus,
  Package,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import {
  ArabicFieldInput,
  ArabicFieldTextarea,
} from "@/components/admin/ArabicVirtualKeyboard";
import {
  BUNDLES_SQL_MIGRATION,
  computeBundleEconomics,
  getBundleSavings,
  getBundleThumbnails,
  slugifyBundleTitle,
  type BundleItemSpec,
  type BundlePricingMode,
  type ProductBundle,
} from "@/lib/bundles";
import type { AdminCategory, AdminProduct } from "@/lib/cod-service";
import { compressImage, formatBytes } from "@/utils/compressImage";
import { cn } from "@/lib/utils";

export default function AdminBundlesPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.products.edit;
  const canDelete = isSuperAdmin || permissions.products.delete;

  const [bundles, setBundles] = useState<ProductBundle[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<ProductBundle | null>(null);
  const [bundleToDelete, setBundleToDelete] = useState<ProductBundle | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [productPickerQuery, setProductPickerQuery] = useState("");
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const [form, setForm] = useState({
    title_fr: "",
    title_ar: "",
    slug: "",
    description_fr: "",
    description_ar: "",
    badge_text: "ÉCONOMISEZ 20%",
    items: [] as BundleItemSpec[],
    pricing_mode: "fixed_price" as BundlePricingMode,
    discount_value: "20",
    bundle_price: "0",
    cover_image: "",
    category_ids: [] as string[],
    is_active: true,
    display_order: "0",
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
      const [bundlesRes, productsRes, catsRes] = await Promise.all([
        fetch("/api/bundles?includeInactive=true", { cache: "no-store" }),
        fetch("/api/products?includeInactive=true", { cache: "no-store" }),
        fetch("/api/categories", { cache: "no-store" }),
      ]);

      const bundlesJson = await bundlesRes.json().catch(() => ({}));
      const productsJson = await productsRes.json().catch(() => []);
      const catsJson = await catsRes.json().catch(() => ({}));

      setBundles(Array.isArray(bundlesJson?.bundles) ? bundlesJson.bundles : []);
      setNeedsMigration(Boolean(bundlesJson?.needsMigration));
      if (Array.isArray(productsJson)) {
        setProducts(productsJson);
      }
      if (Array.isArray(catsJson?.categories)) {
        setCategories(catsJson.categories);
      } else if (Array.isArray(catsJson)) {
        setCategories(catsJson);
      }
    } catch {
      showToast("Erreur lors du chargement des Packs & Bundles.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const productsById = useMemo(() => {
    const map = new Map<string, AdminProduct>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const liveEconomics = useMemo(() => {
    return computeBundleEconomics({
      items: form.items,
      productsById,
      pricingMode: form.pricing_mode,
      discountValue: Number(form.discount_value) || 0,
      fixedBundlePrice: Number(form.bundle_price) || 0,
    });
  }, [
    form.bundle_price,
    form.discount_value,
    form.items,
    form.pricing_mode,
    productsById,
  ]);

  function openCreateModal() {
    setEditingBundle(null);
    setProductPickerQuery("");
    setForm({
      title_fr: "",
      title_ar: "",
      slug: "",
      description_fr: "",
      description_ar: "",
      badge_text: "OFFRE PACK",
      items: [],
      pricing_mode: "fixed_price",
      discount_value: "20",
      bundle_price: "0",
      cover_image: "",
      category_ids: [],
      is_active: true,
      display_order: String(bundles.length + 1),
    });
    setModalOpen(true);
  }

  function openEditModal(bundle: ProductBundle) {
    setEditingBundle(bundle);
    setProductPickerQuery("");
    setForm({
      title_fr: bundle.title_fr,
      title_ar: bundle.title_ar || "",
      slug: bundle.slug,
      description_fr: bundle.description_fr || "",
      description_ar: bundle.description_ar || "",
      badge_text: bundle.badge_text || "",
      items: bundle.items || [],
      pricing_mode: bundle.pricing_mode || "fixed_price",
      discount_value: String(bundle.discount_value ?? 0),
      bundle_price: String(bundle.bundle_price ?? 0),
      cover_image: bundle.cover_image || "",
      category_ids: bundle.category_ids || [],
      is_active: bundle.is_active !== false,
      display_order: String(bundle.display_order ?? 0),
    });
    setModalOpen(true);
  }

  function toggleProductInBundle(productId: string) {
    setForm((prev) => {
      const exists = prev.items.some((i) => i.product_id === productId);
      if (exists) {
        return {
          ...prev,
          items: prev.items.filter((i) => i.product_id !== productId),
        };
      }
      const nextItems = [...prev.items, { product_id: productId, quantity: 1 }];
      const nextEcon = computeBundleEconomics({
        items: nextItems,
        productsById,
        pricingMode: "percentage_discount",
        discountValue: 15,
      });
      return {
        ...prev,
        items: nextItems,
        bundle_price:
          prev.pricing_mode === "fixed_price" &&
          (Number(prev.bundle_price) || 0) <= 0
            ? String(nextEcon.bundlePrice)
            : prev.bundle_price,
      };
    });
  }

  function updateBundleItemQty(productId: string, delta: number) {
    setForm((prev) => ({
      ...prev,
      items: prev.items
        .map((it) =>
          it.product_id === productId
            ? { ...it, quantity: Math.max(1, it.quantity + delta) }
            : it
        )
        .filter((it) => it.quantity > 0),
    }));
  }

  async function handleUploadCoverImage(file: File) {
    if (!file.type.startsWith("image/")) {
      showToast("Veuillez sélectionner un fichier image valide.", "error");
      return;
    }
    setUploadingCover(true);
    try {
      const compressed = await compressImage(file, {
        maxDimension: 1200,
        quality: 0.8,
        targetMaxBytes: 180 * 1024,
      });
      const fd = new FormData();
      fd.append("file", compressed.file);
      const res = await fetch("/api/upload?folder=products", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || "Échec de l'envoi vers Storage.");
      }
      setForm((prev) => ({ ...prev, cover_image: data.url }));
      showToast(
        `Image compressée (${formatBytes(compressed.compressedSize)}) enregistrée sur Supabase Storage !`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur upload image.",
        "error"
      );
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleSaveBundle(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || saving) return;
    if (!form.title_fr.trim()) {
      showToast("Le titre du pack est obligatoire.", "error");
      return;
    }
    if (form.items.length === 0) {
      showToast("Ajoutez au moins un kit produit dans le pack.", "error");
      return;
    }

    setSaving(true);
    try {
      const method = editingBundle ? "PATCH" : "POST";
      const res = await fetch("/api/bundles", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingBundle ? { id: editingBundle.id } : {}),
          title_fr: form.title_fr.trim(),
          title_ar: form.title_ar.trim(),
          slug: form.slug.trim() || slugifyBundleTitle(form.title_fr),
          description_fr: form.description_fr.trim(),
          description_ar: form.description_ar.trim(),
          badge_text: form.badge_text.trim(),
          items: form.items,
          pricing_mode: form.pricing_mode,
          discount_value: Number(form.discount_value) || 0,
          bundle_price:
            form.pricing_mode === "fixed_price"
              ? Number(form.bundle_price) || liveEconomics.bundlePrice
              : liveEconomics.bundlePrice,
          compare_at_price: liveEconomics.compareAtPrice,
          cover_image: form.cover_image.trim(),
          category_ids: form.category_ids,
          is_active: form.is_active,
          display_order: Number(form.display_order) || 0,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        if (json?.needsMigration) setNeedsMigration(true);
        throw new Error(json?.error || "Échec de l'enregistrement.");
      }

      setModalOpen(false);
      showToast(
        editingBundle
          ? "Pack mis à jour avec succès !"
          : "Nouveau Pack créé et publié !"
      );
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors de l'enregistrement.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(bundle: ProductBundle) {
    if (!canEdit) return;
    try {
      const res = await fetch("/api/bundles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: bundle.id, is_active: !bundle.is_active }),
      });
      if (!res.ok) throw new Error("Échec mise à jour statut.");
      await loadData();
      showToast(bundle.is_active ? "Pack masqué." : "Pack activé sur la boutique !");
    } catch {
      showToast("Erreur lors du changement de statut.", "error");
    }
  }

  async function handleMoveOrder(bundle: ProductBundle, delta: -1 | 1) {
    if (!canEdit) return;
    const nextOrder = Math.max(0, (bundle.display_order || 0) + delta);
    try {
      const res = await fetch("/api/bundles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: bundle.id, display_order: nextOrder }),
      });
      if (res.ok) await loadData();
    } catch {}
  }

  async function handleConfirmDelete() {
    if (!bundleToDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/bundles?id=${encodeURIComponent(bundleToDelete.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Erreur suppression.");
      setBundleToDelete(null);
      showToast("Pack supprimé.");
      await loadData();
    } catch {
      showToast("Impossible de supprimer ce pack.", "error");
    } finally {
      setDeleting(false);
    }
  }

  const filteredPickerProducts = useMemo(() => {
    const q = productPickerQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q)
    );
  }, [products, productPickerQuery]);

  return (
    <div className="space-y-6 max-w-6xl">
      {toast && (
        <div
          className={cn(
            "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white",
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
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
              <Layers size={26} className="text-[#2A7B7B]" />
              <span>Bundles &amp; Packs ({bundles.length})</span>
            </h1>
            <span className="rounded-full bg-[#F47B56]/15 text-[#F47B56] px-2.5 py-0.5 text-[10px] font-extrabold">
              AOV+ &amp; Sync Stock/COGS
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Créez des coffrets multi-kits avec calcul automatique du prix barré, des économies client, du COGS combiné et de la déduction de stock.
          </p>
        </div>

        {canEdit && (
          <Button
            type="button"
            onClick={openCreateModal}
            className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs gap-1.5 cursor-pointer shadow-xs"
          >
            <Plus size={15} />
            <span>Créer un Pack / Bundle</span>
          </Button>
        )}
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      {needsMigration && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
            <Database size={16} />
            <span>
              Exécutez{" "}
              <code className="font-mono font-bold">
                20261207040000_create_product_bundles.sql
              </code>{" "}
              dans Supabase Dashboard → SQL Editor pour activer les Bundles.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(BUNDLES_SQL_MIGRATION);
              setCopiedSql(true);
              setTimeout(() => setCopiedSql(false), 2500);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold cursor-pointer"
          >
            <Copy size={12} />
            <span>{copiedSql ? "SQL copié !" : "Copier SQL"}</span>
          </button>
        </div>
      )}

      {/* Bundles Grid */}
      {loading ? (
        <div className="py-16 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
        </div>
      ) : bundles.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-12 text-center space-y-3">
          <Sparkles size={30} className="mx-auto text-[#2A7B7B]/60" />
          <p className="font-bold text-sm text-foreground">
            Aucun pack ou coffret créé pour le moment
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Regroupez 2 ou 3 kits complémentaires avec un prix pack avantageux pour augmenter le panier moyen et suivre votre marge exacte.
          </p>
          {canEdit && (
            <Button
              type="button"
              onClick={openCreateModal}
              className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
            >
              <Plus size={14} className="mr-1.5" />
              Créer mon premier Pack
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {bundles.map((bundle) => {
            const thumbs = getBundleThumbnails(bundle);
            const { savingsMad, savingsPct } = getBundleSavings(bundle);
            const cogs = Number(bundle.total_cogs_mad) || 0;
            const marginMad = Math.round(bundle.bundle_price - cogs);

            return (
              <div
                key={bundle.id}
                className={cn(
                  "rounded-2xl border bg-card overflow-hidden shadow-xs flex flex-col justify-between transition",
                  bundle.is_active
                    ? "border-border"
                    : "border-dashed border-border/70 opacity-75"
                )}
              >
                <div>
                  {/* Cover / Smart Collage */}
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted/40 border-b border-border">
                    {bundle.cover_image ? (
                      <img
                        src={bundle.cover_image}
                        alt={bundle.title_fr}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className={cn(
                          "w-full h-full grid gap-0.5 bg-border",
                          thumbs.length === 1
                            ? "grid-cols-1"
                            : thumbs.length === 2
                            ? "grid-cols-2"
                            : "grid-cols-2 grid-rows-2"
                        )}
                      >
                        {thumbs.slice(0, 4).map((url, idx) => (
                          <img
                            key={`${url}-${idx}`}
                            src={url}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ))}
                      </div>
                    )}

                    <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                      {bundle.badge_text && (
                        <span className="rounded-full bg-[#F47B56] text-white px-2.5 py-0.5 text-[10px] font-extrabold shadow-xs">
                          {bundle.badge_text}
                        </span>
                      )}
                      {savingsPct > 0 && (
                        <span className="rounded-full bg-[#2A7B7B] text-white px-2 py-0.5 text-[10px] font-extrabold shadow-xs">
                          -{savingsPct}%
                        </span>
                      )}
                    </div>

                    <div className="absolute top-2.5 right-2.5">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => void handleToggleActive(bundle)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold shadow-xs cursor-pointer",
                          bundle.is_active
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-800 text-white"
                        )}
                      >
                        {bundle.is_active ? (
                          <>
                            <Eye size={10} />
                            Actif
                          </>
                        ) : (
                          <>
                            <EyeOff size={10} />
                            Masqué
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="p-4 space-y-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-foreground line-clamp-1">
                        {bundle.title_fr}
                      </h2>
                      {bundle.title_ar && (
                        <p
                          dir="rtl"
                          className="text-xs text-muted-foreground font-medium truncate"
                        >
                          {bundle.title_ar}
                        </p>
                      )}
                      <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                        /bundles/{bundle.slug}
                      </p>
                    </div>

                    {/* Included Kits */}
                    <div className="space-y-1 text-xs">
                      <p className="text-[10px] font-bold uppercase text-muted-foreground">
                        Kits inclus ({(bundle.hydrated_items || []).length})
                      </p>
                      <ul className="space-y-1">
                        {(bundle.hydrated_items || []).map((hi) => (
                          <li
                            key={hi.product_id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-muted/35 px-2.5 py-1 text-[11px]"
                          >
                            <span className="truncate font-medium">
                              <strong className="text-[#2A7B7B]">
                                {hi.quantity}×
                              </strong>{" "}
                              {hi.title}
                            </span>
                            <span className="text-muted-foreground shrink-0">
                              Stock: {hi.stockQuantity}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Unit Economics Strip */}
                    <div className="rounded-xl border border-border bg-muted/25 p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          Valeur séparée :
                        </span>
                        <span className="line-through text-muted-foreground">
                          {bundle.compare_at_price} MAD
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-bold">Prix Pack :</span>
                        <span className="font-black text-base text-[#2A7B7B]">
                          {bundle.bundle_price} MAD
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border/60">
                        <span className="text-muted-foreground">
                          COGS combiné : <strong>{cogs} MAD</strong>
                        </span>
                        <span
                          className={cn(
                            "font-bold",
                            marginMad >= 0
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-600"
                          )}
                        >
                          Marge : {marginMad >= 0 ? `+${marginMad}` : marginMad}{" "}
                          MAD
                        </span>
                      </div>
                      {savingsMad > 0 && (
                        <p className="text-[11px] font-semibold text-[#F47B56]">
                          Économie client : {savingsMad} MAD (-{savingsPct}%)
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Footer Controls */}
                <div className="px-4 py-2.5 border-t border-border flex items-center justify-between gap-2 bg-muted/15">
                  <div className="flex items-center gap-1">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleMoveOrder(bundle, -1)}
                          className="size-7 rounded-lg border border-border grid place-items-center hover:bg-muted cursor-pointer"
                          title="Monter l'ordre d'affichage"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMoveOrder(bundle, 1)}
                          className="size-7 rounded-lg border border-border grid place-items-center hover:bg-muted cursor-pointer"
                          title="Descendre l'ordre d'affichage"
                        >
                          <ArrowDown size={12} />
                        </button>
                      </>
                    )}
                    <span className="text-[11px] text-muted-foreground ml-1">
                      Ordre #{bundle.display_order}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {canEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEditModal(bundle)}
                        className="h-7 px-2.5 rounded-lg text-xs gap-1 cursor-pointer"
                      >
                        <Edit2 size={12} />
                        Modifier
                      </Button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setBundleToDelete(bundle)}
                        className="size-7 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 grid place-items-center cursor-pointer"
                        title="Supprimer"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Bundle Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-border bg-card p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-[#2A7B7B]/12 text-[#2A7B7B] grid place-items-center">
                  <Layers size={18} />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold">
                    {editingBundle
                      ? `Modifier le Pack : ${editingBundle.title_fr}`
                      : "Nouveau Pack / Coffret Éducatif"}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Composez votre coffret et visualisez la marge réelle et les économies client en direct.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveBundle(e)} className="space-y-5 text-xs">
              {/* Titles FR / AR */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold mb-1">
                    Titre du Pack (FR) *
                  </label>
                  <input
                    required
                    type="text"
                    value={form.title_fr}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        title_fr: val,
                        slug:
                          !editingBundle && !prev.slug
                            ? slugifyBundleTitle(val)
                            : prev.slug,
                      }));
                    }}
                    placeholder="Ex: Pack Éveil Complet (3 Kits)"
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    Titre du Pack (AR — Clavier arabe inclus)
                  </label>
                  <ArabicFieldInput
                    value={form.title_ar}
                    onChange={(val) =>
                      setForm((prev) => ({ ...prev, title_ar: val }))
                    }
                    placeholder="مثال: باقة التطوير المتكاملة (3 ألعاب)"
                    className="w-full h-10 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                  />
                </div>
              </div>

              {/* Slug / Badge / Display Order */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold mb-1">Slug URL</label>
                  <input
                    type="text"
                    value={form.slug}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, slug: e.target.value }))
                    }
                    placeholder="pack-eveil-complet"
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-mono outline-none focus:border-[#2A7B7B]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    Badge Marketing
                  </label>
                  <input
                    type="text"
                    value={form.badge_text}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, badge_text: e.target.value }))
                    }
                    placeholder="ÉCONOMISEZ 25% / MEILLEURE VENTE"
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold mb-1">Ordre</label>
                    <input
                      type="number"
                      min="0"
                      value={form.display_order}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          display_order: e.target.value,
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-border bg-background w-full cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={form.is_active}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            is_active: e.target.checked,
                          }))
                        }
                        className="accent-[#2A7B7B] size-4"
                      />
                      Actif
                    </label>
                  </div>
                </div>
              </div>

              {/* Multi-Product Selector + Quantity Builder */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 rounded-2xl border border-border bg-muted/20 p-4">
                <div className="lg:col-span-6 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm flex items-center gap-1.5">
                      <Package size={15} className="text-[#2A7B7B]" />
                      1. Sélectionnez les produits du Pack
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {products.length} kits dispo
                    </span>
                  </div>
                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                    <input
                      type="text"
                      value={productPickerQuery}
                      onChange={(e) => setProductPickerQuery(e.target.value)}
                      placeholder="Rechercher un produit ou SKU..."
                      className="w-full h-9 pl-9 pr-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                    />
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {filteredPickerProducts.map((p) => {
                      const selected = form.items.some(
                        (it) => it.product_id === p.id
                      );
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleProductInBundle(p.id)}
                          className={cn(
                            "w-full flex items-center justify-between gap-2.5 p-2 rounded-xl border text-left transition cursor-pointer",
                            selected
                              ? "border-[#2A7B7B] bg-[#2A7B7B]/10"
                              : "border-border bg-card hover:border-[#2A7B7B]/40"
                          )}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={p.images?.[0] || "/images/Untitled Design.png"}
                              alt={p.title}
                              className="size-9 rounded-lg object-cover shrink-0 border border-border"
                            />
                            <div className="min-w-0">
                              <p className="font-bold truncate">{p.title}</p>
                              <p className="text-[10px] text-muted-foreground">
                                Prix : {p.priceMad} MAD · COGS : {p.costPrice ?? 0} MAD · Stock :{" "}
                                {p.stockQuantity ?? 25}
                              </p>
                            </div>
                          </div>
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0",
                              selected
                                ? "bg-[#2A7B7B] text-white"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {selected ? "Inclus ✓" : "+ Ajouter"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Kits & Live Economics Summary */}
                <div className="lg:col-span-6 space-y-3">
                  <span className="font-bold text-sm block">
                    2. Composition &amp; Tarification du Pack ({form.items.length}{" "}
                    kit{form.items.length > 1 ? "s" : ""})
                  </span>

                  {form.items.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border bg-card p-6 text-center text-muted-foreground">
                      Cliquez sur un ou plusieurs kits à gauche pour composer le pack.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {form.items.map((it) => {
                        const prod = productsById.get(it.product_id);
                        return (
                          <div
                            key={it.product_id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-bold truncate">
                                {prod?.title || it.product_id}
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                {(prod?.priceMad || 0) * it.quantity} MAD · COGS{" "}
                                {(prod?.costPrice || 0) * it.quantity} MAD
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  updateBundleItemQty(it.product_id, -1)
                                }
                                className="size-6 rounded-md border border-border grid place-items-center hover:bg-muted cursor-pointer"
                              >
                                <Minus size={11} />
                              </button>
                              <span className="w-6 text-center font-bold">
                                {it.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateBundleItemQty(it.product_id, 1)
                                }
                                className="size-6 rounded-md border border-border grid place-items-center hover:bg-muted cursor-pointer"
                              >
                                <Plus size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  toggleProductInBundle(it.product_id)
                                }
                                className="size-6 rounded-md text-rose-600 hover:bg-rose-50 grid place-items-center cursor-pointer ml-1"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Pricing Mode & Live Calculator */}
                  <div className="rounded-xl border border-[#2A7B7B]/30 bg-card p-3.5 space-y-3">
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ["fixed_price", "Prix fixe (MAD)"],
                          ["percentage_discount", "Remise (%)"],
                          ["fixed_discount", "Remise (MAD)"],
                        ] as [BundlePricingMode, string][]
                      ).map(([mode, lbl]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({ ...prev, pricing_mode: mode }))
                          }
                          className={cn(
                            "py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer transition",
                            form.pricing_mode === mode
                              ? "bg-[#2A7B7B] text-white border-[#2A7B7B]"
                              : "border-border text-muted-foreground"
                          )}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    {form.pricing_mode === "fixed_price" ? (
                      <div>
                        <label className="block font-bold mb-1">
                          Prix du Pack (MAD)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={form.bundle_price}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              bundle_price: e.target.value,
                            }))
                          }
                          className="w-full h-9 px-3 rounded-xl border border-border bg-background font-black text-[#2A7B7B]"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block font-bold mb-1">
                          {form.pricing_mode === "percentage_discount"
                            ? "Pourcentage de réduction (%)"
                            : "Réduction fixe (MAD)"}
                        </label>
                        <input
                          type="number"
                          min="0"
                          max={
                            form.pricing_mode === "percentage_discount"
                              ? 95
                              : undefined
                          }
                          value={form.discount_value}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              discount_value: e.target.value,
                            }))
                          }
                          className="w-full h-9 px-3 rounded-xl border border-border bg-background font-black text-[#2A7B7B]"
                        />
                      </div>
                    )}

                    {/* Automatic Breakdown Metrics */}
                    <div className="space-y-1.5 pt-2 border-t border-border text-xs">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          Valeur totale séparée (Compare-at Price) :
                        </span>
                        <span className="font-bold line-through">
                          {liveEconomics.compareAtPrice} MAD
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          Coût total combiné (COGS) :
                        </span>
                        <span className="font-bold">
                          {liveEconomics.totalCogsMad} MAD
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-bold">Prix final du Pack :</span>
                        <span className="font-black text-[#2A7B7B] text-sm">
                          {liveEconomics.bundlePrice} MAD
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F47B56]/15 text-[#F47B56] px-2.5 py-1 text-[11px] font-extrabold">
                          Le client économise {liveEconomics.savingsMad} MAD (-
                          {liveEconomics.savingsPct}%)
                        </span>
                        <span
                          className={cn(
                            "font-bold text-[11px]",
                            liveEconomics.estimatedMarginMad >= 0
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-600"
                          )}
                        >
                          Marge nette pack :{" "}
                          {liveEconomics.estimatedMarginMad >= 0
                            ? `+${liveEconomics.estimatedMarginMad}`
                            : liveEconomics.estimatedMarginMad}{" "}
                          MAD
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Descriptions FR / AR */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold mb-1">Description (FR)</label>
                  <textarea
                    rows={3}
                    value={form.description_fr}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        description_fr: e.target.value,
                      }))
                    }
                    placeholder="Contenu du coffret, bénéfices éducatifs..."
                    className="w-full p-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Description (AR)</label>
                  <ArabicFieldTextarea
                    rows={3}
                    value={form.description_ar}
                    onChange={(val) =>
                      setForm((prev) => ({ ...prev, description_ar: val }))
                    }
                    placeholder="وصف الباقة ومحتوياتها..."
                    className="w-full p-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                  />
                </div>
              </div>

              {/* Cover Image Upload (WebP -> product-images Storage) & Categories */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-border bg-muted/20 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold flex items-center gap-1.5">
                      <ImagePlus size={14} className="text-[#2A7B7B]" />
                      Image du Pack (WebP &lt; 180 KB → Storage)
                    </span>
                    {form.cover_image && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, cover_image: "" }))
                        }
                        className="text-[11px] font-bold text-[#2A7B7B] hover:underline cursor-pointer"
                      >
                        Utiliser le collage automatique
                      </button>
                    )}
                  </div>

                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void handleUploadCoverImage(f);
                    }}
                    className="hidden"
                  />

                  <div className="flex items-center gap-3">
                    {form.cover_image ? (
                      <img
                        src={form.cover_image}
                        alt="Cover pack"
                        className="size-16 rounded-xl object-cover border border-border shrink-0"
                      />
                    ) : (
                      <div className="size-16 rounded-xl border border-dashed border-border grid grid-cols-2 gap-0.5 overflow-hidden bg-muted shrink-0">
                        {liveEconomics.hydratedItems
                          .slice(0, 4)
                          .map((hi, idx) => (
                            <img
                              key={`${hi.product_id}-${idx}`}
                              src={hi.imageUrl}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ))}
                      </div>
                    )}
                    <div className="flex-1 space-y-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={uploadingCover}
                        onClick={() => coverInputRef.current?.click()}
                        className="rounded-xl text-xs gap-1.5 cursor-pointer"
                      >
                        {uploadingCover ? (
                          <LoaderCircle size={13} className="animate-spin" />
                        ) : (
                          <Upload size={13} />
                        )}
                        {uploadingCover
                          ? "Compression & Upload..."
                          : "Téléverser une couverture WebP"}
                      </Button>
                      <p className="text-[10px] text-muted-foreground">
                        {form.cover_image
                          ? "Image hébergée sur Supabase Storage (product-images)."
                          : "Sans image dédiée, un collage intelligent des kits s'affiche."}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Optional Categories / Pillars */}
                <div className="rounded-2xl border border-border bg-muted/20 p-3.5 space-y-2">
                  <span className="font-bold block">
                    Piliers / Catégories associés (Optionnel)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => {
                      const checked = form.category_ids.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              category_ids: checked
                                ? prev.category_ids.filter((id) => id !== cat.id)
                                : [...prev.category_ids, cat.id],
                            }))
                          }
                          className={cn(
                            "px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer",
                            checked
                              ? "bg-[#2A7B7B] text-white border-[#2A7B7B]"
                              : "bg-card border-border text-muted-foreground hover:border-[#2A7B7B]/40"
                          )}
                        >
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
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
                  disabled={saving || uploadingCover}
                  className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  {saving && (
                    <LoaderCircle size={13} className="animate-spin mr-1.5" />
                  )}
                  {editingBundle
                    ? "Enregistrer le Pack"
                    : "Créer et publier le Pack"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {bundleToDelete && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="size-10 rounded-full bg-rose-500/15 grid place-items-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">
                  Supprimer ce Pack / Bundle ?
                </h3>
                <p className="text-xs text-muted-foreground">
                  {bundleToDelete.title_fr} — Les produits individuels restent intacts dans votre catalogue.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBundleToDelete(null)}
                className="rounded-xl text-xs cursor-pointer"
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                {deleting ? "Suppression..." : "Oui, supprimer"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
