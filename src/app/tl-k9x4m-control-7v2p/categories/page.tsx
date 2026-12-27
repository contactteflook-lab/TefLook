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
import type { AdminCategory } from "@/lib/cod-service";
import {
  CATEGORY_COVER_URL_ERROR,
  CATEGORIES_STORAGE_KEY,
  parseCategoryCoverUrl,
} from "@/lib/categories-service";
import {
  PILLAR_COLOR_PRESETS,
  PILLAR_ICON_OPTIONS,
} from "@/lib/pillar-icons";
import { compressImage } from "@/utils/compressImage";
import { COLLECTION_COVER_ACCEPT, compressCollectionCover } from "@/lib/compress-image";
import { cn } from "@/lib/utils";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { CollectionCardContent, collectionCardClassName } from "@/components/collections/CollectionCardContent";
import { useTefLookLanguage } from "@/lib/teflook-language";
import {
  ArabicFieldInput,
  ArabicFieldTextarea,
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
  const { locale, direction, setLocale } = useTefLookLanguage();
  const ar = locale === "ar";
  const t = (fr: string, arabic: string) => ar ? arabic : fr;
  const arabicKbd = useArabicKeyboard();
  const canEditCategories = isSuperAdmin || permissions.categories.edit;
  const canDeleteCategories = isSuperAdmin || permissions.categories.delete;

  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingDefaults, setIsSyncingDefaults] = useState(false);
  const [isUploadingIcon, setIsUploadingIcon] = useState(false);
  const [isPreparingCover, setIsPreparingCover] = useState(false);
  const [pendingCover, setPendingCover] = useState<{ file: Blob; url: string } | null>(null);
  const coverFile = pendingCover?.file;
  const coverPreview = pendingCover?.url;
  const [previewLocale, setPreviewLocale] = useState(locale);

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
    slug: "",
    description: "",
    descriptionAr: "",
    iconName: "Target",
    iconUrl: "",
    badgeColor: "#4B9393",
    imageUrl: "",
    itemCount: 4,
    sortOrder: 1,
    isActive: true,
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

  function publishChanges(next: AdminCategory[]) {
    setCategories([...next].sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)));
    try {
      localStorage.removeItem(CATEGORIES_STORAGE_KEY);
    } catch {}
    window.dispatchEvent(new Event("teflook:categories-updated"));
    router.refresh();
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void adminFetch("/api/categories?fresh=true", { cache: "no-store", signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !Array.isArray(data)) {
          throw new Error(data?.error || "Impossible de charger les collections.");
        }
        if (!signal.aborted) setCategories(data);
      })
      .catch((error) => {
        if (!signal.aborted) {
          showToast(error instanceof Error ? error.message : "Impossible de charger les collections.", "error");
        }
      })
      .finally(() => {
        if (!signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [showToast]);

  useEffect(() => {
    if (coverPreview) return () => URL.revokeObjectURL(coverPreview);
  }, [coverPreview]);

  function clearPendingCover() {
    setPendingCover(null);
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
    setPreviewLocale(locale);
    setFormData({
      name: "",
      nameAr: "",
      slug: "",
      description: "",
      descriptionAr: "",
      iconName: "Target",
      iconUrl: "",
      badgeColor: "#4B9393",
      imageUrl: "",
      itemCount: 0,
      sortOrder: Math.max(0, ...categories.map((cat) => cat.sortOrder ?? 0)) + 1,
      isActive: true,
    });
    setModalOpen(true);
  }

  function openEditModal(cat: AdminCategory) {
    clearPendingCover();
    setEditingCategory(cat);
    setPreviewLocale(locale);
    setModalError(null);
    const hasCustomIcon = Boolean(cat.iconUrl && cat.iconUrl.trim().length > 0);
    setIconMode(hasCustomIcon ? "custom" : "preset");
    setFormData({
      name: cat.name || "",
      nameAr: cat.nameAr || "",
      slug: cat.slug || "",
      description: cat.description || "",
      descriptionAr: cat.descriptionAr || "",
      iconName: cat.iconName || "Target",
      iconUrl: cat.iconUrl || "",
      badgeColor: cat.badgeColor || "#4B9393",
      imageUrl: cat.imageUrl || "",
      itemCount: cat.itemCount || 0,
      sortOrder: cat.sortOrder || 1,
      isActive: cat.isActive !== false,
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
      const compressed = await compressCollectionCover(file);
      setPendingCover({ file: compressed, url: URL.createObjectURL(compressed) });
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
      slug: cleanSlug,
      description: formData.description.trim(),
      ...(formData.descriptionAr.trim() !== (editingCategory?.descriptionAr ?? "").trim()
        ? { descriptionAr: formData.descriptionAr.trim() }
        : {}),
      iconName: formData.iconName || "Target",
      iconUrl: iconMode === "custom" ? formData.iconUrl.trim() : "",
      badgeColor: formData.badgeColor || "#4B9393",
      ...(!coverFile && coverUrlChanged ? { imageUrl: parsedCoverUrl ?? "" } : {}),
      itemCount: formData.itemCount,
      sortOrder: formData.sortOrder,
      isActive: formData.isActive,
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

      publishChanges(next);
      clearPendingCover();
      setModalOpen(false);
      showToast(
        editingCategory
          ? t(`Collection « ${savedCat.name} » enregistrée.`, `تم حفظ مجموعة «${savedCat.name}».`)
          : t(`Collection « ${savedCat.name} » ajoutée.`, `تمت إضافة مجموعة «${savedCat.name}».`)
      );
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
    if (!window.confirm(t(`Supprimer le pilier « ${cat.name} » ?`, `هل تريد حذف مجموعة «${cat.nameAr || cat.name}»؟`))) return;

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
      publishChanges(next);
      showToast(t(`Pilier « ${cat.name} » supprimé.`, `تم حذف مجموعة «${cat.nameAr || cat.name}».`));
    } catch {
      showToast("Erreur réseau lors de la suppression.", "error");
    }
  }

  async function handleSyncOfficialPillars() {
    setIsSyncingDefaults(true);
    try {
      const res = await adminFetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_official_pillars" }),
      });
      const result = await res.json();
      if (!res.ok || !Array.isArray(result.categories)) {
        throw new Error(result.error || t("Synchronisation impossible.", "تعذّرت المزامنة."));
      }
      publishChanges(result.categories);
      showToast(t("Piliers officiels synchronisés.", "تمت مزامنة المجموعات الرسمية."));
    } catch (error) {
      showToast(error instanceof Error ? error.message : t("Synchronisation impossible.", "تعذّرت المزامنة."), "error");
    } finally {
      setIsSyncingDefaults(false);
    }
  }

  const parsedCoverUrl = parseCategoryCoverUrl(formData.imageUrl);
  const coverUrlChanged = formData.imageUrl.trim() !== (editingCategory?.imageUrl ?? "").trim();
  const coverUrlInvalid = coverUrlChanged && Boolean(formData.imageUrl.trim()) && !parsedCoverUrl;
  const coverSrc = coverPreview || (coverUrlChanged ? parsedCoverUrl : formData.imageUrl) || "";
  const modalBusy = isSaving || isPreparingCover || isUploadingIcon;

  return (
    <div lang={locale} dir={direction} className="space-y-5 md:space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#4C8F8B]/30 border-s-4 border-s-[#E7B84B] bg-card p-4 sm:p-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            {t("Collections et piliers", "المجموعات والمحاور")}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" lang={ar ? "fr" : "ar"} onClick={() => setLocale(ar ? "fr" : "ar")}>
            {ar ? "Français" : "العربية"}
          </Button>
          {canEditCategories && <>
            <Button
              type="button"
              variant="outline"
              onClick={handleSyncOfficialPillars}
              disabled={isLoading || isSyncingDefaults}
              className="gap-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              <RefreshCw
                size={14}
                className={isSyncingDefaults ? "animate-spin" : ""}
              />
              {t("Compléter les piliers", "إكمال المجموعات الرسمية")}
            </Button>
            <Button
              type="button"
              onClick={openCreateModal}
              disabled={isLoading || isSyncingDefaults}
              className="gap-2 rounded-xl bg-brand-teal text-white hover:bg-brand-teal/90 text-xs sm:text-sm font-bold shadow-md shadow-brand-teal/20 cursor-pointer"
            >
              <Plus size={16} />
              {t("Ajouter un pilier", "إضافة مجموعة")}
            </Button>
          </>}
        </div>
      </div>

      {!canEditCategories && <AdminReadOnlyBanner />}

      {toast && (
        <div
          role={toast.type === "error" ? "alert" : "status"}
          className={`fixed bottom-5 end-5 z-50 flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold shadow-xl border ${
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
          {t("Chargement des piliers…", "جارٍ تحميل المجموعات…")}
        </div>
      ) : categories.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-5 text-muted-foreground">
          {t("Aucune collection à afficher.", "لا توجد مجموعات لعرضها.")}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
          {categories.map((cat) => {
            const published = cat.isActive !== false;
            return (
              <article key={cat.id || cat.slug} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 text-xs font-semibold">
                  <span className={published ? "rounded-full bg-[#4C8F8B]/15 px-2.5 py-1 text-foreground" : "rounded-full bg-[#E7B84B]/25 px-2.5 py-1 text-foreground"}>
                    {published ? t("Publié", "منشور") : t("Masqué", "مخفي")}
                  </span>
                  <span>{t("Ordre", "الترتيب")} {cat.sortOrder ?? 99}</span>
                </div>
                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div className={cn(collectionCardClassName(), "grow justify-start p-3 sm:p-4")}>
                    <CollectionCardContent category={cat} isAr={ar} />
                  </div>
                  <p className="line-clamp-2 min-h-8 text-sm text-muted-foreground" dir="auto">
                    {(ar ? cat.descriptionAr : cat.description) || t("Aucune description personnalisée", "لا يوجد وصف مخصص")}
                  </p>
                  <p className="truncate text-xs font-mono text-muted-foreground" dir="ltr">
                    /collections/{cat.slug}
                  </p>
                </div>

                <div className="border-t border-border/60 bg-muted px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground font-medium">
                    {cat.itemCount || 0} {t("produits associés", "منتجات مرتبطة")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {canEditCategories && (
                      <button
                        type="button"
                        onClick={() => openEditModal(cat)}
                        disabled={isSyncingDefaults}
                        className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:text-brand-teal hover:bg-brand-mist/50 transition-colors cursor-pointer"
                        title={t("Modifier", "تعديل")}
                        aria-label={t("Modifier", "تعديل")}
                      >
                        <Edit2 size={14} />
                      </button>
                    )}
                    {canDeleteCategories && (
                      <button
                        type="button"
                        onClick={() => handleDelete(cat)}
                        disabled={isSyncingDefaults}
                        className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                        title={t("Supprimer", "حذف")}
                        aria-label={t("Supprimer", "حذف")}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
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
          <div role="dialog" aria-modal="true" aria-labelledby="pillar-dialog-title" className="relative z-10 w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-2xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-border px-5 py-4 bg-[#F9F8F6] shrink-0">
              <h2 id="pillar-dialog-title" className="font-display text-lg font-bold text-foreground">
                {editingCategory ? t("Modifier la collection", "تعديل المجموعة") : t("Ajouter un pilier", "إضافة مجموعة")}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                disabled={modalBusy}
                aria-label={t("Fermer", "إغلاق")}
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
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)]">
                <aside className="min-w-0 space-y-4 rounded-xl bg-[#4C8F8B]/10 p-4 lg:self-start">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold">{t("Aperçu boutique", "معاينة المتجر")}</h3>
                    <div role="group" aria-label={t("Langue de l’aperçu", "لغة المعاينة")} className="flex gap-1">
                      {(["fr", "ar"] as const).map((language) => (
                        <Button key={language} type="button" size="sm" variant="outline"
                          aria-pressed={previewLocale === language} onClick={() => setPreviewLocale(language)}
                          className="aria-pressed:border-[#2E6F65] aria-pressed:bg-[#2E6F65] aria-pressed:text-white">
                          {language.toUpperCase()}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div dir={previewLocale === "ar" ? "rtl" : "ltr"} lang={previewLocale} className={cn(collectionCardClassName(), "mx-auto max-w-72 p-4")}>
                    <CollectionCardContent category={{ ...formData, name: formData.name.trim() || "Nom du pilier",
                      nameAr: formData.nameAr.trim() || (!formData.name.trim() ? "اسم المجموعة" : ""),
                      imageUrl: coverSrc, iconUrl: iconMode === "custom" ? formData.iconUrl : "" }} isAr={previewLocale === "ar"} />
                  </div>
                  <fieldset disabled={modalBusy} className="min-w-0 space-y-2">
                    <legend className="font-bold text-foreground">{t("Image de couverture", "صورة الغلاف")}</legend>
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
                        {isPreparingCover ? t("Optimisation de l’image…", "جارٍ تحسين الصورة…") : coverSrc ? t("Remplacer l’image", "استبدال الصورة") : t("Téléverser une image", "رفع صورة")}
                      </Button>
                      {(coverFile || formData.imageUrl) && (
                        <Button type="button" variant="outline" onClick={() => {
                          clearPendingCover();
                          setFormData((previous) => ({ ...previous, imageUrl: "" }));
                          setModalError(null);
                        }} className="gap-2">
                          <Trash2 size={15} /> {t("Retirer l’image", "إزالة الصورة")}
                        </Button>
                      )}
                    </div>
                    <p className="text-muted-foreground">{t("JPG, PNG ou WebP, 10 Mo maximum. L’image est envoyée à l’enregistrement.", "JPG أو PNG أو WebP بحجم أقصاه 10 ميغابايت. تُرفع الصورة عند الحفظ.")}</p>
                    <label htmlFor="collection-cover-url" className="block pt-1 font-bold text-foreground">
                      {t("URL d’une image existante", "رابط صورة موجودة")}
                    </label>
                    <input
                      id="collection-cover-url"
                      type="text"
                      inputMode="url" dir="ltr"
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
                </aside>
                <div className="min-w-0 space-y-4">


                  <div>
                    <label htmlFor="collection-title-fr" className="block font-bold text-foreground mb-1">
                      {t("Titre de la collection (FR) *", "عنوان المجموعة بالفرنسية *")}
                    </label>
                    <input
                      id="collection-title-fr" lang="fr" dir="ltr"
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
                      {t("Titre de la collection (AR)", "عنوان المجموعة بالعربية")}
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

                  <div>
                    <label className="block font-bold text-foreground mb-1">
                      {t("Identifiant d'URL (Slug)", "معرّف الرابط")}
                    </label>
                    <input
                      type="text"
                      value={formData.slug}
                      onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                      placeholder="discipline-gestion-de-soi"
                      className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal font-mono"
                    />
                  </div>

                  {/* Pastel Pill Theme Color Selector */}
                  <div>
                    <label className="block font-bold text-foreground mb-1.5">
                      {t("Couleur de la pastille", "لون الشارة")}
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

                  {/* {t("Icône / Illustration", "الأيقونة أو الرسم")} Picker */}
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
                          {t("Icône pilier", "أيقونة جاهزة")}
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
                          {t("Image / SVG perso", "صورة أو SVG مخصص")}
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
                              {t("Optimisation et envoi de l'icône...", "جارٍ تحسين الأيقونة ورفعها…")}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-2 text-xs font-bold text-foreground">
                              <Upload size={15} className="text-brand-teal" />
                              {t("Téléverser un SVG, PNG ou WebP personnalisé", "رفع ملف SVG أو PNG أو WebP مخصص")}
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
                            placeholder="https://... (URL de l’icône personnalisée)"
                            className="flex-1 h-9 px-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block font-bold text-foreground mb-1">
                      {t("Description de la collection (optionnel)", "الوصف بالفرنسية (اختياري)")}
                    </label>
                    <textarea
                      rows={3} lang="fr" dir="ltr"
                      value={formData.description}
                      onChange={(e) =>
                        setFormData({ ...formData, description: e.target.value })
                      }
                      placeholder="Courte description affichée en haut de la page collection..."
                      className="w-full p-2.5 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal resize-none"
                    />
                  </div>

                  <label htmlFor="collection-description-ar" className="block font-bold">
                    {t("Description (AR)", "الوصف بالعربية")}
                  </label>
                  <ArabicFieldTextarea id="collection-description-ar" rows={3}
                    value={formData.descriptionAr}
                    onChange={(descriptionAr) => setFormData({ ...formData, descriptionAr })}
                    className="w-full rounded-xl border border-border bg-background p-2.5 text-sm" />

                  <div className="grid grid-cols-2 gap-3">
                    <label className="grid gap-1 font-bold">
                      {t("Visibilité", "الظهور")}
                      <select value={formData.isActive ? "active" : "hidden"}
                        onChange={(event) => setFormData({ ...formData, isActive: event.target.value === "active" })}
                        className="h-10 min-w-0 rounded-xl border border-border bg-background px-2 text-sm">
                        <option value="active">{t("Publié", "منشور")}</option>
                        <option value="hidden">{t("Masqué", "مخفي")}</option>
                      </select>
                    </label>
                    <label className="grid gap-1 font-bold">
                      {t("Ordre d’affichage", "ترتيب العرض")}
                      <input type="number" min={1} max={2147483647} step={1} required value={formData.sortOrder || ""}
                        onChange={(event) => setFormData({ ...formData, sortOrder: Number(event.target.value) })}
                        className="h-10 min-w-0 rounded-xl border border-border bg-background px-2 text-sm" />
                    </label>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeModal}
                  disabled={modalBusy}
                  className="cursor-pointer"
                >
                  {t("Annuler", "إلغاء")}
                </Button>
                <Button
                  type="submit"
                  disabled={modalBusy}
                  className="bg-brand-teal text-white hover:bg-brand-teal/90 font-bold gap-2 cursor-pointer"
                >
                  {isSaving && <LoaderCircle size={14} className="animate-spin" />}
                  {isSaving ? t("Enregistrement…", "جارٍ الحفظ…") : t("Enregistrer", "حفظ")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
