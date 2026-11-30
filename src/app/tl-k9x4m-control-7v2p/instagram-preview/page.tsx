"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Film,
  Grid3X3,
  Heart,
  ImagePlus,
  LoaderCircle,
  MessageCircle,
  Moon,
  Play,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { cn } from "@/lib/utils";

type AssetType = "highlight" | "post" | "reel";

interface InstagramPreviewAsset {
  id: string;
  asset_type: AssetType;
  title: string;
  caption: string;
  image_url: string;
  storage_path: string | null;
  original_size: number;
  compressed_size: number;
  created_by: string | null;
  expires_at: string;
  created_at: string;
}

interface DevicePreset {
  id: string;
  name: string;
  width: number;
  height: number;
  notch: "island" | "punch" | "classic";
}

const DEVICE_PRESETS: DevicePreset[] = [
  { id: "iphone-16-pro", name: "iPhone 16 Pro", width: 402, height: 874, notch: "island" },
  { id: "iphone-15", name: "iPhone 15", width: 393, height: 852, notch: "island" },
  { id: "iphone-se", name: "iPhone SE", width: 375, height: 667, notch: "classic" },
  { id: "galaxy-s24", name: "Samsung Galaxy S24", width: 360, height: 780, notch: "punch" },
  { id: "pixel-8", name: "Google Pixel 8", width: 412, height: 915, notch: "punch" },
];

const ASSET_TYPE_OPTIONS: {
  value: AssetType;
  label: string;
  hint: string;
  ratio: string;
}[] = [
  {
    value: "highlight",
    label: "Highlight Icon",
    hint: "Icône circulaire de Story à la une (400×400)",
    ratio: "1:1",
  },
  {
    value: "post",
    label: "Post (Square 1:1)",
    hint: "Publication carrée du feed (1080×1080)",
    ratio: "1:1",
  },
  {
    value: "reel",
    label: "Reel Thumbnail (Vertical 9:16)",
    hint: "Couverture Reel verticale (1080×1920)",
    ratio: "9:16",
  },
];

const TEFLOOK_PALETTE = [
  { name: "Teal", hex: "#4B9393" },
  { name: "Coral", hex: "#F67D56" },
  { name: "Ochre", hex: "#FCC846" },
  { name: "Forest", hex: "#1A3C34" },
  { name: "Sand", hex: "#F3EFE6" },
];

const IG_SQL_MIGRATION = `CREATE TABLE IF NOT EXISTS public.instagram_preview_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_type TEXT NOT NULL CHECK (asset_type IN ('highlight', 'post', 'reel')),
  title TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  storage_path TEXT,
  original_size INTEGER NOT NULL DEFAULT 0,
  compressed_size INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.instagram_preview_assets ENABLE ROW LEVEL SECURITY;`;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 Ko";
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function getDaysRemaining(expiresAtIso: string): number {
  const diff = Date.parse(expiresAtIso) - Date.now();
  return Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

async function compressImageForInstagram(
  file: File,
  assetType: AssetType
): Promise<{ blob: Blob; originalSize: number; compressedSize: number }> {
  const originalSize = file.size;
  const maxDim = assetType === "highlight" ? 480 : assetType === "post" ? 1080 : 1280;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;

      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve({ blob: file, originalSize, compressedSize: file.size });
        return;
      }

      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve({ blob: file, originalSize, compressedSize: file.size });
          } else {
            resolve({ blob, originalSize, compressedSize: blob.size });
          }
        },
        "image/webp",
        0.84
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, originalSize, compressedSize: file.size });
    };

    img.src = objectUrl;
  });
}

export default function AdminInstagramPreviewPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.instagram_preview.edit;
  const canDelete = isSuperAdmin || permissions.instagram_preview.delete;

  const [assets, setAssets] = useState<InstagramPreviewAsset[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Simulator controls
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("iphone-16-pro");
  const [igTheme, setIgTheme] = useState<"light" | "dark">("light");
  const [igTab, setIgTab] = useState<"grid" | "reels">("grid");
  const [selectedAsset, setSelectedAsset] = useState<InstagramPreviewAsset | null>(null);

  // Upload form state
  const [assetType, setAssetType] = useState<AssetType>("post");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [lastCompressionStat, setLastCompressionStat] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  const loadAssets = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/admin/instagram-preview", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(json?.error || "Impossible de charger le studio Instagram.", "error");
        return;
      }
      setAssets(Array.isArray(json.assets) ? json.assets : []);
      setNeedsMigration(Boolean(json.needsMigration));
      if (typeof json.deletedExpiredCount === "number" && json.deletedExpiredCount > 0) {
        showToast(
          `${json.deletedExpiredCount} visuel(s) expiré(s) (>30 jours) supprimé(s) automatiquement.`
        );
      }
    } catch {
      showToast("Erreur réseau lors du chargement.", "error");
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !canEdit || isUploading) return;

    setIsUploading(true);
    setLastCompressionStat(null);
    try {
      const { blob, originalSize, compressedSize } =
        await compressImageForInstagram(file, assetType);

      const savedPct =
        originalSize > 0
          ? Math.max(0, Math.round(((originalSize - compressedSize) / originalSize) * 100))
          : 0;

      const compressedFile = new File(
        [blob],
        file.name.replace(/\.[^.]+$/, "") + ".webp",
        { type: blob.type || "image/webp" }
      );

      const fd = new FormData();
      fd.append("file", compressedFile);
      fd.append("asset_type", assetType);
      fd.append("title", title.trim());
      fd.append("caption", caption.trim());
      fd.append("original_size", String(originalSize));
      fd.append("compressed_size", String(compressedSize));

      const res = await fetch("/api/admin/instagram-preview", {
        method: "POST",
        credentials: "same-origin",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.needsMigration) setNeedsMigration(true);
        showToast(json?.error || "Échec du téléversement.", "error");
        return;
      }

      if (json.asset) {
        setAssets((prev) => [json.asset, ...prev]);
        setSelectedAsset(json.asset);
      }
      setLastCompressionStat(
        `${formatBytes(originalSize)} → ${formatBytes(compressedSize)} (-${savedPct}%)`
      );
      setTitle("");
      setCaption("");
      showToast("Visuel compressé et ajouté au simulateur @teflook !");
    } catch {
      showToast("Erreur lors de la compression ou de l'envoi.", "error");
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDelete(asset: InstagramPreviewAsset) {
    if (!canDelete) return;
    if (!window.confirm("Supprimer ce visuel de prévisualisation ?")) return;

    const res = await fetch(
      `/api/admin/instagram-preview?id=${encodeURIComponent(asset.id)}`,
      { method: "DELETE", credentials: "same-origin" }
    );
    if (res.ok) {
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
      if (selectedAsset?.id === asset.id) setSelectedAsset(null);
      showToast("Visuel supprimé.");
    } else {
      showToast("Impossible de supprimer ce visuel.", "error");
    }
  }

  const device =
    DEVICE_PRESETS.find((d) => d.id === selectedDeviceId) || DEVICE_PRESETS[0];

  const highlights = assets.filter((a) => a.asset_type === "highlight");
  const feedAssets = assets.filter(
    (a) => a.asset_type === "post" || a.asset_type === "reel"
  );
  const reelAssets = assets.filter((a) => a.asset_type === "reel");
  const displayedGrid = igTab === "reels" ? reelAssets : feedAssets;

  const isIgDark = igTheme === "dark";

  // Scale phone cleanly so tall devices fit comfortably without clipping
  const phoneScale = device.height > 860 ? 0.84 : device.height > 760 ? 0.9 : 0.95;

  return (
    <div className="space-y-6 max-w-7xl">
      {toast && (
        <div
          role="status"
          className={cn(
            "fixed top-5 end-5 z-50 flex items-center gap-2.5 px-5 py-3.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white",
            toast.type === "error" ? "bg-[#F67D56]" : "bg-[#4B9393]"
          )}
        >
          <CheckCircle2 size={17} />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#4B9393]/15">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-[#4B9393]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#4B9393] mb-2">
            <Camera size={13} />
            <span>Studio Visuel @teflook</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1A3C34]">
            Instagram Preview &amp; Assets Studio
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#1A3C34]/70">
            Testez vos Highlights, Posts 1:1 et Reels 9:16 sur écrans smartphones réels avant publication (rétention auto 30 jours).
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={isLoading}
          onClick={() => void loadAssets()}
          className="rounded-2xl border-[#4B9393]/25 bg-white text-[#1A3C34] hover:bg-[#F3EFE6] text-xs font-semibold cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw size={14} className={cn("me-1.5", isLoading && "animate-spin")} />
          Actualiser
        </Button>
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      {needsMigration && (
        <div className="rounded-3xl border border-[#4B9393]/25 bg-[#F3EFE6] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#1A3C34]">
              <Database size={17} className="text-[#4B9393]" />
              <span>
                Table Supabase <code className="text-[#F67D56]">instagram_preview_assets</code> requise
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(IG_SQL_MIGRATION);
                setCopiedSql(true);
                setTimeout(() => setCopiedSql(false), 2500);
              }}
              className="rounded-xl bg-[#4B9393] text-white text-xs font-bold cursor-pointer"
            >
              <Copy size={13} className="me-1.5" />
              {copiedSql ? "SQL copié !" : "Copier le SQL"}
            </Button>
          </div>
          <pre className="rounded-2xl bg-[#1A3C34] text-[#F3EFE6] p-3.5 text-[11px] overflow-x-auto">
            {IG_SQL_MIGRATION}
          </pre>
        </div>
      )}

      {/* Main 2-Column Studio Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Upload, Categorization, Palette & Asset Library */}
        <div className="xl:col-span-7 space-y-6">
          {/* Upload Card */}
          <div className="rounded-3xl border border-[#4B9393]/20 bg-white p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImagePlus size={18} className="text-[#4B9393]" />
                <h2 className="font-display text-base font-extrabold text-[#1A3C34]">
                  Importer un visuel de prévisualisation
                </h2>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F3EFE6] px-2.5 py-1 text-[10px] font-bold text-[#1A3C34]/75">
                <Clock size={11} className="text-[#F67D56]" />
                Auto-suppression 30j
              </span>
            </div>

            {/* Required Type Selector */}
            <div>
              <label className="block text-xs font-bold text-[#1A3C34] mb-2">
                Type de contenu Instagram *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {ASSET_TYPE_OPTIONS.map((opt) => {
                  const active = assetType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setAssetType(opt.value)}
                      className={cn(
                        "rounded-2xl border p-3 text-left transition-all",
                        canEdit ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                        active
                          ? "border-[#4B9393] bg-[#4B9393]/10 ring-2 ring-[#4B9393]/20"
                          : "border-[#4B9393]/20 bg-[#F3EFE6]/40 hover:border-[#4B9393]/50"
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-extrabold text-[#1A3C34]">
                          {opt.label}
                        </span>
                        <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#4B9393]">
                          {opt.ratio}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#1A3C34]/65 mt-1 leading-snug">
                        {opt.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#1A3C34] mb-1">
                  Titre / Label Highlight (optionnel)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    assetType === "highlight" ? "Ex: Montessori" : "Ex: Coffret Éveil Bois"
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#4B9393]/20 bg-[#F3EFE6]/40 text-xs text-[#1A3C34] outline-none focus:border-[#4B9393] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1A3C34] mb-1">
                  Légende / Note (optionnel)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Ex: Lancement collection hiver..."
                  className="w-full h-10 px-3 rounded-xl border border-[#4B9393]/20 bg-[#F3EFE6]/40 text-xs text-[#1A3C34] outline-none focus:border-[#4B9393] disabled:opacity-60"
                />
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={(e) => void handleFileSelect(e)}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button
                type="button"
                disabled={!canEdit || isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="h-11 rounded-2xl bg-[#4B9393] hover:bg-[#3D7B7B] text-white font-display font-bold text-xs sm:text-sm px-5 cursor-pointer disabled:opacity-50"
              >
                {isUploading ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin me-2" />
                    Compression &amp; envoi...
                  </>
                ) : (
                  <>
                    <Upload size={16} className="me-2" />
                    Téléverser &amp; Compresser (WebP)
                  </>
                )}
              </Button>

              {lastCompressionStat && (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-[11px] font-bold text-emerald-700">
                  <Sparkles size={13} />
                  Compressé : {lastCompressionStat}
                </span>
              )}
            </div>
          </div>

          {/* TefLook Palette Reference */}
          <div className="rounded-3xl border border-[#4B9393]/20 bg-white p-4 sm:p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#1A3C34]">
                  Palette Officielle @teflook
                </h3>
                <p className="text-[11px] text-[#1A3C34]/65">
                  Vérifiez l&apos;harmonie visuelle de vos miniatures avec nos couleurs signatures.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {TEFLOOK_PALETTE.map((c) => (
                  <div
                    key={c.hex}
                    className="flex items-center gap-1.5 rounded-full border border-[#4B9393]/20 bg-[#F3EFE6]/50 px-2.5 py-1 text-[10px] font-bold text-[#1A3C34]"
                  >
                    <span
                      className="size-3.5 rounded-full border border-black/10"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span>{c.name}</span>
                    <span className="font-mono opacity-65">{c.hex}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Uploaded Assets Library */}
          <div className="rounded-3xl border border-[#4B9393]/20 bg-white p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-extrabold text-[#1A3C34]">
                Visuels en file de prévisualisation ({assets.length})
              </h2>
              <span className="text-[11px] text-[#1A3C34]/60">
                Stockage temporaire 30 jours
              </span>
            </div>

            {isLoading && assets.length === 0 ? (
              <div className="py-10 flex flex-col items-center gap-2 text-xs text-[#1A3C34]/60">
                <LoaderCircle size={22} className="animate-spin text-[#4B9393]" />
                <span>Chargement des visuels...</span>
              </div>
            ) : assets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#4B9393]/25 p-8 text-center text-xs text-[#1A3C34]/60">
                Aucun visuel importé pour le moment. Téléversez un Highlight, Post 1:1 ou Reel 9:16 ci-dessus pour le tester dans le téléphone.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {assets.map((asset) => {
                  const daysLeft = getDaysRemaining(asset.expires_at);
                  const isSelected = selectedAsset?.id === asset.id;
                  return (
                    <div
                      key={asset.id}
                      onClick={() => setSelectedAsset(asset)}
                      className={cn(
                        "flex items-center gap-3 rounded-2xl border p-3 transition-all cursor-pointer",
                        isSelected
                          ? "border-[#F67D56] bg-[#F67D56]/8"
                          : "border-[#4B9393]/15 bg-[#F3EFE6]/35 hover:border-[#4B9393]/40"
                      )}
                    >
                      <img
                        src={asset.image_url}
                        alt={asset.title || asset.asset_type}
                        className={cn(
                          "size-14 object-cover shrink-0 border border-black/10",
                          asset.asset_type === "highlight" ? "rounded-full" : "rounded-xl"
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="rounded-md bg-[#4B9393]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#4B9393] uppercase">
                            {asset.asset_type === "highlight"
                              ? "Highlight"
                              : asset.asset_type === "reel"
                                ? "Reel 9:16"
                                : "Post 1:1"}
                          </span>
                          <span className="text-[10px] font-semibold text-[#1A3C34]/60">
                            Expire dans {daysLeft}j
                          </span>
                        </div>
                        <p className="text-xs font-bold text-[#1A3C34] truncate mt-1">
                          {asset.title || "Sans titre"}
                        </p>
                        <p className="text-[10px] text-[#1A3C34]/55 truncate">
                          {formatBytes(asset.compressed_size || asset.original_size)}
                        </p>
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(asset);
                          }}
                          className="grid size-8 place-items-center rounded-xl text-red-500 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                          title="Supprimer ce visuel"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right 5 cols: Smartphone Screen Frame Simulator */}
        <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-4">
          {/* Device & Mode Controls */}
          <div className="rounded-3xl border border-[#4B9393]/20 bg-white p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#1A3C34]">
                <Smartphone size={16} className="text-[#4B9393]" />
                <span>Simulateur Écran Mobile</span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setIgTheme((prev) => (prev === "light" ? "dark" : "light"))
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#4B9393]/25 bg-[#F3EFE6]/60 px-3 py-1.5 text-[11px] font-bold text-[#1A3C34] hover:border-[#4B9393] cursor-pointer"
              >
                {isIgDark ? <Sun size={13} /> : <Moon size={13} />}
                <span>IG {isIgDark ? "Light Mode" : "Dark Mode"}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DEVICE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedDeviceId(preset.id)}
                  className={cn(
                    "rounded-xl px-2.5 py-1.5 text-[11px] font-bold border transition-all cursor-pointer",
                    selectedDeviceId === preset.id
                      ? "border-[#4B9393] bg-[#4B9393] text-white"
                      : "border-[#4B9393]/20 bg-[#F3EFE6]/45 text-[#1A3C34] hover:border-[#4B9393]"
                  )}
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <p className="text-[11px] font-mono text-[#1A3C34]/65">
              Résolution simulée : {device.width} × {device.height} px
            </p>
          </div>

          {/* Phone Frame Container */}
          <div className="flex justify-center overflow-hidden py-2">
            <div
              style={{
                width: device.width,
                height: device.height,
                transform: `scale(${phoneScale})`,
                transformOrigin: "top center",
                marginBottom: `-${Math.round(device.height * (1 - phoneScale))}px`,
              }}
              className={cn(
                "relative rounded-[44px] border-[10px] border-[#1A2421] shadow-2xl overflow-hidden flex flex-col select-none transition-colors duration-200",
                isIgDark ? "bg-black text-white" : "bg-white text-neutral-900"
              )}
            >
              {/* Device Top Notch / Status Bar */}
              <div className="px-6 pt-3 pb-2 flex items-center justify-between text-[11px] font-bold shrink-0">
                <span>20:42</span>
                {device.notch === "island" && (
                  <div className="w-24 h-5 rounded-full bg-black border border-neutral-800" />
                )}
                {device.notch === "punch" && (
                  <div className="size-3.5 rounded-full bg-neutral-900 border border-neutral-700" />
                )}
                <div className="flex items-center gap-1 text-[10px]">
                  <span>5G</span>
                  <span>100%</span>
                </div>
              </div>

              {/* Instagram App Header */}
              <div
                className={cn(
                  "px-4 py-2 flex items-center justify-between border-b shrink-0",
                  isIgDark ? "border-neutral-800" : "border-neutral-100"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-sm tracking-tight">teflook</span>
                  <span className="inline-flex size-4 items-center justify-center rounded-full bg-[#0095F6] text-[9px] font-bold text-white">
                    ✓
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs font-bold">
                  <span>+</span>
                  <span>≡</span>
                </div>
              </div>

              {/* Scrollable IG Profile Body */}
              <div className="flex-1 overflow-y-auto no-scrollbar">
                {/* Profile Stats */}
                <div className="px-4 pt-3 pb-2 flex items-center gap-4">
                  <div className="size-16 rounded-full p-0.5 bg-gradient-to-tr from-[#FCC846] via-[#F67D56] to-[#4B9393] shrink-0">
                    <div className="size-full rounded-full bg-[#1A3C34] text-[#F3EFE6] grid place-items-center font-display font-extrabold text-lg">
                      T
                    </div>
                  </div>
                  <div className="flex-1 grid grid-cols-3 text-center">
                    <div>
                      <div className="text-sm font-bold">{feedAssets.length + 12}</div>
                      <div className="text-[10px] opacity-70">Posts</div>
                    </div>
                    <div>
                      <div className="text-sm font-bold">14,2 K</div>
                      <div className="text-[10px] opacity-70">Abonnés</div>
                    </div>
                    <div>
                      <div className="text-sm font-bold">48</div>
                      <div className="text-[10px] opacity-70">Suivis</div>
                    </div>
                  </div>
                </div>

                {/* Bio */}
                <div className="px-4 pb-3 space-y-0.5 text-[11px] leading-snug">
                  <div className="font-bold">Maison TefLook 🇲🇦</div>
                  <div className="opacity-80">
                    Éveil Montessori &amp; Jouets en Bois Durable
                  </div>
                  <div className="opacity-80">
                    Livraison Cash on Delivery partout au Maroc 🚚
                  </div>
                  <div className="text-[#4B9393] font-semibold">teflook.com</div>
                </div>

                {/* Story Highlights Row */}
                <div className="px-4 py-2 flex items-center gap-3 overflow-x-auto no-scrollbar">
                  {(highlights.length > 0
                    ? highlights
                    : [
                        { id: "fb-1", title: "Montessori", image_url: "" },
                        { id: "fb-2", title: "Avis", image_url: "" },
                        { id: "fb-3", title: "Livraison", image_url: "" },
                      ]
                  ).map((hl) => (
                    <div
                      key={hl.id}
                      className="flex flex-col items-center gap-1 shrink-0"
                    >
                      <div
                        className={cn(
                          "size-14 rounded-full p-0.5 border",
                          isIgDark ? "border-neutral-700" : "border-neutral-300"
                        )}
                      >
                        {hl.image_url ? (
                          <img
                            src={hl.image_url}
                            alt={hl.title || "Highlight"}
                            className="size-full rounded-full object-cover"
                          />
                        ) : (
                          <div className="size-full rounded-full bg-[#4B9393]/20 grid place-items-center text-[10px] font-bold text-[#4B9393]">
                            {(hl.title || "IG")[0]}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] max-w-[56px] truncate opacity-85">
                        {hl.title || "Story"}
                      </span>
                    </div>
                  ))}
                </div>

                {/* IG Tabs (Grid / Reels) */}
                <div
                  className={cn(
                    "grid grid-cols-2 border-t border-b mt-1",
                    isIgDark ? "border-neutral-800" : "border-neutral-200"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setIgTab("grid")}
                    className={cn(
                      "py-2 flex items-center justify-center border-b-2 cursor-pointer",
                      igTab === "grid"
                        ? isIgDark
                          ? "border-white text-white"
                          : "border-black text-black"
                        : "border-transparent opacity-45"
                    )}
                  >
                    <Grid3X3 size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIgTab("reels")}
                    className={cn(
                      "py-2 flex items-center justify-center border-b-2 cursor-pointer",
                      igTab === "reels"
                        ? isIgDark
                          ? "border-white text-white"
                          : "border-black text-black"
                        : "border-transparent opacity-45"
                    )}
                  >
                    <Film size={16} />
                  </button>
                </div>

                {/* 3-Column Feed Grid */}
                {displayedGrid.length === 0 ? (
                  <div className="py-12 px-6 text-center text-[11px] opacity-60">
                    Importez un Post 1:1 ou Reel 9:16 pour prévisualiser la grille 3 colonnes @teflook.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-0.5 pt-0.5">
                    {displayedGrid.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedAsset(item)}
                        className={cn(
                          "relative overflow-hidden bg-neutral-800 cursor-pointer group",
                          igTab === "reels" ? "aspect-[9/16]" : "aspect-square"
                        )}
                      >
                        <img
                          src={item.image_url}
                          alt={item.title || "Instagram asset"}
                          className="size-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        {item.asset_type === "reel" && (
                          <span className="absolute top-1.5 right-1.5 rounded-full bg-black/55 p-1 text-white">
                            <Play size={10} fill="currentColor" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Selected Post/Reel Overlay inside Phone */}
              {selectedAsset && (
                <div
                  className={cn(
                    "absolute inset-0 z-20 flex flex-col justify-between p-4",
                    isIgDark ? "bg-black/95 text-white" : "bg-white/98 text-neutral-900"
                  )}
                >
                  <div className="flex items-center justify-between pt-4 pb-2">
                    <div className="flex items-center gap-2">
                      <div className="size-7 rounded-full bg-[#1A3C34] text-white grid place-items-center text-xs font-bold">
                        T
                      </div>
                      <span className="text-xs font-bold">teflook</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedAsset(null)}
                      className="size-7 rounded-full bg-neutral-500/20 grid place-items-center cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="flex-1 flex items-center justify-center overflow-hidden rounded-2xl bg-black/5">
                    <img
                      src={selectedAsset.image_url}
                      alt={selectedAsset.title || "Preview"}
                      className={cn(
                        "max-h-full w-full object-cover rounded-2xl",
                        selectedAsset.asset_type === "reel"
                          ? "aspect-[9/16] max-w-[230px]"
                          : selectedAsset.asset_type === "highlight"
                            ? "size-48 rounded-full"
                            : "aspect-square"
                      )}
                    />
                  </div>

                  <div className="pt-3 pb-2 space-y-1.5">
                    <div className="flex items-center gap-3">
                      <Heart size={18} />
                      <MessageCircle size={18} />
                      <Send size={18} />
                    </div>
                    <p className="text-[11px] leading-snug">
                      <span className="font-bold mr-1.5">teflook</span>
                      {selectedAsset.caption ||
                        selectedAsset.title ||
                        "Aperçu visuel prêt pour publication."}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
