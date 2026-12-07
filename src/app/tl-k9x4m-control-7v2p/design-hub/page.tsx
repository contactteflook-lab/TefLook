"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Copy,
  Database,
  Edit2,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Layers,
  LoaderCircle,
  Palette,
  Plus,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { compressImage } from "@/utils/compressImage";
import { cn } from "@/lib/utils";

type DesignHubTab =
  | "packaging_guidebooks"
  | "social_media"
  | "website_design"
  | "product_design";
type AssetStatus = "en_cours" | "valide" | "archive";

interface BrandDesignAsset {
  id: string;
  category_tab: DesignHubTab;
  title: string;
  asset_type: string;
  design_url: string;
  preview_image_url: string;
  hex_swatches: string[];
  design_notes: string;
  status: AssetStatus;
  created_at: string;
}

const DESIGN_TABS: {
  key: DesignHubTab;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}[] = [
  { key: "packaging_guidebooks", label: "Packaging & Guidebooks", icon: Box },
  { key: "social_media", label: "Social Media Designs", icon: Share2 },
  { key: "website_design", label: "Website Design", icon: Globe },
  { key: "product_design", label: "Product Design", icon: Layers },
];

const TEFLOOK_BRAND_SWATCHES = [
  { hex: "#2A7B7B", name: "Teal Principal" },
  { hex: "#4B9393", name: "Teal Doux" },
  { hex: "#F67D56", name: "Corail Accent" },
  { hex: "#1A3C34", name: "Sapin Foncé" },
  { hex: "#FAF7F2", name: "Crème Serein" },
  { hex: "#FCC846", name: "Or Éveil" },
];

const STATUS_BADGES: Record<AssetStatus, { label: string; cls: string }> = {
  valide: {
    label: "Validé ✓",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  en_cours: {
    label: "En cours",
    cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  archive: {
    label: "Archivé",
    cls: "bg-muted text-muted-foreground",
  },
};

const DESIGN_SQL = `CREATE TABLE IF NOT EXISTS public.brand_design_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_tab TEXT NOT NULL DEFAULT 'packaging_guidebooks' CHECK (category_tab IN ('packaging_guidebooks', 'social_media', 'website_design', 'product_design')),
  title TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'Canva / Figma',
  design_url TEXT NOT NULL DEFAULT '',
  preview_image_url TEXT NOT NULL DEFAULT '',
  hex_swatches TEXT[] NOT NULL DEFAULT '{}'::text[],
  design_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'en_cours' CHECK (status IN ('en_cours', 'valide', 'archive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

export default function AdminDesignHubPage() {
  const [activeTab, setActiveTab] = useState<DesignHubTab>("packaging_guidebooks");
  const [assets, setAssets] = useState<BrandDesignAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingPreview, setUploadingPreview] = useState(false);
  const [editingAsset, setEditingAsset] = useState<BrandDesignAsset | null>(null);
  const [assetToDelete, setAssetToDelete] = useState<BrandDesignAsset | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [customHexInput, setCustomHexInput] = useState("#2A7B7B");

  const [form, setForm] = useState({
    category_tab: "packaging_guidebooks" as DesignHubTab,
    title: "",
    asset_type: "Canva / Figma",
    design_url: "",
    preview_image_url: "",
    hex_swatches: ["#2A7B7B", "#F67D56"] as string[],
    design_notes: "",
    status: "en_cours" as AssetStatus,
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab") as DesignHubTab | null;
      if (t && DESIGN_TABS.some((d) => d.key === t)) {
        setActiveTab(t);
      }
    }
  }, []);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/design-hub", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      setAssets(Array.isArray(json?.assets) ? json.assets : []);
      setNeedsMigration(Boolean(json?.needsMigration));
    } catch {
      showToast("Erreur lors du chargement Design Hub.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  function openCreateModal() {
    setEditingAsset(null);
    setForm({
      category_tab: activeTab,
      title: "",
      asset_type: "Canva / Figma",
      design_url: "",
      preview_image_url: "",
      hex_swatches: ["#2A7B7B", "#F67D56", "#FAF7F2"],
      design_notes: "",
      status: "en_cours",
    });
    setModalOpen(true);
  }

  function openEditModal(asset: BrandDesignAsset) {
    setEditingAsset(asset);
    setForm({
      category_tab: asset.category_tab,
      title: asset.title,
      asset_type: asset.asset_type || "Canva / Figma",
      design_url: asset.design_url || "",
      preview_image_url: asset.preview_image_url || "",
      hex_swatches: Array.isArray(asset.hex_swatches) ? asset.hex_swatches : [],
      design_notes: asset.design_notes || "",
      status: asset.status || "en_cours",
    });
    setModalOpen(true);
  }

  async function handlePreviewUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;

    setUploadingPreview(true);
    try {
      const compressed = await compressImage(file, {
        maxDimension: 1200,
        quality: 0.78,
        targetMaxBytes: 180 * 1024,
      });
      const fd = new FormData();
      fd.append("file", compressed.file);
      const res = await fetch("/api/upload?folder=catalog", {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.url) {
        throw new Error(json?.error || "Échec upload aperçu WebP.");
      }
      setForm((prev) => ({ ...prev, preview_image_url: String(json.url) }));
      showToast("Aperçu WebP envoyé vers Supabase Storage !");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur upload image.",
        "error"
      );
    } finally {
      setUploadingPreview(false);
    }
  }

  function toggleSwatch(hex: string) {
    const upper = hex.toUpperCase();
    setForm((prev) => {
      const exists = prev.hex_swatches.includes(upper);
      return {
        ...prev,
        hex_swatches: exists
          ? prev.hex_swatches.filter((s) => s !== upper)
          : [...prev.hex_swatches, upper],
      };
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || saving) return;
    setSaving(true);
    try {
      const method = editingAsset ? "PATCH" : "POST";
      const res = await fetch("/api/admin/design-hub", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingAsset ? { id: editingAsset.id } : {}),
          ...form,
          title: form.title.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.needsMigration) setNeedsMigration(true);
        throw new Error(json?.error || "Erreur sauvegarde.");
      }
      setModalOpen(false);
      showToast(
        editingAsset
          ? "Asset design mis à jour !"
          : "Nouvel asset ajouté au Design Hub !"
      );
      await loadAssets();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur sauvegarde.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!assetToDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/admin/design-hub?id=${encodeURIComponent(assetToDelete.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Échec suppression.");
      setAssetToDelete(null);
      showToast("Asset supprimé.");
      await loadAssets();
    } catch {
      showToast("Impossible de supprimer l'asset.", "error");
    } finally {
      setDeleting(false);
    }
  }

  const tabAssets = useMemo(
    () => assets.filter((a) => a.category_tab === activeTab),
    [assets, activeTab]
  );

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
              <Palette size={26} className="text-[#2A7B7B]" />
              <span>Design Hub &amp; Assets</span>
            </h1>
            <span className="rounded-full bg-[#2A7B7B]/15 text-[#2A7B7B] px-2.5 py-0.5 text-[10px] font-extrabold">
              Brand Lab
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Bibliothèque centralisée Canva / Figma, packaging, guidebooks, visuels sociaux et codes couleurs officiels TefLook.
          </p>
        </div>

        <Button
          type="button"
          onClick={openCreateModal}
          className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
        >
          <Plus size={15} className="mr-1.5" />
          Nouvel Asset Design
        </Button>
      </div>

      {/* Brand Official Palette Reference Strip (Click to copy Hex) */}
      <div className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-bold text-foreground">
          Palette Officielle TefLook (cliquez pour copier le Hex) :
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {TEFLOOK_BRAND_SWATCHES.map((sw) => (
            <button
              key={sw.hex}
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(sw.hex);
                  showToast(`Couleur ${sw.name} (${sw.hex}) copiée !`);
                } catch {}
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-bold hover:border-[#2A7B7B] transition cursor-pointer"
            >
              <span
                className="size-3.5 rounded-full border border-black/15"
                style={{ backgroundColor: sw.hex }}
              />
              <span>{sw.name}</span>
              <code className="font-mono text-[10px] text-muted-foreground">
                {sw.hex}
              </code>
            </button>
          ))}
        </div>
      </div>

      {needsMigration && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
            <Database size={16} />
            <span>
              Exécutez <code className="font-mono font-bold">20261207020000_create_brand_lab_tables.sql</code> dans Supabase.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(DESIGN_SQL);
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

      {/* 4 Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {DESIGN_TABS.map((tab) => {
          const Icon = tab.icon;
          const count = assets.filter((a) => a.category_tab === tab.key).length;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer",
                activeTab === tab.key
                  ? "bg-[#2A7B7B] text-white shadow-sm"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon size={14} />
              <span>
                {tab.label} ({count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Assets Grid */}
      {loading ? (
        <div className="py-16 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
        </div>
      ) : tabAssets.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-12 text-center space-y-3">
          <ImageIcon size={30} className="mx-auto text-[#2A7B7B]/60" />
          <p className="font-bold text-sm text-foreground">
            Aucun asset dans cette catégorie pour le moment
          </p>
          <Button
            type="button"
            onClick={openCreateModal}
            className="bg-[#2A7B7B] hover:bg-[#226666] text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            <Plus size={14} className="mr-1.5" />
            Ajouter un lien Canva / Figma ou aperçu
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {tabAssets.map((asset) => {
            const st = STATUS_BADGES[asset.status] || STATUS_BADGES.en_cours;
            return (
              <div
                key={asset.id}
                className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs flex flex-col justify-between hover:border-[#2A7B7B]/40 transition"
              >
                <div>
                  {asset.preview_image_url ? (
                    <div className="aspect-[16/10] w-full bg-muted overflow-hidden border-b border-border">
                      <img
                        src={asset.preview_image_url}
                        alt={asset.title}
                        className="size-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="h-24 w-full bg-gradient-to-br from-[#2A7B7B]/10 via-muted/40 to-[#F67D56]/10 border-b border-border flex items-center justify-center text-muted-foreground/50">
                      <Palette size={26} />
                    </div>
                  )}

                  <div className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#2A7B7B]">
                        {asset.asset_type}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                          st.cls
                        )}
                      >
                        {st.label}
                      </span>
                    </div>

                    <h3 className="font-display text-base font-bold text-foreground leading-snug">
                      {asset.title}
                    </h3>

                    {asset.design_notes && (
                      <p className="text-xs text-muted-foreground whitespace-pre-line line-clamp-3">
                        {asset.design_notes}
                      </p>
                    )}

                    {Array.isArray(asset.hex_swatches) &&
                      asset.hex_swatches.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {asset.hex_swatches.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(hex);
                                  showToast(`Hex ${hex} copié !`);
                                } catch {}
                              }}
                              title={`Copier ${hex}`}
                              className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[10px] font-mono font-bold hover:border-[#2A7B7B] cursor-pointer"
                            >
                              <span
                                className="size-2.5 rounded-full border border-black/15"
                                style={{ backgroundColor: hex }}
                              />
                              <span>{hex}</span>
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-border/70 bg-muted/15 flex items-center justify-between gap-2">
                  {asset.design_url ? (
                    <a
                      href={asset.design_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2A7B7B] hover:underline"
                    >
                      <span>Ouvrir Canva / Figma</span>
                      <ExternalLink size={12} />
                    </a>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      Aucun lien externe
                    </span>
                  )}

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(asset)}
                      className="size-7 rounded-lg border border-border grid place-items-center hover:border-[#2A7B7B] cursor-pointer"
                      title="Modifier"
                    >
                      <Edit2 size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssetToDelete(asset)}
                      className="size-7 rounded-lg border border-rose-500/30 text-rose-600 grid place-items-center hover:bg-rose-500/10 cursor-pointer"
                      title="Supprimer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Asset Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                {editingAsset ? "Modifier l'asset design" : "Nouvel Asset Design"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Section</label>
                  <select
                    value={form.category_tab}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        category_tab: e.target.value as DesignHubTab,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-semibold"
                  >
                    {DESIGN_TABS.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">Statut</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        status: e.target.value as AssetStatus,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-semibold"
                  >
                    <option value="en_cours">En cours</option>
                    <option value="valide">Validé ✓</option>
                    <option value="archive">Archivé</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Nom de l&apos;asset *</label>
                <input
                  required
                  type="text"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="Ex: Boîte Packaging Pack Découverte / Guidebook Parents 24p"
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Outil / Type</label>
                  <input
                    type="text"
                    value={form.asset_type}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        asset_type: e.target.value,
                      }))
                    }
                    placeholder="Canva / Figma / Illustrator..."
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    Lien Canva / Figma / Drive
                  </label>
                  <input
                    type="url"
                    value={form.design_url}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        design_url: e.target.value,
                      }))
                    }
                    placeholder="https://www.canva.com/design/..."
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background"
                  />
                </div>
              </div>

              {/* WebP Preview Uploader */}
              <div className="space-y-2">
                <label className="block font-bold">
                  Aperçu visuel (WebP compressé → Supabase Storage)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePreviewUpload}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploadingPreview}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {uploadingPreview ? (
                      <LoaderCircle size={13} className="animate-spin mr-1.5" />
                    ) : (
                      <Upload size={13} className="mr-1.5" />
                    )}
                    Importer aperçu WebP
                  </Button>
                  <input
                    type="url"
                    value={form.preview_image_url}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        preview_image_url: e.target.value,
                      }))
                    }
                    placeholder="Ou URL image..."
                    className="flex-1 min-w-[160px] h-9 px-3 rounded-xl border border-border bg-background"
                  />
                </div>
                {form.preview_image_url && (
                  <img
                    src={form.preview_image_url}
                    alt="Aperçu"
                    className="h-28 w-auto rounded-xl border border-border object-cover"
                  />
                )}
              </div>

              {/* Hex Color Swatches */}
              <div className="space-y-2">
                <label className="block font-bold">
                  Codes Couleurs (Hex Swatches)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {TEFLOOK_BRAND_SWATCHES.map((sw) => {
                    const selected = form.hex_swatches.includes(
                      sw.hex.toUpperCase()
                    );
                    return (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => toggleSwatch(sw.hex)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-mono font-bold cursor-pointer",
                          selected
                            ? "border-[#2A7B7B] bg-[#2A7B7B]/12"
                            : "border-border opacity-60"
                        )}
                      >
                        <span
                          className="size-3 rounded-full border border-black/15"
                          style={{ backgroundColor: sw.hex }}
                        />
                        {sw.hex}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="color"
                    value={customHexInput}
                    onChange={(e) => setCustomHexInput(e.target.value.toUpperCase())}
                    className="size-8 rounded cursor-pointer border border-border"
                  />
                  <input
                    type="text"
                    value={customHexInput}
                    onChange={(e) => setCustomHexInput(e.target.value.toUpperCase())}
                    className="w-28 h-8 px-2 rounded-lg border border-border bg-background font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => toggleSwatch(customHexInput)}
                    className="h-8 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    Ajouter / Retirer Hex
                  </Button>
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">
                  Notes Design / Dimensions / Spécifications
                </label>
                <textarea
                  rows={3}
                  value={form.design_notes}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      design_notes: e.target.value,
                    }))
                  }
                  placeholder="Ex: Format 21x15cm CMJN 300dpi, vernis sélectif sur logo..."
                  className="w-full p-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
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
                  className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  {saving && <LoaderCircle size={13} className="animate-spin mr-1.5" />}
                  Enregistrer
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {assetToDelete && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="size-10 rounded-full bg-rose-500/15 grid place-items-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">
                  Supprimer cet asset design ?
                </h3>
                <p className="text-xs text-muted-foreground">
                  {assetToDelete.title}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAssetToDelete(null)}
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
