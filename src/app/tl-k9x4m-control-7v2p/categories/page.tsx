"use client";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  Edit2,
  Link as LinkIcon,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getAdminCategories, type AdminCategory } from "@/lib/cod-service";
import {
  CATEGORY_COVER_URL_ERROR,
  CATEGORIES_STORAGE_KEY,
  fetchStorefrontCategories,
  parseCategoryCoverUrl,
} from "@/lib/categories-service";
import {
  PILLAR_COLOR_PRESETS,
  PILLAR_ICON_OPTIONS,
  PillarIconGraphic,
  resolvePillarColorTheme,
} from "@/lib/pillar-icons";
import { compressImage } from "@/utils/compressImage";
import { COLLECTION_COVER_ACCEPT, compressCollectionCover } from "@/lib/compress-image";
import { cn } from "@/lib/utils";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { useResetConfirm } from "@/components/admin/ResetConfirmBanner";
import {
  ArabicFieldInput,
  useArabicKeyboard,
} from "@/components/admin/ArabicVirtualKeyboard";

function slugifyText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export default function AdminCategoriesPage() {
  const router = useRouter();
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const { requestReset } = useResetConfirm();
  const arabicKbd = useArabicKeyboard();
  const canEditCategories = isSuperAdmin || permissions.categories.edit;
  const canDeleteCategories = isSuperAdmin || permissions.categories.delete;

  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingDefaults, setIsSyncingDefaults] = useState(false);
  const [isUploadingIcon, setIsUploadingIcon] = useState(false);
  const [isPreparingCover, setIsPreparingCover] = useState(false);
  const [coverFile, setCoverFile] = useState<Blob | null>(null);
  const [coverPreview, setCoverPreview] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<AdminCategory | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [iconMode, setIconMode] = useState<"preset" | "custom">("preset");
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(
    null
  );

  const iconFileInputRef = useRef<HTMLInputElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    name: "",
    nameAr: "",
    subtitle: "",
    slug: "",
    description: "",
    iconName: "Target",
    iconUrl: "",
    badgeColor: "#4B9393",
    imageUrl: "",
    itemCount: 4,
    sortOrder: 1,
  });

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => {
        setToast(null);
      }, 4000);
    },
    []
  );

  const persistAndBroadcast = useCallback((next: AdminCategory[]) => {
    setCategories(next);
    try {
      localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event("teflook:categories-updated"));
    } catch {}
  }, []);

  const loadCategories = useCallback(async () => {
    setIsLoading(true);
    try {
      const latest = await fetchStorefrontCategories({ fresh: true });
      persistAndBroadcast(latest);
    } finally {
      setIsLoading(false);
    }
  }, [persistAndBroadcast]);

  useEffect(() => {
    setCategories(getAdminCategories());
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    if (!coverFile) return;
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  function clearPendingCover() {
    setCoverFile(null);
    setCoverPreview("");
  }

  function closeModal() {
    if (isSaving || isPreparingCover || isUploadingIcon) return;
    clearPendingCover();
    setModalOpen(false);
  }

  function openCreateModal() {
    clearPendingCover();
    setEditingCategory(null);
    setModalError(null);
    setIconMode("preset");
    setFormData({
      name: "",
      nameAr: "",
      subtitle: "",
      slug: "",
      description: "",
      iconName: "Target",
      iconUrl: "",
      badgeColor: "#4B9393",
      imageUrl: "",
      itemCount: 0,
      sortOrder: categories.length + 1,
    });
    setModalOpen(true);
  }

  function openEditModal(cat: AdminCategory) {
    clearPendingCover();
    setEditingCategory(cat);
    setModalError(null);
    const hasCustomIcon = Boolean(cat.iconUrl && cat.iconUrl.trim().length > 0);
    setIconMode(hasCustomIcon ? "custom" : "preset");
    setFormData({
      name: cat.name || "",
      nameAr: cat.nameAr || "",
      subtitle: cat.subtitle || "",
      slug: cat.slug || "",
      description: cat.description || "",
      iconName: cat.iconName || "Target",
      iconUrl: cat.iconUrl || "",
      badgeColor: cat.badgeColor || "#4B9393",
      imageUrl: cat.imageUrl || "",
      itemCount: cat.itemCount || 0,
      sortOrder: cat.sortOrder || 1,
    });
    setModalOpen(true);
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsPreparingCover(true);
    setModalError(null);
    try {
      setCoverFile(await compressCollectionCover(file));
      setFormData((previous) => ({ ...previous, imageUrl: "" }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de préparer l’image de couverture.";
      setModalError(message);
      showToast(message, "error");
    } finally {
      setIsPreparingCover(false);
    }
  }

  async function handleCustomIconUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setModalError("Veuillez sélectionner un fichier image ou SVG valide.");
      return;
    }

    setIsUploadingIcon(true);
    setModalError(null);
    try {
      const compressed = await compressImage(file, {
        maxDimension: 512,
        quality: 0.82,
        targetMaxBytes: 180 * 1024,
      });

      const uploadData = new FormData();
      uploadData.append("file", compressed.file);

      const res = await adminFetch("/api/upload?folder=categories", {
        method: "POST",
        body: uploadData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error || !json?.url) {
        throw new Error(json?.error || "Échec lors de l'envoi de l'icône.");
      }

      setIconMode("custom");
      setFormData((prev) => ({ ...prev, iconUrl: String(json.url) }));
      showToast("Icône / illustration importée avec succès.");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erreur lors de l'import de l'icône.";
      setModalError(msg);
      showToast(msg, "error");
    } finally {
      setIsUploadingIcon(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.name.trim() || isSaving || isPreparingCover || isUploadingIcon) return;

    if (coverUrlInvalid) {
      setModalError(CATEGORY_COVER_URL_ERROR);
      return;
    }

    setIsSaving(true);
    setModalError(null);

    const cleanSlug = slugifyText(formData.slug) || slugifyText(formData.name);
    const payload = {
      id: editingCategory?.id,
      originalSlug: editingCategory?.slug,
      pillarKey: editingCategory?.pillarKey,
      name: formData.name.trim(),
      nameAr: formData.nameAr.trim(),
      subtitle: formData.subtitle.trim() || "Développement",
      slug: cleanSlug,
      description: formData.description.trim(),
      iconName: formData.iconName || "Target",
      iconUrl: iconMode === "custom" ? formData.iconUrl.trim() : "",
      badgeColor: formData.badgeColor || "#4B9393",
      ...(!coverFile && coverUrlChanged ? { imageUrl: parsedCoverUrl ?? "" } : {}),
      itemCount: formData.itemCount,
      sortOrder: formData.sortOrder,
    };

    try {
      const category = JSON.stringify(payload);
      const upload = coverFile ? new FormData() : null;
      if (upload && coverFile) {
        upload.append("category", category);
        upload.append("cover", coverFile, "couverture.webp");
      }
      const res = await adminFetch("/api/categories", {
        method: "POST",
        headers: upload ? undefined : { "Content-Type": "application/json" },
        body: upload ?? category,
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok || json?.error) {
        const errMsg =
          typeof json?.error === "string" && json.error.trim()
            ? json.error
            : `Erreur serveur (${res.status}) lors de l'enregistrement.`;
        setModalError(errMsg);
        showToast(errMsg, "error");
        return;
      }

      const savedCat: AdminCategory = json.category;
      const next = editingCategory
        ? categories.map((c) =>
            c.id === editingCategory.id || c.slug === editingCategory.slug ? savedCat : c
          )
        : [...categories, savedCat];

      persistAndBroadcast(next);
      clearPendingCover();
      setModalOpen(false);
      showToast(
        editingCategory
          ? `Pilier « ${savedCat.name} » mis à jour sur le site.`
          : `Nouveau pilier « ${savedCat.name} » ajouté.`
      );
      await loadCategories();
      router.refresh();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Erreur réseau lors de l'enregistrement du pilier.";
      setModalError(msg);
      showToast(msg, "error");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(cat: AdminCategory) {
    if (!window.confirm(`Supprimer le pilier « ${cat.name} » ?`)) return;

    try {
      const res = await adminFetch(
        `/api/categories?id=${encodeURIComponent(cat.id)}&slug=${encodeURIComponent(cat.slug)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        showToast(json?.error || "Erreur lors de la suppression.", "error");
        return;
      }

      const next = categories.filter((c) => c.id !== cat.id && c.slug !== cat.slug);
      persistAndBroadcast(next);
      showToast(`Pilier « ${cat.name} » supprimé.`);
      router.refresh();
    } catch {
      showToast("Erreur réseau lors de la suppression.", "error");
    }
  }

  function handleSyncOfficialPillars() {
    requestReset({
      message:
        "Voulez-vous vraiment restaurer les 6 piliers TefLook par défaut ?",
      confirmLabel: "Oui, réinitialiser",
      successMessage: "Paramètres réinitialisés par défaut",
      onConfirm: async () => {
        setIsSyncingDefaults(true);
        try {
          const res = await adminFetch("/api/categories", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "sync_official_pillars" }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || json?.error) {
            throw new Error(
              json?.error || "Impossible de synchroniser les piliers."
            );
          }

          if (Array.isArray(json?.categories)) {
            persistAndBroadcast(json.categories);
          } else {
            await loadCategories();
          }
          router.refresh();
        } finally {
          setIsSyncingDefaults(false);
        }
      },
    });
  }

  const previewTheme = resolvePillarColorTheme(formData.badgeColor);
  const parsedCoverUrl = parseCategoryCoverUrl(formData.imageUrl);
  const coverUrlChanged = formData.imageUrl.trim() !== (editingCategory?.imageUrl ?? "").trim();
  const coverUrlInvalid = coverUrlChanged && Boolean(formData.imageUrl.trim()) && !parsedCoverUrl;
  const coverSrc = coverPreview || parsedCoverUrl;
  const modalBusy = isSaving || isPreparingCover || isUploadingIcon;

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            Catégories ({categories.length})
          </h1>
        </div>

        {canEditCategories && (
          <div className="admin-page-actions flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleSyncOfficialPillars}
              disabled={isSyncingDefaults}
              className="gap-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              <RefreshCw
                size={14}
                className={isSyncingDefaults ? "animate-spin" : ""}
              />
              Synchroniser piliers
            </Button>
            <Button
              type="button"
              onClick={openCreateModal}
              className="gap-2 rounded-xl bg-brand-teal text-white hover:bg-brand-teal/90 text-xs sm:text-sm font-bold shadow-md shadow-brand-teal/20 cursor-pointer"
            >
              <Plus size={16} />
              Ajouter un pilier
            </Button>
          </div>
        )}
      </div>

      {!canEditCategories && <AdminReadOnlyBanner />}

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold shadow-xl border ${
            toast.type === "error"
              ? "bg-red-50 text-red-700 border-red-200"
              : "bg-emerald-50 text-emerald-800 border-emerald-200"
          }`}
        >
          {toast.type === "error" ? <AlertCircle size={16} /> : <Check size={16} />}
          <span>{toast.message}</span>
        </div>
      )}

      {isLoading && categories.length === 0 ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle size={18} className="animate-spin text-brand-teal" />
          Chargement des piliers…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
          {categories.map((cat) => {
            const theme = resolvePillarColorTheme(cat.badgeColor);
            return (
              <div
                key={cat.id || cat.slug}
                className="group rounded-2xl border border-border bg-white overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
              >
                <div className="space-y-3.5 p-3.5 md:p-5">
                  {/* Pastel Pill Strip mirroring teflook.com CollectionCardsGrid */}
                  <div
                    className="w-full h-8 rounded-full flex items-center justify-center transition-transform duration-300 group-hover:scale-[1.01]"
                    style={{ backgroundColor: theme.stripBgStyle }}
                  >
                    <PillarIconGraphic
                      iconName={cat.iconName}
                      iconUrl={cat.iconUrl}
                      colorHex={cat.badgeColor}
                      className="size-[18px]"
                    />
                  </div>

                  <div className="text-center px-1">
                    <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-brand-orange">
                      {cat.subtitle || "Pilier"}
                    </span>
                    <h3 className="font-display text-base font-bold text-[#1A3C34] leading-snug mt-0.5">
                      {cat.name}
                    </h3>
                    <p className="text-[11px] font-mono text-muted-foreground mt-1 truncate">
                      /collections/{cat.slug}
                    </p>
                  </div>
                </div>

                <div className="border-t border-border/60 bg-[#F9F8F6] px-5 py-3 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground font-medium">
                    {cat.itemCount || 0} produit{(cat.itemCount || 0) > 1 ? "s" : ""} assigné
                    {(cat.itemCount || 0) > 1 ? "s" : ""}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {canEditCategories && (
                      <button
                        type="button"
                        onClick={() => openEditModal(cat)}
                        className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:text-brand-teal hover:bg-brand-mist/50 transition-colors cursor-pointer"
                        title="Modifier"
                      >
                        <Edit2 size={14} />
                      </button>
                    )}
                    {canDeleteCategories && (
                      <button
                        type="button"
                        onClick={() => handleDelete(cat)}
                        className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                        title="Supprimer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Category / Pillar Edit & Create Modal */}
      {modalOpen && (
        <div
          className={cn(
            "fixed inset-0 z-50 flex justify-center p-4 overflow-y-auto",
            arabicKbd?.isOpen ? "items-start pt-6 pb-64" : "items-center"
          )}
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={closeModal}
          />
          <div className="relative z-10 w-full max-w-lg max-h-[92vh] flex flex-col rounded-2xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-border px-5 py-4 bg-[#F9F8F6] shrink-0">
              <h3 className="font-display text-lg font-bold text-foreground">
                {editingCategory ? "Modifier la catégorie" : "Ajouter un pilier"}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                disabled={modalBusy}
                aria-label="Fermer"
                className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div role="alert" className="mx-5 mt-3 flex shrink-0 items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{modalError}</span>
              </div>
            )}

            <form
              onSubmit={handleSave}
              className="p-5 space-y-4 text-xs overflow-y-auto flex-1"
            >
              {/* Live Storefront Card Preview */}
              <div className="rounded-xl border border-slate-200/80 bg-[#F7FAFA] p-3.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2 text-center">
                  Aperçu sur teflook.com
                </span>
                <div className="mx-auto max-w-[260px] rounded-2xl bg-white border border-slate-200/80 p-5 flex flex-col items-center text-center shadow-xs">
                  {coverSrc ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Includes local blob previews.
                    <img src={coverSrc} alt="Couverture de la collection" decoding="async" referrerPolicy="no-referrer" className="mb-3 aspect-square w-full rounded-lg object-contain" />
                  ) : (
                    <div
                      className="w-full h-7 rounded-full flex items-center justify-center mb-3"
                      style={{ backgroundColor: previewTheme.stripBgStyle }}
                    >
                      <PillarIconGraphic
                        iconName={formData.iconName}
                        iconUrl={iconMode === "custom" ? formData.iconUrl : ""}
                        colorHex={formData.badgeColor}
                        className="size-4"
                      />
                    </div>
                  )}
                  <span className="text-[10px] font-bold uppercase tracking-wider text-brand-orange">
                    {formData.subtitle.trim() || "Badge orange"}
                  </span>
                  <span className="font-display text-sm font-bold text-[#1A3C34] leading-snug mt-0.5">
                    {formData.name.trim() || "Nom du pilier"}
                  </span>
                </div>
              </div>

              <fieldset disabled={modalBusy} className="space-y-2">
                <legend className="font-bold text-foreground">Image de couverture</legend>
                <input
                  ref={coverFileInputRef}
                  type="file"
                  accept={COLLECTION_COVER_ACCEPT}
                  onChange={handleCoverUpload}
                  className="hidden"
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => coverFileInputRef.current?.click()} className="gap-2">
                    {isPreparingCover ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
                    {isPreparingCover ? "Optimisation de l’image…" : coverSrc ? "Remplacer l’image" : "Téléverser une image"}
                  </Button>
                  {(coverFile || formData.imageUrl) && (
                    <Button type="button" variant="outline" onClick={() => {
                      clearPendingCover();
                      setFormData((previous) => ({ ...previous, imageUrl: "" }));
                      setModalError(null);
                    }} className="gap-2">
                      <Trash2 size={15} /> Retirer l’image
                    </Button>
                  )}
                </div>
                <p className="text-muted-foreground">JPG, PNG ou WebP, 10 Mo maximum. L’image est envoyée à l’enregistrement.</p>
                <label htmlFor="collection-cover-url" className="block pt-1 font-bold text-foreground">
                  URL d'une image existante
                </label>
                <input
                  id="collection-cover-url"
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://..."
                  value={formData.imageUrl}
                  aria-invalid={coverUrlInvalid}
                  aria-describedby={coverUrlInvalid ? "collection-cover-url-error" : undefined}
                  onChange={(event) => {
                    clearPendingCover();
                    setFormData((previous) => ({ ...previous, imageUrl: event.target.value }));
                    setModalError(null);
                  }}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-brand-teal aria-invalid:border-red-400"
                />
                {coverUrlInvalid && (
                  <p id="collection-cover-url-error" className="text-red-700">{CATEGORY_COVER_URL_ERROR}</p>
                )}
              </fieldset>

              <div>
                <label htmlFor="collection-title-fr" className="block font-bold text-foreground mb-1">
                  Titre de la collection (FR) *
                </label>
                <input
                  id="collection-title-fr"
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ex: Discipline & gestion de soi"
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm outline-none focus:border-brand-teal"
                />
              </div>

              <div>
                <label htmlFor="collection-title-ar" className="block font-bold text-foreground mb-1">
                  Titre de la collection (AR)
                </label>
                <ArabicFieldInput
                  id="collection-title-ar"
                  value={formData.nameAr}
                  onChange={(nextVal) =>
                    setFormData({ ...formData, nameAr: nextVal })
                  }
                  placeholder="مثال: الانضباط وإدارة الذات"
                  className="w-full h-10 rounded-xl border border-border bg-background text-sm outline-none focus:border-brand-teal"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Sous-titre / Badge orange *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.subtitle}
                    onChange={(e) =>
                      setFormData({ ...formData, subtitle: e.target.value })
                    }
                    placeholder="Ex: Maîtrise, Empathie, Logique..."
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm outline-none focus:border-brand-teal"
                  />
                </div>

                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Identifiant d&apos;URL (Slug)
                  </label>
                  <input
                    type="text"
                    value={formData.slug}
                    onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                    placeholder="discipline-gestion-de-soi"
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal font-mono"
                  />
                </div>
              </div>

              {/* Pastel Pill Theme Color Selector */}
              <div>
                <label className="block font-bold text-foreground mb-1.5">
                  Couleur de la pastille &amp; du badge
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {PILLAR_COLOR_PRESETS.map((preset) => {
                    const active =
                      formData.badgeColor.toUpperCase() === preset.hex.toUpperCase();
                    return (
                      <button
                        key={preset.hex}
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({ ...prev, badgeColor: preset.hex }))
                        }
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? "border-[#1A3C34] bg-[#F4F9F9] text-[#1A3C34] ring-1 ring-[#1A3C34]/20"
                            : "border-border bg-background text-muted-foreground hover:border-slate-300"
                        }`}
                      >
                        <span
                          className="size-3.5 rounded-full border border-black/10"
                          style={{ backgroundColor: preset.hex }}
                        />
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Icône / Illustration Picker */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-foreground">
                    Icône / Illustration
                  </label>
                  <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setIconMode("preset")}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        iconMode === "preset"
                          ? "bg-brand-teal text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Sparkles size={12} />
                      Icône pilier
                    </button>
                    <button
                      type="button"
                      onClick={() => setIconMode("custom")}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        iconMode === "custom"
                          ? "bg-brand-teal text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Upload size={12} />
                      Image / SVG perso
                    </button>
                  </div>
                </div>

                {iconMode === "preset" ? (
                  <div className="grid grid-cols-5 md:grid-cols-7 gap-2">
                    {PILLAR_ICON_OPTIONS.map(({ name, label, Icon }) => {
                      const selected = formData.iconName === name;
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              iconName: name,
                              iconUrl: "",
                            }))
                          }
                          title={label}
                          className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl border transition-all cursor-pointer ${
                            selected
                              ? "border-brand-teal bg-brand-teal/10 text-brand-teal ring-1 ring-brand-teal/30"
                              : "border-border bg-background text-muted-foreground hover:border-brand-teal/50"
                          }`}
                        >
                          <Icon size={17} />
                          <span className="text-[9px] font-medium truncate max-w-full">
                            {label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      ref={iconFileInputRef}
                      type="file"
                      accept="image/*,.svg"
                      onChange={handleCustomIconUpload}
                      disabled={isUploadingIcon}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => iconFileInputRef.current?.click()}
                      disabled={isUploadingIcon}
                      className="w-full border-2 border-dashed border-border hover:border-brand-teal rounded-xl p-3 text-center cursor-pointer transition-colors bg-background"
                    >
                      {isUploadingIcon ? (
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-brand-teal">
                          <LoaderCircle size={15} className="animate-spin" />
                          Optimisation et envoi de l&apos;icône...
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-foreground">
                          <Upload size={15} className="text-brand-teal" />
                          Téléverser un SVG, PNG ou WebP personnalisé
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-2">
                      <LinkIcon size={14} className="text-muted-foreground shrink-0" />
                      <input
                        type="url"
                        value={formData.iconUrl}
                        onChange={(e) =>
                          setFormData({ ...formData, iconUrl: e.target.value })
                        }
                        placeholder="https://... (URL SVG ou badge personnalisé)"
                        className="flex-1 h-9 px-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-foreground mb-1">
                  Description de la collection (optionnel)
                </label>
                <textarea
                  rows={2}
                  value={formData.description}
                  onChange={(e) =>
                    setFormData({ ...formData, description: e.target.value })
                  }
                  placeholder="Courte description affichée en haut de la page collection..."
                  className="w-full p-2.5 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal resize-none"
                />
              </div>

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeModal}
                  disabled={modalBusy}
                  className="cursor-pointer"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={modalBusy}
                  className="bg-brand-teal text-white hover:bg-brand-teal/90 font-bold gap-2 cursor-pointer"
                >
                  {isSaving && <LoaderCircle size={14} className="animate-spin" />}
                  {isSaving ? (coverFile ? "Envoi et enregistrement…" : "Enregistrement…") : "Enregistrer"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
