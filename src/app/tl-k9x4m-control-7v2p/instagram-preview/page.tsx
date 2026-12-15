"use client";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Film,
  Grid3X3,
  Heart,
  ImagePlus,
  Link as LinkIcon,
  LoaderCircle,
  Maximize2,
  MessageCircle,
  Moon,
  Pencil,
  Play,
  RefreshCw,
  Save,
  Send,
  Settings2,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserCircle2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { cn } from "@/lib/utils";

const STUDIO_TABS = [
  { id: "preview", label: "Aperçu Instagram", icon: Smartphone },
  { id: "settings", label: "Paramètres & Édition", icon: Settings2 },
] as const;

type StudioTab = (typeof STUDIO_TABS)[number]["id"];

const settingsCard = "space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6";
const settingsField =
  "w-full rounded-xl border border-input bg-card text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-60";
const settingsAction = "border-border bg-card text-foreground hover:bg-muted hover:text-foreground";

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
  sort_order?: number;
  show_in_main_grid?: boolean;
  created_by: string | null;
  expires_at: string;
  created_at: string;
}

interface InstagramProfileConfig {
  handle: string;
  display_name: string;
  bio: string;
  bio_link: string;
  avatar_url: string | null;
  posts_count: string;
  followers_count: string;
  following_count: string;
}

const DEFAULT_PROFILE: InstagramProfileConfig = {
  handle: "teflook",
  display_name: "Maison TefLook 🇲🇦",
  bio: "Éveil Montessori & Jouets en Bois Durable\nLivraison Cash on Delivery partout au Maroc 🚚",
  bio_link: "teflook.com",
  avatar_url: null,
  posts_count: "12",
  followers_count: "14,2 K",
  following_count: "48",
};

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
  sort_order INTEGER NOT NULL DEFAULT 0,
  show_in_main_grid BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.instagram_preview_assets ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.instagram_preview_assets ADD COLUMN IF NOT EXISTS show_in_main_grid BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.instagram_preview_assets ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.instagram_preview_profile (
  id TEXT PRIMARY KEY DEFAULT 'default',
  handle TEXT NOT NULL DEFAULT 'teflook',
  display_name TEXT NOT NULL DEFAULT 'Maison TefLook 🇲🇦',
  bio TEXT NOT NULL DEFAULT E'Éveil Montessori & Jouets en Bois Durable\\nLivraison Cash on Delivery partout au Maroc 🚚',
  bio_link TEXT NOT NULL DEFAULT 'teflook.com',
  avatar_url TEXT,
  avatar_storage_path TEXT,
  posts_count TEXT NOT NULL DEFAULT '12',
  followers_count TEXT NOT NULL DEFAULT '14,2 K',
  following_count TEXT NOT NULL DEFAULT '48',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.instagram_preview_profile
  ADD COLUMN IF NOT EXISTS posts_count TEXT NOT NULL DEFAULT '12',
  ADD COLUMN IF NOT EXISTS followers_count TEXT NOT NULL DEFAULT '14,2 K',
  ADD COLUMN IF NOT EXISTS following_count TEXT NOT NULL DEFAULT '48';
ALTER TABLE public.instagram_preview_profile ENABLE ROW LEVEL SECURITY;`;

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
  maxDim: number
): Promise<{ blob: Blob; originalSize: number; compressedSize: number }> {
  const originalSize = file.size;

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

function normalizeDisplayHref(rawLink: string): string {
  const trimmed = rawLink.trim();
  if (!trimmed) return "https://teflook.com";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function InstagramPreviewSurface({
  fullView,
  isDark,
  onClose,
  children,
}: {
  fullView: boolean;
  isDark: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (fullView && dialog && !dialog.open) dialog.showModal();
  }, [fullView]);

  if (!fullView) {
    return <div className="flex justify-center px-1 pt-1 pb-8 sm:pt-2">{children}</div>;
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="Aperçu Instagram en plein écran"
      onClose={onClose}
      className={cn(
        "fixed inset-0 z-50 m-0 h-dvh max-h-none w-full max-w-none justify-center overflow-hidden overscroll-none open:flex",
        "pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] md:bg-transparent md:p-0 md:backdrop:bg-black/75",
        isDark ? "bg-black" : "bg-white"
      )}
    >
      <Button
        type="button"
        variant="outline"
        onClick={() => dialogRef.current?.close()}
        className="absolute top-[calc(env(safe-area-inset-top)+0.25rem)] right-[calc(env(safe-area-inset-right)+0.5rem)] z-30 h-10 gap-1.5 rounded-full border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-900 shadow-sm hover:bg-neutral-100 hover:text-neutral-900 md:top-4 md:right-4"
      >
        <X size={16} aria-hidden="true" />
        Fermer
      </Button>
      {children}
    </dialog>
  );
}

export default function AdminInstagramPreviewPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.instagram_preview.edit;
  const canDelete = isSuperAdmin || permissions.instagram_preview.delete;

  const [studioTab, setStudioTab] = useState<StudioTab>("preview");
  const [fullView, setFullView] = useState(false);
  const fullViewButtonRef = useRef<HTMLButtonElement>(null);
  const [assets, setAssets] = useState<InstagramPreviewAsset[]>([]);
  const [profile, setProfile] = useState<InstagramProfileConfig>(DEFAULT_PROFILE);
  const [isLoading, setIsLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Simulator controls
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("iphone-16-pro");
  const [igTheme, setIgTheme] = useState<"light" | "dark">("light");
  const [igTab, setIgTab] = useState<"grid" | "reels">("grid");
  const [selectedAsset, setSelectedAsset] = useState<InstagramPreviewAsset | null>(null);

  // Profile editor state
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Upload form state
  const [assetType, setAssetType] = useState<AssetType>("post");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [showInMainGrid, setShowInMainGrid] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [lastCompressionStat, setLastCompressionStat] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Edit asset modal state
  const [editingAsset, setEditingAsset] = useState<InstagramPreviewAsset | null>(null);
  const [editType, setEditType] = useState<AssetType>("post");
  const [editTitle, setEditTitle] = useState("");
  const [editCaption, setEditCaption] = useState("");
  const [editShowInMainGrid, setEditShowInMainGrid] = useState(true);
  const [editSwapFile, setEditSwapFile] = useState<File | null>(null);
  const [editSwapPreviewUrl, setEditSwapPreviewUrl] = useState<string | null>(null);
  const [isSavingAsset, setIsSavingAsset] = useState(false);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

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
      if (json.profile && typeof json.profile === "object") {
        setProfile({
          handle: json.profile.handle || DEFAULT_PROFILE.handle,
          display_name: json.profile.display_name ?? DEFAULT_PROFILE.display_name,
          bio: json.profile.bio ?? DEFAULT_PROFILE.bio,
          bio_link: json.profile.bio_link ?? DEFAULT_PROFILE.bio_link,
          avatar_url: json.profile.avatar_url || null,
          posts_count: json.profile.posts_count ?? DEFAULT_PROFILE.posts_count,
          followers_count: json.profile.followers_count ?? DEFAULT_PROFILE.followers_count,
          following_count: json.profile.following_count ?? DEFAULT_PROFILE.following_count,
        });
      }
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

  async function saveProfileToServer(options?: {
    avatarFile?: File;
    removeAvatar?: boolean;
  }) {
    if (!canEdit) return;
    const fd = new FormData();
    fd.append("handle", profile.handle);
    fd.append("display_name", profile.display_name);
    fd.append("bio", profile.bio);
    fd.append("bio_link", profile.bio_link);
    fd.append("posts_count", profile.posts_count);
    fd.append("followers_count", profile.followers_count);
    fd.append("following_count", profile.following_count);
    if (options?.removeAvatar) {
      fd.append("remove_avatar", "true");
    } else if (options?.avatarFile) {
      const { blob } = await compressImageForInstagram(options.avatarFile, 400);
      const compressedAvatar = new File(
        [blob],
        options.avatarFile.name.replace(/\.[^.]+$/, "") + ".webp",
        { type: blob.type || "image/webp" }
      );
      fd.append("avatar", compressedAvatar);
    }

    const res = await adminFetch("/api/admin/instagram-preview", {
      method: "PUT",
      credentials: "same-origin",
      body: fd,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (json?.needsMigration) setNeedsMigration(true);
      showToast(json?.error || "Impossible d'enregistrer le profil.", "error");
      return false;
    }

    if (json.profile) {
      setProfile({
        handle: json.profile.handle || DEFAULT_PROFILE.handle,
        display_name: json.profile.display_name ?? DEFAULT_PROFILE.display_name,
        bio: json.profile.bio ?? DEFAULT_PROFILE.bio,
        bio_link: json.profile.bio_link ?? DEFAULT_PROFILE.bio_link,
        avatar_url: json.profile.avatar_url || null,
        posts_count: json.profile.posts_count ?? DEFAULT_PROFILE.posts_count,
        followers_count: json.profile.followers_count ?? DEFAULT_PROFILE.followers_count,
        following_count: json.profile.following_count ?? DEFAULT_PROFILE.following_count,
      });
    }
    return true;
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || isSavingProfile) return;
    setIsSavingProfile(true);
    try {
      const ok = await saveProfileToServer();
      if (ok) showToast("Profil @teflook enregistré !");
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function handleAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !canEdit || isUploadingAvatar) return;
    setIsUploadingAvatar(true);
    try {
      const ok = await saveProfileToServer({ avatarFile: file });
      if (ok) showToast("Photo de profil mise à jour et compressée !");
    } finally {
      setIsUploadingAvatar(false);
    }
  }

  async function handleRemoveAvatar() {
    if (!canDelete || !profile.avatar_url || isUploadingAvatar) return;
    if (!window.confirm("Supprimer la photo de profil actuelle ?")) return;
    setIsUploadingAvatar(true);
    try {
      const res = await adminFetch("/api/admin/instagram-preview?profile_avatar=true", {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (res.ok) {
        setProfile((prev) => ({ ...prev, avatar_url: null }));
        showToast("Photo de profil supprimée (avatar par défaut rétabli).");
      } else {
        showToast("Impossible de supprimer la photo de profil.", "error");
      }
    } finally {
      setIsUploadingAvatar(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !canEdit || isUploading) return;

    setIsUploading(true);
    setLastCompressionStat(null);
    try {
      const maxDim = assetType === "highlight" ? 480 : assetType === "post" ? 1080 : 1280;
      const { blob, originalSize, compressedSize } =
        await compressImageForInstagram(file, maxDim);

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
      fd.append("show_in_main_grid", String(assetType === "reel" ? showInMainGrid : true));
      fd.append("original_size", String(originalSize));
      fd.append("compressed_size", String(compressedSize));

      const res = await adminFetch("/api/admin/instagram-preview", {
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

  function openEditAssetModal(asset: InstagramPreviewAsset) {
    if (!canEdit) return;
    setEditingAsset(asset);
    setEditType(asset.asset_type);
    setEditTitle(asset.title);
    setEditCaption(asset.caption);
    setEditShowInMainGrid(asset.show_in_main_grid !== false);
    setEditSwapFile(null);
    setEditSwapPreviewUrl(null);
  }

  async function handleToggleShowInGrid(asset: InstagramPreviewAsset) {
    if (!canEdit || asset.asset_type !== "reel") return;
    const nextVal = asset.show_in_main_grid === false;

    setAssets((prev) =>
      prev.map((a) => (a.id === asset.id ? { ...a, show_in_main_grid: nextVal } : a))
    );

    const res = await adminFetch("/api/admin/instagram-preview", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id: asset.id, show_in_main_grid: nextVal }),
    });

    if (!res.ok) {
      setAssets((prev) =>
        prev.map((a) =>
          a.id === asset.id ? { ...a, show_in_main_grid: !nextVal } : a
        )
      );
      showToast("Impossible de modifier l'affichage dans la grille.", "error");
    } else {
      showToast(
        nextVal
          ? "Reel affiché dans la grille principale."
          : "Reel masqué de la grille principale (visible dans l'onglet Reels)."
      );
    }
  }

  async function handleSaveAssetEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAsset || !canEdit || isSavingAsset) return;
    setIsSavingAsset(true);
    try {
      const fd = new FormData();
      fd.append("id", editingAsset.id);
      fd.append("asset_type", editType);
      fd.append("title", editTitle.trim());
      fd.append("caption", editCaption.trim());
      fd.append(
        "show_in_main_grid",
        String(editType === "reel" ? editShowInMainGrid : true)
      );

      if (editSwapFile) {
        const maxDim = editType === "highlight" ? 480 : editType === "post" ? 1080 : 1280;
        const { blob, originalSize, compressedSize } =
          await compressImageForInstagram(editSwapFile, maxDim);
        const compressedFile = new File(
          [blob],
          editSwapFile.name.replace(/\.[^.]+$/, "") + ".webp",
          { type: blob.type || "image/webp" }
        );
        fd.append("file", compressedFile);
        fd.append("original_size", String(originalSize));
        fd.append("compressed_size", String(compressedSize));
      }

      const res = await adminFetch("/api/admin/instagram-preview", {
        method: "PATCH",
        credentials: "same-origin",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(json?.error || "Impossible de modifier ce visuel.", "error");
        return;
      }

      if (json.asset) {
        setAssets((prev) =>
          prev.map((a) => (a.id === json.asset.id ? json.asset : a))
        );
        if (selectedAsset?.id === json.asset.id) {
          setSelectedAsset(json.asset);
        }
      }
      if (editSwapPreviewUrl) URL.revokeObjectURL(editSwapPreviewUrl);
      setEditingAsset(null);
      showToast("Visuel mis à jour !");
    } finally {
      setIsSavingAsset(false);
    }
  }

  async function handleMoveAsset(index: number, direction: -1 | 1) {
    if (!canEdit) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= assets.length) return;

    const reordered = [...assets];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    setAssets(reordered);

    await adminFetch("/api/admin/instagram-preview", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ reorder: reordered.map((a) => a.id) }),
    }).catch(() => {});
  }

  async function handleDelete(asset: InstagramPreviewAsset) {
    if (!canDelete) return;
    if (!window.confirm("Supprimer définitivement ce visuel de prévisualisation ?")) {
      return;
    }

    const res = await adminFetch(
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
    (a) =>
      a.asset_type === "post" ||
      (a.asset_type === "reel" && a.show_in_main_grid !== false)
  );
  const reelAssets = assets.filter((a) => a.asset_type === "reel");
  const displayedGrid = igTab === "reels" ? reelAssets : feedAssets;

  const isIgDark = igTheme === "dark";
  const phoneAspectRatio = device.width / device.height;

  function viewAssetInPreview(asset: InstagramPreviewAsset) {
    setSelectedAsset(asset);
    setStudioTab("preview");
    document.getElementById("instagram-studio-tab-preview")?.focus();
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-4 sm:space-y-6">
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

      <div className="mx-auto flex w-full max-w-xl items-center gap-2">
        <div
          role="tablist"
          aria-label="Studio Instagram"
          className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-xl border border-border bg-muted p-1"
        >
          {STUDIO_TABS.map(({ id, label, icon: Icon }, index) => (
            <button
              key={id}
              id={`instagram-studio-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={studioTab === id}
              aria-controls={`instagram-studio-panel-${id}`}
              tabIndex={studioTab === id ? 0 : -1}
              onClick={() => setStudioTab(id)}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
                const next = STUDIO_TABS[nextIndex].id;
                setStudioTab(next);
                document.getElementById(`instagram-studio-tab-${next}`)?.focus();
              }}
              className={cn(
                "flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-1.5 py-2.5 text-center text-xs font-semibold leading-tight transition-colors sm:gap-2 sm:px-3 sm:text-sm",
                studioTab === id
                  ? "border-border bg-card text-foreground shadow-xs"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon size={16} className="shrink-0" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <Button
          ref={fullViewButtonRef}
          type="button"
          variant="outline"
          aria-haspopup="dialog"
          onClick={() => setFullView(true)}
          className={cn(settingsAction, "shrink-0 gap-1.5 whitespace-nowrap px-2 text-xs sm:px-3 sm:text-sm")}
        >
          <Maximize2 size={16} aria-hidden="true" />
          Plein écran
        </Button>
      </div>

      <section
        id="instagram-studio-panel-preview"
        role="tabpanel"
        aria-labelledby="instagram-studio-tab-preview"
        hidden={studioTab !== "preview" && !fullView}
      >
        <InstagramPreviewSurface
          fullView={fullView}
          isDark={isIgDark}
          onClose={() => {
            setFullView(false);
            fullViewButtonRef.current?.focus();
          }}
        >
          <div
            style={fullView ? undefined : {
              width: `min(100%, ${device.width}px, max(290px, calc((100dvh - 10rem) * ${phoneAspectRatio})))`,
              aspectRatio: phoneAspectRatio,
            }}
            className={cn(
              "relative flex flex-col overflow-hidden select-none transition-colors duration-200",
              fullView
                ? "h-full w-full md:w-[402px] md:rounded-[44px] md:border-[10px] md:border-[#1A2421] md:shadow-2xl"
                : "rounded-[36px] border-[8px] border-[#1A2421] shadow-2xl sm:rounded-[44px] sm:border-[10px]",
              isIgDark ? "bg-black text-white" : "bg-white text-neutral-900"
            )}
          >
            {/* Device Top Notch / Status Bar */}
            <div className={cn("px-6 pt-3 pb-2 flex items-center justify-between text-[11px] font-bold shrink-0", fullView && "max-md:hidden")}>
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
                fullView && "max-md:min-h-12 max-md:pr-28",
                isIgDark ? "border-neutral-800" : "border-neutral-100"
              )}
            >
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm tracking-tight">
                  {profile.handle || "teflook"}
                </span>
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
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain no-scrollbar">
              {/* Profile Stats & Avatar */}
              <div className="px-3 pt-3 pb-2 flex items-center gap-2 sm:px-4 sm:gap-4">
                <div className="size-16 rounded-full p-0.5 bg-gradient-to-tr from-[#FCC846] via-[#F67D56] to-[#4B9393] shrink-0">
                  {profile.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={profile.display_name || "teflook"}
                      className="size-full rounded-full object-cover"
                    />
                  ) : (
                    <div className="size-full rounded-full bg-[#1A3C34] text-[#F3EFE6] grid place-items-center font-display font-extrabold text-lg">
                      {(profile.display_name?.[0] || "T").toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="flex-1 grid grid-cols-3 text-center">
                  <div>
                    <div className="text-sm font-bold">
                      {profile.posts_count || "0"}
                    </div>
                    <div className="text-[10px] opacity-70">Posts</div>
                  </div>
                  <div>
                    <div className="text-sm font-bold">
                      {profile.followers_count || "0"}
                    </div>
                    <div className="text-[10px] opacity-70">Abonnés</div>
                  </div>
                  <div>
                    <div className="text-sm font-bold">
                      {profile.following_count || "0"}
                    </div>
                    <div className="text-[10px] opacity-70">Suivis</div>
                  </div>
                </div>
              </div>

              {/* Live Editable Bio */}
              <div className="px-4 pb-3 space-y-0.5 text-[11px] leading-snug">
                <div className="font-bold">
                  {profile.display_name || DEFAULT_PROFILE.display_name}
                </div>
                {profile.bio && (
                  <div className="opacity-85 whitespace-pre-line break-words">
                    {profile.bio}
                  </div>
                )}
                {profile.bio_link && (
                  <a
                    href={normalizeDisplayHref(profile.bio_link)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 max-w-full break-all text-[#4B9393] font-semibold hover:underline"
                  >
                    <ExternalLink size={10} />
                    <span>{profile.bio_link}</span>
                  </a>
                )}
              </div>

              {/* Story Highlights Row */}
              <div className="px-4 py-2 flex flex-wrap items-center gap-3">
                {(highlights.length > 0
                  ? highlights
                  : [
                      { id: "fb-1", title: "Montessori", image_url: "" },
                      { id: "fb-2", title: "Avis", image_url: "" },
                      { id: "fb-3", title: "Livraison", image_url: "" },
                    ]
                ).map((hl) => {
                  const realAsset = highlights.find((h) => h.id === hl.id) || null;
                  return (
                    <button
                      key={hl.id}
                      type="button"
                      onClick={() => {
                        if (realAsset) setSelectedAsset(realAsset);
                      }}
                      className="flex flex-col items-center gap-1 shrink-0 cursor-pointer"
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
                    </button>
                  );
                })}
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
                  aria-label="Grille Instagram"
                  aria-pressed={igTab === "grid"}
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
                  aria-label="Reels Instagram"
                  aria-pressed={igTab === "reels"}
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
                  {isLoading ? "Chargement…" : igTab === "reels" ? "Aucun Reel" : "Aucune publication"}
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

            {/* Selected Post/Reel/Highlight Overlay inside Phone */}
            {selectedAsset && (
              <div
                className={cn(
                  "absolute inset-0 z-20 flex flex-col justify-between p-4",
                  isIgDark ? "bg-black/95 text-white" : "bg-white/98 text-neutral-900"
                )}
              >
                <div className={cn("flex items-center justify-between pt-4 pb-2", fullView && "max-md:pr-24 max-md:pt-0")}>
                  <div className="flex items-center gap-2">
                    {profile.avatar_url ? (
                      <img
                        src={profile.avatar_url}
                        alt="Avatar"
                        className="size-7 rounded-full object-cover"
                      />
                    ) : (
                      <div className="size-7 rounded-full bg-[#1A3C34] text-white grid place-items-center text-xs font-bold">
                        {(profile.display_name?.[0] || "T").toUpperCase()}
                      </div>
                    )}
                    <span className="text-xs font-bold">
                      {profile.handle || "teflook"}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Fermer le visuel"
                    onClick={() => setSelectedAsset(null)}
                    className="size-7 rounded-full bg-neutral-500/20 grid place-items-center cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="min-h-0 flex-1 flex items-center justify-center overflow-hidden rounded-2xl bg-black/5">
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

                <div className="max-h-[35%] overflow-y-auto pt-3 pb-2 space-y-1.5 break-words">
                  <div className="flex items-center gap-3">
                    <Heart size={18} />
                    <MessageCircle size={18} />
                    <Send size={18} />
                  </div>
                  <p className="text-[11px] leading-snug">
                    <span className="font-bold mr-1.5">
                      {profile.handle || "teflook"}
                    </span>
                    {selectedAsset.caption ||
                      selectedAsset.title ||
                      "Aperçu visuel prêt pour publication."}
                  </p>
                </div>
              </div>
            )}
          </div>
        </InstagramPreviewSurface>
      </section>

      <section
        id="instagram-studio-panel-settings"
        role="tabpanel"
        aria-labelledby="instagram-studio-tab-settings"
        hidden={studioTab !== "settings"}
        className="mx-auto max-w-5xl space-y-4 sm:space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-xl font-bold text-foreground">Studio Instagram</h1>
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={() => void loadAssets()}
            className={cn(settingsAction, "gap-2")}
          >
            <RefreshCw size={14} className={cn(isLoading && "animate-spin")} />
            Actualiser
          </Button>
        </div>

        {!canEdit && <AdminReadOnlyBanner />}

        {needsMigration && (
          <div className="rounded-xl border border-border bg-card p-4 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Database size={17} className="text-primary" />
                <span>
                  Tables Supabase <code className="text-[#F67D56]">instagram_preview_assets</code> &amp; <code className="text-[#F67D56]">instagram_preview_profile</code> requises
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
                className="rounded-xl bg-primary text-primary-foreground shadow-none text-xs font-bold cursor-pointer"
              >
                <Copy size={13} className="me-1.5" />
                {copiedSql ? "SQL copié !" : "Copier le SQL"}
              </Button>
            </div>
            <pre className="rounded-2xl bg-muted text-foreground p-3.5 text-[11px] whitespace-pre-wrap break-words">
              {IG_SQL_MIGRATION}
            </pre>
          </div>
        )}

        <div className="grid items-start gap-4 sm:gap-6 xl:grid-cols-2">
          {/* Editable Instagram Profile Header Card */}
          <form
            onSubmit={handleSaveProfile}
            className={settingsCard}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCircle2 size={18} className="text-primary" />
                <h2 className="font-display text-base font-extrabold text-foreground">
                  Profil Instagram
                </h2>
              </div>
              {canEdit && (
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSavingProfile}
                  className="rounded-xl bg-primary hover:bg-[var(--primary-hover)] text-primary-foreground shadow-none text-xs font-bold cursor-pointer"
                >
                  {isSavingProfile ? (
                    <LoaderCircle size={13} className="animate-spin me-1.5" />
                  ) : (
                    <Save size={13} className="me-1.5" />
                  )}
                  Enregistrer le profil
                </Button>
              )}
            </div>

            {/* Avatar Upload / Delete */}
            <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-muted/40 p-3.5">
              <div className="size-16 rounded-full p-0.5 bg-gradient-to-tr from-[#FCC846] via-[#F67D56] to-[#4B9393] shrink-0">
                {profile.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt="Avatar TefLook"
                    className="size-full rounded-full object-cover"
                  />
                ) : (
                  <div className="size-full rounded-full bg-[#1A3C34] text-[#F3EFE6] grid place-items-center font-display font-extrabold text-lg">
                    {(profile.display_name?.[0] || "T").toUpperCase()}
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-[180px] space-y-1.5">
                <p className="text-xs font-bold text-foreground">
                  Photo de profil
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Compressée automatiquement (400×400 WebP).
                </p>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => void handleAvatarSelect(e)}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {canEdit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isUploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      className="h-8 rounded-xl border-border bg-card text-foreground hover:bg-muted hover:text-foreground text-xs font-bold cursor-pointer"
                    >
                      {isUploadingAvatar ? (
                        <LoaderCircle size={13} className="animate-spin me-1.5" />
                      ) : (
                        <Upload size={13} className="me-1.5" />
                      )}
                      Changer l&apos;avatar
                    </Button>
                  )}
                  {canDelete && profile.avatar_url && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isUploadingAvatar}
                      onClick={() => void handleRemoveAvatar()}
                      className="h-8 rounded-xl border-border text-destructive hover:bg-destructive/10 hover:text-destructive text-xs font-bold cursor-pointer"
                    >
                      <Trash2 size={13} className="me-1" />
                      Supprimer l&apos;avatar
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label htmlFor="instagram-profile-name" className="block text-xs font-bold text-foreground mb-1">
                  Nom affiché (Display Name)
                </label>
                <input
                  id="instagram-profile-name"
                  type="text"
                  disabled={!canEdit}
                  value={profile.display_name}
                  onChange={(e) =>
                    setProfile((prev) => ({ ...prev, display_name: e.target.value }))
                  }
                  placeholder="Maison TefLook"
                  className={cn(settingsField, "h-11 px-3")}
                />
              </div>
              <div>
                <label htmlFor="instagram-profile-link" className="block text-xs font-bold text-foreground mb-1">
                  Lien Bio (Bio Link)
                </label>
                <div className="relative">
                  <LinkIcon
                    size={13}
                    className="absolute start-3 top-1/2 -translate-y-1/2 text-primary pointer-events-none"
                  />
                  <input
                    id="instagram-profile-link"
                    type="text"
                    disabled={!canEdit}
                    value={profile.bio_link}
                    onChange={(e) =>
                      setProfile((prev) => ({ ...prev, bio_link: e.target.value }))
                    }
                    placeholder="teflook.com"
                    className={cn(settingsField, "h-11 ps-8 pe-3")}
                  />
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="instagram-profile-bio" className="block text-xs font-bold text-foreground mb-1">
                Bio Instagram
              </label>
              <textarea
                id="instagram-profile-bio"
                rows={3}
                disabled={!canEdit}
                value={profile.bio}
                onChange={(e) =>
                  setProfile((prev) => ({ ...prev, bio: e.target.value }))
                }
                placeholder={"Éveil Montessori & Jouets en Bois Durable\nLivraison Cash on Delivery partout au Maroc"}
                className={cn(settingsField, "resize-y p-3")}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label htmlFor="instagram-profile-posts" className="block text-xs font-bold text-foreground mb-1">
                  Posts
                </label>
                <input
                  id="instagram-profile-posts"
                  type="text"
                  disabled={!canEdit}
                  value={profile.posts_count}
                  onChange={(e) =>
                    setProfile((prev) => ({ ...prev, posts_count: e.target.value }))
                  }
                  placeholder="26"
                  className={cn(settingsField, "h-11 px-3")}
                />
              </div>
              <div>
                <label htmlFor="instagram-profile-followers" className="block text-xs font-bold text-foreground mb-1">
                  Abonnés
                </label>
                <input
                  id="instagram-profile-followers"
                  type="text"
                  disabled={!canEdit}
                  value={profile.followers_count}
                  onChange={(e) =>
                    setProfile((prev) => ({
                      ...prev,
                      followers_count: e.target.value,
                    }))
                  }
                  placeholder="14,2 K"
                  className={cn(settingsField, "h-11 px-3")}
                />
              </div>
              <div>
                <label htmlFor="instagram-profile-following" className="block text-xs font-bold text-foreground mb-1">
                  Suivis
                </label>
                <input
                  id="instagram-profile-following"
                  type="text"
                  disabled={!canEdit}
                  value={profile.following_count}
                  onChange={(e) =>
                    setProfile((prev) => ({
                      ...prev,
                      following_count: e.target.value,
                    }))
                  }
                  placeholder="48"
                  className={cn(settingsField, "h-11 px-3")}
                />
              </div>
            </div>
          </form>

          <div className="min-w-0 space-y-4 sm:space-y-6">
            {/* Device & Mode Controls */}
            <div className={settingsCard}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-extrabold text-foreground">
                  <Smartphone size={16} className="text-primary" />
                  <h2 className="font-display text-base font-bold">Simulateur mobile</h2>
                </div>

                <button
                  type="button"
                  aria-label="Mode sombre Instagram"
                  aria-pressed={isIgDark}
                  onClick={() =>
                    setIgTheme((prev) => (prev === "light" ? "dark" : "light"))
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-[11px] font-bold text-foreground hover:border-primary cursor-pointer"
                >
                  {isIgDark ? <Sun size={13} /> : <Moon size={13} />}
                  <span>Mode sombre {isIgDark ? "activé" : "désactivé"}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {DEVICE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selectedDeviceId === preset.id}
                    onClick={() => setSelectedDeviceId(preset.id)}
                    className={cn(
                      "rounded-xl px-2.5 py-1.5 text-[11px] font-bold border transition-all cursor-pointer",
                      selectedDeviceId === preset.id
                        ? "border-primary bg-primary text-primary-foreground shadow-none"
                        : "border-border bg-muted/40 text-foreground hover:border-primary"
                    )}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
              <p className="text-[11px] font-mono text-muted-foreground">
                Résolution simulée : {device.width} × {device.height} px
              </p>
            </div>

            {/* TefLook Palette Reference */}
            <div className={settingsCard}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-foreground">
                    Palette TefLook
                  </h3>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {TEFLOOK_PALETTE.map((c) => (
                    <div
                      key={c.hex}
                      className="flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[10px] font-bold text-foreground"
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
          </div>
        </div>

        {/* Upload Card */}
        <div className={settingsCard}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ImagePlus size={18} className="text-primary" />
              <h2 className="font-display text-base font-extrabold text-foreground">
                Importer un visuel
              </h2>
            </div>
          </div>

          {/* Required Type Selector */}
          <div>
            <label className="block text-xs font-bold text-foreground mb-2">
              Type de contenu Instagram *
            </label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {ASSET_TYPE_OPTIONS.map((opt) => {
                const active = assetType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!canEdit}
                    aria-pressed={active}
                    onClick={() => setAssetType(opt.value)}
                    className={cn(
                      "rounded-2xl border p-3 text-left transition-all",
                      canEdit ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                      active
                        ? "border-primary bg-primary/10 ring-2 ring-primary/20"
                        : "border-border bg-muted/40 hover:border-primary/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold text-foreground">
                        {opt.label}
                      </span>
                      <span className="rounded-md bg-card px-1.5 py-0.5 text-[10px] font-bold text-primary">
                        {opt.ratio}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1 leading-snug">
                      {opt.hint}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="instagram-upload-title" className="block text-xs font-bold text-foreground mb-1">
                Titre / Label Highlight (optionnel)
              </label>
              <input
                id="instagram-upload-title"
                type="text"
                disabled={!canEdit}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  assetType === "highlight" ? "Ex: Montessori" : "Ex: Coffret Éveil Bois"
                }
                className={cn(settingsField, "h-11 px-3")}
              />
            </div>
            <div>
              <label htmlFor="instagram-upload-caption" className="block text-xs font-bold text-foreground mb-1">
                Légende / Note (optionnel)
              </label>
              <input
                id="instagram-upload-caption"
                type="text"
                disabled={!canEdit}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Ex: Lancement collection hiver..."
                className={cn(settingsField, "h-11 px-3")}
              />
            </div>
          </div>

          {assetType === "reel" && (
            <label
              className={cn(
                "flex items-center justify-between gap-3 rounded-2xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs",
                canEdit ? "cursor-pointer" : "cursor-not-allowed opacity-60"
              )}
            >
              <div>
                <span className="font-bold text-foreground block">
                  Afficher aussi dans la grille principale
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Le Reel reste toujours visible dans l&apos;onglet Reels (9:16).
                </span>
              </div>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={showInMainGrid}
                onChange={(e) => setShowInMainGrid(e.target.checked)}
                className="accent-primary size-4 cursor-pointer disabled:cursor-not-allowed"
              />
            </label>
          )}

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
              className="h-11 rounded-2xl bg-primary hover:bg-[var(--primary-hover)] text-primary-foreground shadow-none font-display font-bold text-xs sm:text-sm px-5 cursor-pointer disabled:opacity-50"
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

        {/* Uploaded Assets Library */}
        <div className={settingsCard}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-extrabold text-foreground">
              File de visuels ({assets.length})
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock size={13} aria-hidden="true" />
              Stockage temporaire de 30 jours
            </span>
          </div>

          {isLoading && assets.length === 0 ? (
            <div className="py-10 flex flex-col items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle size={22} className="animate-spin text-primary" />
              <span>Chargement des visuels...</span>
            </div>
          ) : assets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
              Aucun visuel importé pour le moment. Téléversez un Highlight, Post 1:1 ou Reel 9:16 ci-dessus pour le tester dans le téléphone.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {assets.map((asset, index) => {
                const daysLeft = getDaysRemaining(asset.expires_at);
                const isSelected = selectedAsset?.id === asset.id;
                return (
                  <div
                    key={asset.id}
                    className={cn(
                      "flex min-w-0 flex-wrap items-center gap-3 rounded-xl border p-3",
                      isSelected
                        ? "border-primary bg-primary/10"
                        : "border-border bg-muted/40 hover:border-primary/50"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => viewAssetInPreview(asset)}
                      className="shrink-0 cursor-pointer rounded-xl"
                      aria-label={`Prévisualiser ${asset.title || "le visuel"}`}
                    >
                      <img
                        src={asset.image_url}
                        alt={asset.title || asset.asset_type}
                        className={cn(
                          "size-14 object-cover shrink-0 border border-black/10",
                          asset.asset_type === "highlight" ? "rounded-full" : "rounded-xl"
                        )}
                      />
                    </button>
                    <div className="min-w-[7rem] flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary uppercase">
                          {asset.asset_type === "highlight"
                            ? "Highlight"
                            : asset.asset_type === "reel"
                              ? "Reel 9:16"
                              : "Post 1:1"}
                        </span>
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          Expire dans {daysLeft}j
                        </span>
                      </div>
                      <p className="text-xs font-bold text-foreground truncate mt-1">
                        {asset.title || "Sans titre"}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {formatBytes(asset.compressed_size || asset.original_size)}
                      </p>
                      {asset.asset_type === "reel" && (
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => void handleToggleShowInGrid(asset)}
                          className={cn(
                            "mt-1.5 inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors",
                            canEdit
                              ? "cursor-pointer"
                              : "cursor-not-allowed opacity-60",
                            asset.show_in_main_grid !== false
                              ? "border-border bg-primary/10 text-primary"
                              : "border-border bg-muted text-muted-foreground"
                          )}
                          aria-pressed={asset.show_in_main_grid !== false}
                          title="Afficher ou masquer ce Reel dans la grille principale"
                        >
                          <Grid3X3 size={10} />
                          <span>
                            {asset.show_in_main_grid !== false
                              ? "Grille principale : Oui"
                              : "Grille principale : Non"}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="ms-auto flex shrink-0 items-center gap-1">
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => void handleMoveAsset(index, -1)}
                            className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-primary/15 hover:text-primary disabled:opacity-30 cursor-pointer"
                            title="Monter dans la grille"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={index === assets.length - 1}
                            onClick={() => void handleMoveAsset(index, 1)}
                            className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-primary/15 hover:text-primary disabled:opacity-30 cursor-pointer"
                            title="Descendre dans la grille"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditAssetModal(asset)}
                            className="grid size-7 place-items-center rounded-lg text-primary hover:bg-primary/15 transition-colors cursor-pointer"
                            title="Modifier ce visuel"
                          >
                            <Pencil size={13} />
                          </button>
                        </>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(asset)}
                          className="grid size-7 place-items-center rounded-lg text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                          title="Supprimer ce visuel"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Edit Asset Modal */}
      {editingAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className={cn(settingsCard, "max-h-[90dvh] w-full max-w-lg overflow-y-auto shadow-2xl")}>
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-base font-extrabold text-foreground">
                Modifier le visuel
              </h2>
              <button
                type="button"
                onClick={() => {
                  if (editSwapPreviewUrl) URL.revokeObjectURL(editSwapPreviewUrl);
                  setEditingAsset(null);
                }}
                aria-label="Fermer l’éditeur"
                className="size-8 rounded-full bg-muted text-foreground grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveAssetEdit} className="space-y-4">
              <div className="flex items-center gap-4">
                <img
                  src={editSwapPreviewUrl || editingAsset.image_url}
                  alt={editTitle || "Aperçu"}
                  className={cn(
                    "size-20 object-cover border border-border shrink-0",
                    editType === "highlight" ? "rounded-full" : "rounded-2xl"
                  )}
                />
                <div className="space-y-1.5">
                  <input
                    ref={editFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      if (editSwapPreviewUrl) URL.revokeObjectURL(editSwapPreviewUrl);
                      setEditSwapFile(f);
                      setEditSwapPreviewUrl(URL.createObjectURL(f));
                    }}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => editFileInputRef.current?.click()}
                    className={settingsAction}
                  >
                    <Upload size={13} className="me-1.5" />
                    Remplacer l&apos;image
                  </Button>
                  <p className="text-[11px] text-muted-foreground">
                    Image de remplacement facultative.
                  </p>
                </div>
              </div>

              <div>
                <label htmlFor="instagram-edit-type" className="block text-xs font-bold text-foreground mb-1">
                  Type de visuel
                </label>
                <select
                  id="instagram-edit-type"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as AssetType)}
                  className={cn(settingsField, "h-11 px-3")}
                >
                  {ASSET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="instagram-edit-title" className="block text-xs font-bold text-foreground mb-1">
                  Titre / Label Highlight
                </label>
                <input
                  id="instagram-edit-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Titre ou label du Highlight"
                  className={cn(settingsField, "h-11 px-3")}
                />
              </div>

              <div>
                <label htmlFor="instagram-edit-caption" className="block text-xs font-bold text-foreground mb-1">
                  Légende / Note
                </label>
                <textarea
                  id="instagram-edit-caption"
                  rows={2}
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  placeholder="Légende du post ou Reel..."
                  className={cn(settingsField, "resize-y p-3")}
                />
              </div>

              {editType === "reel" && (
                <label
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-2xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs",
                    canEdit ? "cursor-pointer" : "cursor-not-allowed opacity-60"
                  )}
                >
                  <div>
                    <span className="font-bold text-foreground block">
                      Afficher aussi dans la grille principale
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Toujours visible dans l&apos;onglet Reels (9:16).
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={editShowInMainGrid}
                    onChange={(e) => setEditShowInMainGrid(e.target.checked)}
                    className="accent-primary size-4 cursor-pointer disabled:cursor-not-allowed"
                  />
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (editSwapPreviewUrl) URL.revokeObjectURL(editSwapPreviewUrl);
                    setEditingAsset(null);
                  }}
                  className={settingsAction}
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={isSavingAsset}
                  className="rounded-xl bg-primary hover:bg-[var(--primary-hover)] text-primary-foreground shadow-none text-xs font-bold px-5 cursor-pointer"
                >
                  {isSavingAsset ? (
                    <LoaderCircle className="animate-spin size-4" />
                  ) : (
                    "Enregistrer"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
