"use client";

import React, { useCallback, useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Edit2,
  Eye,
  EyeOff,
  FileUp,
  FolderTree,
  Image as ImageIcon,
  Link as LinkIcon,
  LoaderCircle,
  Package,
  Plus,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_PILLAR_CATEGORIES,
  MAX_PRODUCT_IMAGES,
  PRODUCT_AGE_BRACKETS,
  getAdminCategories,
  getAdminProducts,
  normalizeProductAgeRanges,
  normalizeProductCategorySlugs,
  normalizeProductImages,
  type AdminProduct,
} from "@/lib/cod-service";
import { resolveChildStoreCategory } from "@/lib/teflook-categories";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { DataImportModal } from "@/components/admin/DataImportModal";
import { useResetConfirm } from "@/components/admin/ResetConfirmBanner";
import { exportRowsToCsv } from "@/lib/data-transfer";
import {
  ArabicFieldInput,
  ArabicFieldTextarea,
  useArabicKeyboard,
} from "@/components/admin/ArabicVirtualKeyboard";
import { fetchStorefrontCategories } from "@/lib/categories-service";
import { compressImages, formatBytes } from "@/utils/compressImage";

type HunterDraft = { title: string; cost: number; image: string; description: string };

export default function AdminProductsPage() {
  const router = useRouter();
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const { requestReset } = useResetConfirm();
  const arabicKbd = useArabicKeyboard();
  const canEditProducts = isSuperAdmin || permissions.products.edit;
  const canDeleteProducts = isSuperAdmin || permissions.products.delete;

  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<
    {
      id: string;
      slug: string;
      name: string;
      subtitle?: string;
      badgeColor?: string;
      pillarKey?: string;
    }[]
  >([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");

  // Modals & Dialogs
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminProduct | null>(null);
  const [isHunterDraft, setIsHunterDraft] = useState(false);

  // Notifications
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    title: "",
    title_ar: "",
    priceMad: "",
    oldPriceMad: "",
    costPrice: "0",
    categorySlugs: ["discipline-gestion-de-soi"] as string[],
    ageRanges: ["7 - 10 ans"] as string[],
    ageRange: "",
    skills: "",
    features: "",
    sku: "",
    images: [] as string[],
    description: "",
    description_ar: "",
    inStock: true,
    isActive: true,
    stockQuantity: "25",
  });

  // Inline Inventory Batch Edit State
  const [draftEdits, setDraftEdits] = useState<
    Record<
      string,
      {
        priceMad?: string;
        oldPriceMad?: string;
        stockQuantity?: string;
        sku?: string;
      }
    >
  >({});
  const [savingBatch, setSavingBatch] = useState(false);
  const [isSavingProduct, setIsSavingProduct] = useState(false);

  // Multi-Image Upload / URL Manager state
  const [ageError, setAgeError] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [imageInputTab, setImageInputTab] = useState<"upload" | "url">("upload");
  const [pendingImageUrl, setPendingImageUrl] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState("Compression et envoi...");
  const [isDraggingImages, setIsDraggingImages] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Supabase Storage Egress Optimization (Base64 -> product-images) state
  const [storageScan, setStorageScan] = useState<{
    checked: boolean;
    productsWithBase64Count: number;
    categoriesWithBase64Count: number;
    totalBase64Images: number;
    estimatedBase64Mb: number;
  }>({
    checked: false,
    productsWithBase64Count: 0,
    categoriesWithBase64Count: 0,
    totalBase64Images: 0,
    estimatedBase64Mb: 0,
  });
  const [isMigratingImages, setIsMigratingImages] = useState(false);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  function persistAndBroadcastProducts(nextProducts: AdminProduct[]) {
    setProducts(nextProducts);
    try {
      localStorage.setItem("teflook_admin_products_v2", JSON.stringify(nextProducts));
      window.dispatchEvent(new Event("teflook:products-updated"));
    } catch {}
  }

  async function syncProductsFromServer() {
    try {
      const res = await fetch("/api/products?includeInactive=true", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) {
        persistAndBroadcastProducts(data);
      }
    } catch (err) {
      console.warn("syncProductsFromServer error:", err);
    }
  }

  function mapAdminCategoryList(
    cats: {
      id: string;
      slug: string;
      name: string;
      subtitle?: string;
      badgeColor?: string;
      pillarKey?: string;
    }[]
  ) {
    const base = cats.length > 0 ? cats : DEFAULT_PILLAR_CATEGORIES;
    return base.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      subtitle: c.subtitle,
      badgeColor: c.badgeColor || "#2A7B7B",
      pillarKey: c.pillarKey,
    }));
  }

  function resolveOptionSlug(rawSlug: string, optionList = categories): string {
    const clean = rawSlug.trim();
    if (!clean) return optionList[0]?.slug || "discipline-gestion-de-soi";
    const exact = optionList.find((c) => c.slug.toLowerCase() === clean.toLowerCase());
    if (exact) return exact.slug;
    const pillar = resolveChildStoreCategory(clean);
    if (pillar) {
      const byPillar = optionList.find(
        (c) => resolveChildStoreCategory(c.pillarKey || c.slug || c.name) === pillar
      );
      if (byPillar) return byPillar.slug;
    }
    return clean;
  }

  function doesProductBelongToCategory(prod: AdminProduct, targetSlug: string): boolean {
    if (!targetSlug || targetSlug === "all") return true;
    const targetPillar = resolveChildStoreCategory(targetSlug);
    const prodSlugs = normalizeProductCategorySlugs(prod);
    if (prodSlugs.length === 0 && prod.categorySlug) {
      prodSlugs.push(prod.categorySlug);
    }
    return prodSlugs.some((s) => {
      if (s.toLowerCase() === targetSlug.toLowerCase()) return true;
      if (targetPillar && resolveChildStoreCategory(s) === targetPillar) return true;
      return false;
    });
  }

  async function scanBase64StorageStatus() {
    try {
      const res = await fetch("/api/admin/migrate-images", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      setStorageScan({
        checked: true,
        productsWithBase64Count: Number(json.productsWithBase64Count) || 0,
        categoriesWithBase64Count: Number(json.categoriesWithBase64Count) || 0,
        totalBase64Images: Number(json.totalBase64Images) || 0,
        estimatedBase64Mb: Number(json.estimatedBase64Mb) || 0,
      });
    } catch {
      // ignore scan error
    }
  }

  async function handleMigrateBase64ToStorage() {
    if (isMigratingImages) return;
    setIsMigratingImages(true);
    try {
      const res = await fetch("/api/admin/migrate-images", {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || "Échec de la migration Storage.");
      }

      showToast(
        `${json.migratedImages || 0} image(s) migrées vers Supabase Storage (${json.freedMb || 0} Mo libérés en DB) !`
      );
      await Promise.all([syncProductsFromServer(), scanBase64StorageStatus()]);
      router.refresh();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors de la migration Storage.",
        "error"
      );
    } finally {
      setIsMigratingImages(false);
    }
  }

  useEffect(() => {
    setProducts(getAdminProducts());
    setCategories(mapAdminCategoryList(getAdminCategories()));

    // Synchronize if server has fresher products and categories
    void syncProductsFromServer();
    void scanBase64StorageStatus();
    void fetchStorefrontCategories({ fresh: true }).then((cats) => {
      if (cats.length > 0) {
        setCategories(mapAdminCategoryList(cats));
      }
    });
  }, []);

  function handleExportProductsCsv() {
    if (products.length === 0) {
      showToast("Aucun produit à exporter.", "error");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    exportRowsToCsv(
      `teflook-produits-${stamp}.csv`,
      [
        { key: "id", header: "ID", accessor: (p) => p.id },
        { key: "sku", header: "SKU", accessor: (p) => p.sku || "" },
        { key: "title", header: "Nom FR", accessor: (p) => p.title },
        { key: "title_ar", header: "Nom AR", accessor: (p) => p.title_ar || "" },
        { key: "priceMad", header: "Prix MAD", accessor: (p) => p.priceMad },
        { key: "oldPriceMad", header: "Prix Barré MAD", accessor: (p) => p.oldPriceMad ?? "" },
        { key: "costPrice", header: "Coût COGS MAD", accessor: (p) => p.costPrice ?? 0 },
        { key: "stockQuantity", header: "Stock", accessor: (p) => p.stockQuantity ?? 0 },
        {
          key: "ageRange",
          header: "Âge",
          accessor: (p) => normalizeProductAgeRanges(p).join(" | ") || p.ageRange || "",
        },
        {
          key: "categories",
          header: "Catégories",
          accessor: (p) => normalizeProductCategorySlugs(p).join(" | "),
        },
        {
          key: "isActive",
          header: "Actif",
          accessor: (p) => (p.isActive === false ? "Non" : "Oui"),
        },
      ],
      products
    );
    showToast(`${products.length} produit(s) exporté(s) en CSV UTF-8.`);
  }

  const openCreateModal = useCallback((categorySlug: string, draft?: HunterDraft) => {
    setEditingProduct(null);
    setIsHunterDraft(Boolean(draft));
    setFormData({
      title: draft?.title || "",
      title_ar: "",
      priceMad: "",
      oldPriceMad: "",
      costPrice: String(draft?.cost ?? 0),
      categorySlugs: draft ? [] : [categorySlug],
      ageRanges: draft ? [] : ["7 - 10 ans"],
      ageRange: "",
      skills: "",
      features: "",
      sku: "",
      images: draft?.image ? [draft.image] : [],
      description: draft?.description || "",
      description_ar: "",
      inStock: !draft,
      isActive: !draft,
      stockQuantity: draft ? "0" : "25",
    });
    setAgeError(null);
    setCategoryError(null);
    setPendingImageUrl("");
    setImageInputTab("upload");
    setModalOpen(true);
  }, []);

  useEffect(() => {
    if (!canEditProducts) return;
    const id = new URLSearchParams(window.location.search).get("hunterDraft");
    if (!id) return;
    const url = `/api/hunter/draft?id=${encodeURIComponent(id)}`;
    const controller = new AbortController();

    async function loadHunterDraft() {
      try {
        const response = await fetch(url, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Impossible de préparer le brouillon Hunter.");
        if (!controller.signal.aborted) openCreateModal("", data);
      } catch (error) {
        if (!controller.signal.aborted) {
          setToast({ message: error instanceof Error ? error.message : "Impossible de préparer le brouillon Hunter.", type: "error" });
        }
      }
    }

    void loadHunterDraft();
    return () => controller.abort();
  }, [canEditProducts, openCreateModal]);

  function openEditModal(prod: AdminProduct) {
    setIsHunterDraft(false);
    setEditingProduct(prod);
    const existingImages = normalizeProductImages(prod);
    const existingAgeRanges = normalizeProductAgeRanges(prod);
    const rawSlugs = normalizeProductCategorySlugs(prod);
    const resolvedSlugs = Array.from(
      new Set(
        (rawSlugs.length > 0 ? rawSlugs : [prod.categorySlug || "discipline-gestion-de-soi"]).map(
          (s) => resolveOptionSlug(s)
        )
      )
    );
    setFormData({
      title: prod.title,
      title_ar: prod.title_ar || "",
      priceMad: String(prod.priceMad),
      oldPriceMad: prod.oldPriceMad ? String(prod.oldPriceMad) : "",
      costPrice: prod.costPrice != null ? String(prod.costPrice) : "0",
      categorySlugs:
        resolvedSlugs.length > 0
          ? resolvedSlugs
          : [categories[0]?.slug || "discipline-gestion-de-soi"],
      ageRanges: existingAgeRanges.length > 0 ? existingAgeRanges : ["7 - 10 ans"],
      ageRange: prod.ageRange || existingAgeRanges.join(", "),
      skills: Array.isArray(prod.skills) ? prod.skills.join(", ") : "",
      features: Array.isArray(prod.features) ? prod.features.join(", ") : "",
      sku: prod.sku || prod.reference || "",
      images: existingImages,
      description: prod.description || "",
      description_ar: prod.description_ar || "",
      inStock: prod.inStock,
      isActive: prod.isActive !== false,
      stockQuantity: String(
        prod.stockQuantity != null ? prod.stockQuantity : prod.inStock ? 25 : 0
      ),
    });
    setAgeError(null);
    setCategoryError(null);
    setPendingImageUrl("");
    setImageInputTab(
      existingImages.some(
        (url) =>
          url.startsWith("/uploads/") ||
          url.includes("/storage/v1/object/public/products/") ||
          url.includes("/storage/v1/object/public/product-images/")
      ) || existingImages.length === 0
        ? "upload"
        : "url"
    );
    setModalOpen(true);
  }

  function toggleCategorySlug(slug: string) {
    setCategoryError(null);
    setFormData((prev) => {
      const exists = prev.categorySlugs.includes(slug);
      const next = exists
        ? prev.categorySlugs.filter((s) => s !== slug)
        : [...prev.categorySlugs, slug];
      return { ...prev, categorySlugs: next };
    });
  }

  function toggleAgeBracket(bracket: string) {
    setAgeError(null);
    setFormData((prev) => {
      const exists = prev.ageRanges.includes(bracket);
      if (bracket === "Tous âges") {
        return {
          ...prev,
          ageRanges: exists ? [] : ["Tous âges"],
        };
      }
      const withoutAll = prev.ageRanges.filter((a) => a !== "Tous âges");
      const next = exists
        ? withoutAll.filter((a) => a !== bracket)
        : [...withoutAll, bracket];
      return { ...prev, ageRanges: next };
    });
  }

  // Compress and upload multi-file selection or drag-and-drop (up to MAX_PRODUCT_IMAGES)
  async function processAndUploadImageFiles(rawFiles: File[]) {
    const imageFiles = rawFiles.filter((file) => file.type.startsWith("image/"));
    if (imageFiles.length === 0) {
      if (rawFiles.length > 0) {
        showToast("Veuillez sélectionner uniquement des fichiers image.", "error");
      }
      return;
    }

    const remainingSlots = MAX_PRODUCT_IMAGES - formData.images.length;
    if (remainingSlots <= 0) {
      showToast(`Maximum ${MAX_PRODUCT_IMAGES} images par produit atteint.`, "error");
      return;
    }

    const filesToUpload = imageFiles.slice(0, remainingSlots);
    const hitLimit = imageFiles.length > remainingSlots;

    setIsUploading(true);
    setUploadStatusText("Compression et envoi...");
    try {
      // 1. Client-side parallel WebP compression (< 180 KB, max 1200px, preserves alpha)
      const compressedItems = await compressImages(filesToUpload, {
        maxDimension: 1200,
        quality: 0.78,
        targetMaxBytes: 180 * 1024,
      });

      const totalOriginalBytes = compressedItems.reduce(
        (sum, item) => sum + item.originalSize,
        0
      );
      const totalCompressedBytes = compressedItems.reduce(
        (sum, item) => sum + item.compressedSize,
        0
      );

      setUploadStatusText(
        `Envoi optimisé (${formatBytes(totalOriginalBytes)} → ${formatBytes(totalCompressedBytes)})...`
      );

      // 2. Parallel upload of compressed WebP assets to Supabase Storage ("products" bucket)
      const results = await Promise.all(
        compressedItems.map(async ({ file }) => {
          const uploadData = new FormData();
          uploadData.append("file", file);
          const res = await fetch("/api/upload", {
            method: "POST",
            body: uploadData,
          });
          const json = await res.json();
          if (!res.ok || json.error || !json.url) {
            throw new Error(json.error || `Échec pour ${file.name}`);
          }
          return String(json.url);
        })
      );

      setFormData((prev) => ({
        ...prev,
        images: normalizeProductImages({ images: [...prev.images, ...results] }),
      }));

      const savingsLabel =
        totalOriginalBytes > totalCompressedBytes
          ? ` (${formatBytes(totalOriginalBytes)} → ${formatBytes(totalCompressedBytes)})`
          : ` (${formatBytes(totalCompressedBytes)})`;

      if (hitLimit) {
        showToast(
          `${results.length} image(s) ajoutée(s)${savingsLabel} — limite maximale de ${MAX_PRODUCT_IMAGES} images.`
        );
      } else {
        showToast(
          results.length > 1
            ? `${results.length} images importées${savingsLabel} !`
            : `Image importée${savingsLabel} !`
        );
      }
    } catch (err) {
      console.error(err);
      showToast(
        err instanceof Error
          ? err.message
          : "Erreur lors de la compression ou de l'envoi de l'image.",
        "error"
      );
    } finally {
      setIsUploading(false);
      setUploadStatusText("Compression et envoi...");
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = "";
    if (selectedFiles.length === 0) return;
    await processAndUploadImageFiles(selectedFiles);
  }

  async function handleImageDrop(e: React.DragEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingImages(false);
    if (isUploading || formData.images.length >= MAX_PRODUCT_IMAGES) return;
    const droppedFiles = Array.from(e.dataTransfer.files || []);
    if (droppedFiles.length === 0) return;
    await processAndUploadImageFiles(droppedFiles);
  }

  function handleAddImageUrl() {
    const trimmed = pendingImageUrl.trim();
    if (!trimmed) return;

    if (trimmed.toLowerCase().startsWith("data:image/")) {
      showToast(
        "Les URLs Base64 sont bloquées pour économiser la base de données. Utilisez l'onglet Importer pour envoyer vers Supabase Storage.",
        "error"
      );
      return;
    }

    if (formData.images.length >= MAX_PRODUCT_IMAGES) {
      showToast(`Maximum ${MAX_PRODUCT_IMAGES} images par produit atteint.`, "error");
      return;
    }

    if (formData.images.includes(trimmed)) {
      showToast("Cette image est déjà dans la galerie du produit.", "error");
      return;
    }

    setFormData((prev) => ({
      ...prev,
      images: normalizeProductImages({ images: [...prev.images, trimmed] }),
    }));
    setPendingImageUrl("");
  }

  function handleMoveImage(index: number, delta: -1 | 1) {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= formData.images.length) return;
    setFormData((prev) => {
      const next = [...prev.images];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return { ...prev, images: next };
    });
  }

  function handleMakePrimaryImage(index: number) {
    if (index <= 0 || index >= formData.images.length) return;
    setFormData((prev) => {
      const next = [...prev.images];
      const [selected] = next.splice(index, 1);
      next.unshift(selected);
      return { ...prev, images: next };
    });
  }

  function handleRemoveImage(index: number) {
    setFormData((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.title || !formData.priceMad || isSavingProduct) return;

    if (formData.categorySlugs.length === 0) {
      setCategoryError("Veuillez sélectionner au moins une catégorie / pilier.");
      showToast("Veuillez sélectionner au moins une catégorie.", "error");
      return;
    }

    if (formData.ageRanges.length === 0) {
      setAgeError("Veuillez sélectionner au moins une tranche d'âge.");
      showToast("Veuillez sélectionner au moins une tranche d'âge.", "error");
      return;
    }

    const selectedCategories = formData.categorySlugs
      .map((slug) => categories.find((c) => c.slug === slug))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const primarySlug = formData.categorySlugs[0] || "discipline-gestion-de-soi";
    const primaryCatObj = selectedCategories[0];
    const selectedCategoryIds = selectedCategories
      .map((c) => c.id)
      .filter((idVal) => idVal && !idVal.startsWith("cat-"));

    const skillsArray = formData.skills
      ? formData.skills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const featuresArray = formData.features
      ? formData.features
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const stockQty = Math.max(0, Math.round(Number(formData.stockQuantity || 0)));

    const finalImages = normalizeProductImages({
      images: pendingImageUrl.trim()
        ? [...formData.images, pendingImageUrl.trim()]
        : formData.images,
    });

    const selectedAgeRanges = formData.ageRanges;
    const primaryAgeBracket = selectedAgeRanges[0] || "7 - 10 ans";
    const productId = editingProduct?.id || `prod-custom-${Date.now()}`;

    const productPayload = {
      ...(editingProduct
        ? {
            material: editingProduct.material,
            origin: editingProduct.origin,
            categoryName_ar: editingProduct.categoryName_ar,
          }
        : {}),
      id: productId,
      handle: editingProduct?.handle || productId,
      title: formData.title.trim(),
      title_ar: formData.title_ar.trim() || undefined,
      categorySlug: primarySlug,
      categorySlugs: formData.categorySlugs,
      categoryIds: selectedCategoryIds,
      categoryId: selectedCategoryIds[0] || undefined,
      categoryName: primaryCatObj?.name || primarySlug,
      priceMad: Number(formData.priceMad),
      oldPriceMad: formData.oldPriceMad ? Number(formData.oldPriceMad) : undefined,
      costPrice: formData.costPrice ? Number(formData.costPrice) : 0,
      ageBracket: primaryAgeBracket,
      ageRanges: selectedAgeRanges,
      ageRange: formData.ageRange.trim() || selectedAgeRanges.join(", "),
      skills: skillsArray,
      features: featuresArray,
      sku: formData.sku.trim() || undefined,
      reference: formData.sku.trim() ? `Référence ${formData.sku.trim()}` : undefined,
      images: finalImages,
      description: formData.description.trim(),
      description_ar: formData.description_ar.trim() || undefined,
      inStock: formData.inStock && stockQty > 0,
      isActive: formData.isActive,
      stockQuantity: stockQty,
    };

    setIsSavingProduct(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(productPayload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        const errMsg =
          json?.error || `Erreur serveur (${res.status}) lors de l'enregistrement.`;
        console.error("Failed to save product:", { status: res.status, json });
        showToast(errMsg, "error");
        return;
      }

      const saved: AdminProduct = json?.product || productPayload;
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        const next = exists
          ? prev.map((p) => (p.id === saved.id ? saved : p))
          : [saved, ...prev];
        try {
          localStorage.setItem("teflook_admin_products_v2", JSON.stringify(next));
          window.dispatchEvent(new Event("teflook:products-updated"));
        } catch {}
        return next;
      });
      setModalOpen(false);
      showToast(
        editingProduct
          ? `Le produit "${saved.title}" a été modifié avec succès.`
          : `Nouveau produit "${saved.title}" ajouté au catalogue.`
      );
      await syncProductsFromServer();
      router.refresh();
    } catch (err) {
      console.error("Product save exception:", err);
      showToast(
        err instanceof Error
          ? err.message
          : "Erreur réseau lors de l'enregistrement du produit.",
        "error"
      );
    } finally {
      setIsSavingProduct(false);
    }
  }

  async function toggleProductVisibility(prod: AdminProduct) {
    if (!canEditProducts || savingBatch) return;
    const prevActive = prod.isActive !== false;
    const nextActive = !prevActive;
    setProducts((prev) =>
      prev.map((p) => (p.id === prod.id ? { ...p, isActive: nextActive } : p))
    );
    try {
      const res = await fetch("/api/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: prod.id, isActive: nextActive }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        console.error("Failed to toggle product visibility:", { status: res.status, json });
        setProducts((prev) =>
          prev.map((p) => (p.id === prod.id ? { ...p, isActive: prevActive } : p))
        );
        showToast(json?.error || "Erreur lors de la mise à jour de la visibilité.", "error");
        return;
      }
      const updatedProd: AdminProduct | undefined = json?.product;
      setProducts((prev) => {
        const next = prev.map((p) =>
          p.id === prod.id ? (updatedProd || { ...p, isActive: nextActive }) : p
        );
        try {
          localStorage.setItem("teflook_admin_products_v2", JSON.stringify(next));
          window.dispatchEvent(new Event("teflook:products-updated"));
        } catch {}
        return next;
      });
      showToast(
        nextActive
          ? `"${prod.title}" est maintenant Visible sur la boutique.`
          : `"${prod.title}" est maintenant Masqué.`
      );
      router.refresh();
    } catch (err) {
      console.error("Toggle visibility exception:", err);
      setProducts((prev) =>
        prev.map((p) => (p.id === prod.id ? { ...p, isActive: prevActive } : p))
      );
      showToast("Erreur réseau lors de la mise à jour de la visibilité.", "error");
    }
  }

  async function saveInventoryPatches(targetIds: string[]) {
    if (!canEditProducts || targetIds.length === 0 || savingBatch) return;
    setSavingBatch(true);
    try {
      const updates = targetIds
        .map((id) => {
          const d = draftEdits[id];
          if (!d) return null;
          return {
            id,
            ...(d.priceMad !== undefined ? { priceMad: Number(d.priceMad) } : {}),
            ...(d.oldPriceMad !== undefined
              ? { oldPriceMad: d.oldPriceMad.trim() === "" ? null : Number(d.oldPriceMad) }
              : {}),
            ...(d.stockQuantity !== undefined
              ? { stockQuantity: Math.max(0, Math.round(Number(d.stockQuantity) || 0)) }
              : {}),
            ...(d.sku !== undefined ? { sku: d.sku } : {}),
          };
        })
        .filter(Boolean);

      const res = await fetch("/api/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        console.error("Failed to patch inventory:", { status: res.status, json });
        showToast(json?.error || "Erreur lors de la mise à jour.", "error");
        return;
      }

      const updatedMap = new Map<string, AdminProduct>();
      for (const p of json?.products || []) {
        updatedMap.set(p.id, p);
      }

      setProducts((prev) => {
        const next = prev.map((p) => updatedMap.get(p.id) || p);
        try {
          localStorage.setItem("teflook_admin_products_v2", JSON.stringify(next));
          window.dispatchEvent(new Event("teflook:products-updated"));
        } catch {}
        return next;
      });
      setDraftEdits((prev) => {
        const next = { ...prev };
        for (const id of targetIds) delete next[id];
        return next;
      });
      showToast(`${targetIds.length} produit(s) mis à jour dans Supabase !`);
      await syncProductsFromServer();
      router.refresh();
    } catch (err) {
      console.error("Inventory patch exception:", err);
      showToast("Erreur réseau lors de la mise à jour du stock.", "error");
    } finally {
      setSavingBatch(false);
    }
  }

  async function handleDelete(id: string, title: string) {
    if (window.confirm(`Supprimer définitivement "${title}" ?`)) {
      try {
        const res = await fetch(`/api/products?id=${encodeURIComponent(id)}`, { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json?.error) {
          console.error("Failed to delete product:", { status: res.status, json });
          showToast(json?.error || "Erreur lors de la suppression du produit.", "error");
          return;
        }
        setProducts((prev) => {
          const next = prev.filter((p) => p.id !== id);
          try {
            localStorage.setItem("teflook_admin_products_v2", JSON.stringify(next));
            window.dispatchEvent(new Event("teflook:products-updated"));
          } catch {}
          return next;
        });
        showToast(`Produit "${title}" supprimé avec succès.`);
        await syncProductsFromServer();
        router.refresh();
      } catch (err) {
        console.error("Delete API error:", err);
        showToast("Erreur réseau lors de la suppression du produit.", "error");
      }
    }
  }

  // Clear all products (Fresh database start)
  async function handleConfirmClearAll() {
    try {
      const res = await fetch("/api/products?all=true", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        console.error("Clear all API error:", { status: res.status, json });
        showToast(json?.error || "Erreur lors du vidage du catalogue.", "error");
        return;
      }
      persistAndBroadcastProducts([]);
      setConfirmClearOpen(false);
      showToast("Base de données vidée : tous les produits ont été supprimés.", "success");
      router.refresh();
    } catch (e) {
      console.error("Clear all API error:", e);
      showToast("Erreur réseau lors du vidage du catalogue.", "error");
    }
  }

  // Restore 24 seeded products
  function handleResetToDefaults() {
    requestReset({
      message:
        "Voulez-vous vraiment restaurer les 24 produits officiels de démonstration ? Vos modifications actuelles du catalogue seront remplacées.",
      confirmLabel: "Oui, réinitialiser",
      successMessage: "Paramètres réinitialisés par défaut",
      onConfirm: async () => {
        const res = await fetch("/api/products?reset=true", { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json?.error) {
          throw new Error(
            json?.error || "Erreur lors de la restauration du catalogue."
          );
        }
        if (Array.isArray(json?.products)) {
          persistAndBroadcastProducts(json.products);
        } else {
          await syncProductsFromServer();
        }
        router.refresh();
      },
    });
  }

  const filtered = products.filter((p) => {
    const matchesCat =
      selectedCategory === "all" || doesProductBelongToCategory(p, selectedCategory);
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !query || p.title.toLowerCase().includes(query) || p.description.toLowerCase().includes(query);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white transition-all animate-in fade-in slide-in-from-top-4 ${
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          }`}
        >
          {toast.type === "error" ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="ml-2 hover:opacity-80">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            Catalogue Produits ({products.length})
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Gestion des prix en MAD, téléversement d'images, stocks et synchronisation instantanée avec le site public.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Batch Inventory Save Button */}
          {canEditProducts && Object.keys(draftEdits).length > 0 && (
            <Button
              type="button"
              disabled={savingBatch}
              onClick={() => void saveInventoryPatches(Object.keys(draftEdits))}
              className="gap-2 rounded-xl bg-[#3D998A] hover:bg-[#2E7D70] text-white text-xs sm:text-sm font-bold shadow-md cursor-pointer"
            >
              {savingBatch ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <Save size={15} />
              )}
              Enregistrer le lot ({Object.keys(draftEdits).length})
            </Button>
          )}
          {/* Clear Catalog Button */}
          {canDeleteProducts && products.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmClearOpen(true)}
              className="gap-2 rounded-xl text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700 text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Trash2 size={15} />
              Vider le catalogue
            </Button>
          )}

          {/* Reset / Restore Demo Products */}
          {canEditProducts && (
            <Button
              type="button"
              variant="outline"
              onClick={handleResetToDefaults}
              className="gap-2 rounded-xl text-muted-foreground hover:text-foreground text-xs sm:text-sm font-medium cursor-pointer"
              title="Recharger les produits initiaux"
            >
              <RotateCcw size={14} />
              Restaurer démo
            </Button>
          )}

          {/* Export & Import CSV */}
          <Button
            type="button"
            variant="outline"
            disabled={products.length === 0}
            onClick={handleExportProductsCsv}
            className="gap-2 rounded-xl text-xs sm:text-sm font-medium cursor-pointer"
          >
            <Download size={14} />
            Exporter CSV ({products.length})
          </Button>
          {canEditProducts && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportModalOpen(true)}
              className="gap-2 rounded-xl text-[#2A7B7B] border-[#2A7B7B]/35 hover:bg-[#2A7B7B]/10 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <FileUp size={14} />
              Importer CSV
            </Button>
          )}

          {/* Create Product Button */}
          {canEditProducts && (
            <Button
              onClick={() => openCreateModal(categories[0]?.slug || "discipline-gestion-de-soi")}
              className="gap-2 rounded-lg text-xs sm:text-sm font-semibold"
            >
              <Plus size={16} />
              Ajouter un nouveau produit
            </Button>
          )}
        </div>
      </div>

      {!canEditProducts && <AdminReadOnlyBanner />}

      {/* Supabase Storage & Database Egress Optimizer Utility */}
      {storageScan.checked && storageScan.totalBase64Images > 0 ? (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-extrabold text-foreground">
                Optimisation Egress Supabase : Images Base64 détectées en base
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                <strong>{storageScan.totalBase64Images}</strong> image(s) Base64 (~
                <strong>{storageScan.estimatedBase64Mb} Mo</strong>) sont encore stockées dans{" "}
                <code className="font-mono">public.products</code> /{" "}
                <code className="font-mono">public.categories</code>. Migrez-les en 1 clic vers le bucket{" "}
                <code className="font-mono font-bold">product-images</code> pour réduire votre egress de 95%+.
              </p>
            </div>
          </div>

          {canEditProducts && (
            <Button
              type="button"
              disabled={isMigratingImages}
              onClick={() => void handleMigrateBase64ToStorage()}
              className="shrink-0 bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold text-xs rounded-xl gap-2 cursor-pointer"
            >
              {isMigratingImages ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <Upload size={15} />
              )}
              <span>
                {isMigratingImages
                  ? "Migration Storage en cours..."
                  : "Migrer Base64 → Storage (1 clic)"}
              </span>
            </Button>
          )}
        </div>
      ) : storageScan.checked ? (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 size={14} />
            Stockage Média Optimisé (bucket <code className="font-mono">product-images</code>) · 0 image Base64 en PostgreSQL
          </span>
        </div>
      ) : null}

      {/* Confirmation Modal to Clear All Products */}
      {confirmClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setConfirmClearOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl bg-card border border-border shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="size-10 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">Vider complètement le catalogue ?</h3>
                <p className="text-xs text-muted-foreground">Action irréversible (remise à zéro)</p>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-foreground/80 leading-relaxed">
              Êtes-vous sûr de vouloir supprimer tous les <strong>{products.length} produits</strong> ? La base de
              données sera complètement vidée et le site public affichera immédiatement 0 produit afin que vous puissiez
              repartir à zéro.
            </p>
            <div className="pt-2 flex justify-end gap-2.5">
              <Button type="button" variant="outline" onClick={() => setConfirmClearOpen(false)}>
                Annuler
              </Button>
              <Button
                type="button"
                onClick={handleConfirmClearAll}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Oui, tout supprimer
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Filters & Search */}
      <div className="admin-product-filter flex flex-col sm:flex-row gap-3 p-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            aria-label="Rechercher un produit"
            placeholder="Rechercher un produit?"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-10 pl-10 pr-4 rounded-xl border border-border bg-card text-xs sm:text-sm outline-none focus:border-brand-teal transition-colors"
          />
        </div>

        <select
          aria-label="Filtrer par cat?gorie"
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className="h-10 px-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm font-medium outline-none focus:border-brand-teal transition-colors"
        >
          <option value="all">Toutes les catégories ({products.length})</option>
          {categories.map((c) => {
            const count = products.filter((p) => doesProductBelongToCategory(p, c.slug)).length;
            return (
              <option key={c.slug} value={c.slug}>
                {c.name} ({count})
              </option>
            );
          })}
        </select>
      </div>

      {/* Products Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table role="table" className="admin-responsive-table w-full text-left text-xs sm:text-sm">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-border bg-[#F9F8F6] text-muted-foreground font-bold uppercase tracking-wider text-[11px]">
                <th role="columnheader" className="py-3 px-4">Produit</th>
                <th role="columnheader" className="py-3 px-4">SKU / Catégorie</th>
                <th role="columnheader" className="py-3 px-4">Prix &amp; Comparatif (MAD)</th>
                <th role="columnheader" className="py-3 px-4">Stock (Qté)</th>
                <th role="columnheader" className="py-3 px-4">Visibilité</th>
                <th role="columnheader" className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr role="row">
                  <td role="cell" colSpan={6} className="py-12 text-center text-muted-foreground">
                    <Package size={36} className="mx-auto mb-2 text-muted-foreground/40" />
                    <p className="font-bold text-foreground">Aucun produit dans le catalogue</p>
                    <p className="text-xs mt-1">
                      {searchTerm
                        ? "Aucun résultat ne correspond à votre recherche."
                        : "Cliquez sur 'Ajouter un nouveau produit' pour créer votre premier article."}
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.map((prod) => {
                  const draft = draftEdits[prod.id];
                  const isDirty = Boolean(draft);
                  const currentStock =
                    draft?.stockQuantity !== undefined
                      ? Number(draft.stockQuantity)
                      : prod.stockQuantity ?? (prod.inStock ? 25 : 0);

                  return (
                  <tr role="row" key={prod.id} className={isDirty ? "bg-[#3D998A]/5 transition-colors" : "hover:bg-muted/30 transition-colors"}>
                    <td data-label="Produit" role="cell" className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <div className="relative shrink-0">
                          <img
                            src={prod.images[0] || "/images/teflook-mark.png"}
                            alt={prod.title}
                            className="size-12 rounded-xl object-cover border border-border bg-white"
                          />
                          {prod.images.length > 1 && (
                            <span
                              title={`${prod.images.length} photos`}
                              className="absolute -bottom-1 -right-1 rounded-full bg-[#4b9797] px-1.5 py-0.2 text-[10px] font-bold text-white shadow-xs"
                            >
                              +{prod.images.length - 1}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-foreground line-clamp-1">{prod.title}</p>
                          <span className="text-[11px] text-muted-foreground">
                            {normalizeProductAgeRanges(prod).join(" • ") || "Tous âges"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td data-label="SKU / Catégorie" role="cell" className="py-3 px-4 whitespace-nowrap space-y-1.5">
                      {canEditProducts ? (
                        <input
                          type="text"
                          value={draft?.sku ?? (prod.sku || prod.reference || "")}
                          onChange={(e) =>
                            setDraftEdits((prev) => ({
                              ...prev,
                              [prod.id]: { ...prev[prod.id], sku: e.target.value },
                            }))
                          }
                          placeholder="SKU"
                          className="block w-32 h-7 px-2 rounded-lg border border-border bg-background text-[11px] font-mono"
                        />
                      ) : (
                        <span className="block text-[11px] font-mono text-muted-foreground">
                          {prod.sku || prod.reference || "—"}
                        </span>
                      )}
                      <div className="flex flex-wrap gap-1 max-w-[230px] whitespace-normal">
                        {(() => {
                          const slugs = normalizeProductCategorySlugs(prod);
                          const displaySlugs = slugs.length > 0 ? slugs : [prod.categorySlug];
                          return displaySlugs.map((slug) => {
                            const matchedCat = categories.find(
                              (c) =>
                                c.slug === slug ||
                                resolveChildStoreCategory(c.pillarKey || c.slug || c.name) ===
                                  resolveChildStoreCategory(slug)
                            );
                            const label = matchedCat?.name || prod.categoryName || slug;
                            return (
                              <span
                                key={slug}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-teal/10 text-brand-teal"
                              >
                                <FolderTree size={10} />
                                {label}
                              </span>
                            );
                          });
                        })()}
                      </div>
                    </td>
                    <td data-label="Prix &amp; Comparatif (MAD)" role="cell" className="py-3 px-4 whitespace-nowrap">
                      {canEditProducts ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            value={draft?.priceMad ?? String(prod.priceMad)}
                            onChange={(e) =>
                              setDraftEdits((prev) => ({
                                ...prev,
                                [prod.id]: { ...prev[prod.id], priceMad: e.target.value },
                              }))
                            }
                            title="Prix de vente (MAD)"
                            className="w-20 h-8 px-2 rounded-lg border border-border bg-background text-xs font-bold text-brand-orange"
                          />
                          <input
                            type="number"
                            min="0"
                            placeholder="Barré"
                            value={
                              draft?.oldPriceMad ??
                              (prod.oldPriceMad != null ? String(prod.oldPriceMad) : "")
                            }
                            onChange={(e) =>
                              setDraftEdits((prev) => ({
                                ...prev,
                                [prod.id]: { ...prev[prod.id], oldPriceMad: e.target.value },
                              }))
                            }
                            title="Prix comparatif barré (MAD)"
                            className="w-20 h-8 px-2 rounded-lg border border-border bg-background text-xs text-muted-foreground"
                          />
                        </div>
                      ) : (
                        <div>
                          <span className="font-display font-bold text-brand-orange text-sm sm:text-base">
                            {prod.priceMad} MAD
                          </span>
                          {prod.oldPriceMad && (
                            <span className="ml-2 text-xs text-muted-foreground line-through">
                              {prod.oldPriceMad} MAD
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td data-label="Stock (Qté)" role="cell" className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {canEditProducts && (
                          <input
                            type="number"
                            min="0"
                            value={
                              draft?.stockQuantity ??
                              String(prod.stockQuantity ?? (prod.inStock ? 25 : 0))
                            }
                            onChange={(e) =>
                              setDraftEdits((prev) => ({
                                ...prev,
                                [prod.id]: {
                                  ...prev[prod.id],
                                  stockQuantity: e.target.value,
                                },
                              }))
                            }
                            className="w-16 h-8 px-2 rounded-lg border border-border bg-background text-xs font-bold text-center"
                          />
                        )}
                        {currentStock > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                            <Check size={12} /> {currentStock <= 5 ? `Bas (${currentStock})` : "En stock"}
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold text-rose-600">Rupture</span>
                        )}
                      </div>
                    </td>
                    <td data-label="Visibilité" role="cell" className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!canEditProducts}
                        onClick={() => void toggleProductVisibility(prod)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                          prod.isActive !== false
                            ? "bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25"
                            : "bg-slate-200 text-slate-600 hover:bg-slate-300"
                        }`}
                        title={
                          prod.isActive !== false
                            ? "Cliquer pour masquer ce produit"
                            : "Cliquer pour rendre ce produit visible"
                        }
                      >
                        {prod.isActive !== false ? (
                          <>
                            <Eye size={12} /> Visible
                          </>
                        ) : (
                          <>
                            <EyeOff size={12} /> Masqué
                          </>
                        )}
                      </button>
                    </td>
                    <td data-label="Actions" role="cell" className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {canEditProducts && isDirty && (
                          <button
                            type="button"
                            disabled={savingBatch}
                            onClick={() => void saveInventoryPatches([prod.id])}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#3D998A] text-white text-[11px] font-bold hover:bg-[#2E7D70] cursor-pointer"
                            title="Enregistrer cette ligne"
                          >
                            <Save size={12} />
                            OK
                          </button>
                        )}
                        {canEditProducts && (
                          <button
                            type="button"
                            onClick={() => openEditModal(prod)}
                            className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:text-brand-teal hover:bg-brand-mist/50 transition-colors cursor-pointer"
                            title="Modifier tous les détails"
                          >
                            <Edit2 size={14} />
                          </button>
                        )}
                        {canDeleteProducts && (
                          <button
                            type="button"
                            onClick={() => handleDelete(prod.id, prod.title)}
                            className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                            title="Supprimer"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal with Dual Image Support */}
      {modalOpen && (
        <div
          className={`fixed inset-0 z-50 flex justify-center p-4 overflow-y-auto ${
            arabicKbd?.isOpen ? "items-start pt-6 pb-64" : "items-center"
          }`}
        >
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setModalOpen(false)} />
          <div className="relative z-10 w-full max-w-lg rounded-2xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-border p-5 bg-[#F9F8F6]">
              <h3 className="font-display text-lg font-bold text-foreground">
                {editingProduct ? "Modifier le produit" : isHunterDraft ? "Brouillon produit Hunter" : "Ajouter un nouveau produit"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-foreground mb-1">Titre du produit (FR) *</label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="Ex: Minuteur Visuel Focus & Rituels"
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm outline-none focus:border-brand-teal"
                  />
                </div>
                <div>
                  <label className="block font-bold text-foreground mb-1">Titre du produit (Arabe)</label>
                  <ArabicFieldInput
                    value={formData.title_ar}
                    onChange={(nextVal) => setFormData({ ...formData, title_ar: nextVal })}
                    placeholder="مثال: مؤقت بصري للتركيز"
                    className="w-full h-10 rounded-xl border border-border bg-background text-sm outline-none focus:border-brand-teal"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-foreground mb-1">Prix de vente (MAD) *</label>
                  <input
                    type="number"
                    required
                    value={formData.priceMad}
                    onChange={(e) => setFormData({ ...formData, priceMad: e.target.value })}
                    placeholder="199"
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm outline-none focus:border-brand-teal"
                  />
                </div>
                <div>
                  <label className="block font-bold text-foreground mb-1">Ancien Prix barré (MAD)</label>
                  <input
                    type="number"
                    value={formData.oldPriceMad}
                    onChange={(e) => setFormData({ ...formData, oldPriceMad: e.target.value })}
                    placeholder="249"
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm outline-none focus:border-brand-teal"
                  />
                </div>
              </div>

              {/* Multi-Select Pillars / Categories Checkboxes */}
              <div className="rounded-xl border border-border p-3.5 bg-muted/15 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <label className="font-bold text-foreground">
                      Catégories d&apos;éveil / ركائز التطور *
                    </label>
                    <span className="inline-flex items-center rounded-full bg-brand-teal/10 px-2.5 py-0.5 text-[10px] font-bold text-brand-teal">
                      {formData.categorySlugs.length} catégorie
                      {formData.categorySlugs.length > 1 ? "s" : ""} sélectionnée
                      {formData.categorySlugs.length > 1 ? "s" : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryError(null);
                        setFormData((prev) => ({
                          ...prev,
                          categorySlugs: categories.map((c) => c.slug),
                        }));
                      }}
                      className="text-brand-teal hover:underline cursor-pointer"
                    >
                      Tout sélectionner
                    </button>
                    <span className="text-border">•</span>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryError(null);
                        setFormData((prev) => ({
                          ...prev,
                          categorySlugs: [],
                        }));
                      }}
                      className="text-muted-foreground hover:text-foreground hover:underline cursor-pointer"
                    >
                      Effacer
                    </button>
                  </div>
                </div>

                <div
                  role="group"
                  aria-label="Catégories d'éveil du produit"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                >
                  {categories.map((c) => {
                    const checked = formData.categorySlugs.includes(c.slug);
                    return (
                      <button
                        key={c.slug}
                        type="button"
                        onClick={() => toggleCategorySlug(c.slug)}
                        aria-pressed={checked}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                          checked
                            ? "border-[#2A7B7B] bg-[#2A7B7B]/10 text-[#1A3C34] shadow-2xs"
                            : "border-border bg-background text-muted-foreground hover:border-[#2A7B7B]/40 hover:text-foreground"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition ${
                              checked
                                ? "border-[#2A7B7B] bg-[#2A7B7B] text-white"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {checked && <Check size={11} strokeWidth={3} />}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold leading-tight text-foreground">
                              {c.name}
                            </p>
                            {c.subtitle && (
                              <p className="truncate text-[10px] font-medium text-muted-foreground mt-0.5">
                                {c.subtitle}
                              </p>
                            )}
                          </div>
                        </div>
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: c.badgeColor || "#2A7B7B" }}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>

                {categoryError && (
                  <p className="text-[11px] font-semibold text-rose-600">{categoryError}</p>
                )}
              </div>

              {/* Multi-Select Age Brackets Pill Checkboxes */}
              <div className="rounded-xl border border-border p-3.5 bg-muted/15 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-foreground">
                    Tranches d&apos;âge / الفئات العمرية *
                  </label>
                  <span className="text-[10px] font-semibold text-[#4b9797]">
                    Sélection multiple ({formData.ageRanges.length} sélectionnée{formData.ageRanges.length > 1 ? "s" : ""})
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Tranches d'âge"
                  className="flex flex-wrap gap-2"
                >
                  {PRODUCT_AGE_BRACKETS.map((bracket) => {
                    const isSelected = formData.ageRanges.includes(bracket);
                    return (
                      <button
                        key={bracket}
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        onClick={() => toggleAgeBracket(bracket)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                          isSelected
                            ? "bg-[#4b9797] text-white border-[#4b9797] shadow-xs"
                            : "bg-white text-[#1A3C34] border-slate-200 hover:border-[#4b9797]"
                        }`}
                      >
                        {isSelected && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                        <span>{bracket}</span>
                      </button>
                    );
                  })}
                </div>

                {ageError && (
                  <p className="text-[11px] font-bold text-rose-600">{ageError}</p>
                )}
              </div>

              {/* Extended Specifications (Âge recommandé, Compétences développées, SKU) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl border border-border/80 bg-muted/15">
                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Âge recommandé
                  </label>
                  <input
                    type="text"
                    value={formData.ageRange}
                    onChange={(e) => setFormData({ ...formData, ageRange: e.target.value })}
                    placeholder="Ex: 6 à 9 ans, 9 ans et +"
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs outline-none focus:border-brand-teal"
                  />
                  <span className="text-[10px] text-muted-foreground mt-0.5 block">Affiché sur l'onglet Détails</span>
                </div>

                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Compétence développée
                  </label>
                  <input
                    type="text"
                    value={formData.skills}
                    onChange={(e) => setFormData({ ...formData, skills: e.target.value })}
                    placeholder="Concentration, Créativité..."
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs outline-none focus:border-brand-teal"
                  />
                  <span className="text-[10px] text-muted-foreground mt-0.5 block">Séparées par une virgule</span>
                </div>

                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Référence / SKU
                  </label>
                  <input
                    type="text"
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                    placeholder="Ex: 67907 ou REF-67907"
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs outline-none focus:border-brand-teal"
                  />
                  <span className="text-[10px] text-muted-foreground mt-0.5 block">Code référence produit</span>
                </div>
              </div>

              {/* MULTI-IMAGE PRODUCT GALLERY MANAGER (Upload + URL + Reorder/Remove) */}
              <div className="rounded-xl border border-border p-3.5 bg-muted/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-foreground flex items-center gap-1.5">
                    <ImageIcon size={14} className="text-brand-teal" />
                    Images du produit ({formData.images.length}/{MAX_PRODUCT_IMAGES})
                  </label>
                  {/* Mode Selector Tabs */}
                  <div className="flex items-center bg-background border border-border rounded-lg p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setImageInputTab("upload")}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        imageInputTab === "upload"
                          ? "bg-brand-teal text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Upload size={12} />
                      Téléverser
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageInputTab("url")}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        imageInputTab === "url"
                          ? "bg-brand-teal text-white shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <LinkIcon size={12} />
                      Ajouter URL
                    </button>
                  </div>
                </div>

                {/* Option A: Multi-File Upload Picker */}
                {imageInputTab === "upload" && (
                  <div className="space-y-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      multiple
                      accept="image/*"
                      onChange={handleFileUpload}
                      disabled={isUploading || formData.images.length >= MAX_PRODUCT_IMAGES}
                      className="hidden"
                      id="productImageFile"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isUploading && formData.images.length < MAX_PRODUCT_IMAGES) {
                          setIsDraggingImages(true);
                        }
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsDraggingImages(false);
                      }}
                      onDrop={handleImageDrop}
                      disabled={isUploading || formData.images.length >= MAX_PRODUCT_IMAGES}
                      className={`w-full border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                        isDraggingImages
                          ? "border-brand-teal bg-brand-teal/5"
                          : "border-border hover:border-brand-teal bg-background"
                      }`}
                    >
                      {isUploading ? (
                        <div className="flex flex-col items-center justify-center gap-2 py-1">
                          <LoaderCircle size={22} className="animate-spin text-brand-teal" />
                          <span className="text-xs font-semibold text-muted-foreground">
                            {uploadStatusText}
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1 py-0.5">
                          <Upload size={20} className="text-brand-teal" />
                          <span className="text-xs font-bold text-foreground">
                            {formData.images.length >= MAX_PRODUCT_IMAGES
                              ? `Limite de ${MAX_PRODUCT_IMAGES} images atteinte`
                              : isDraggingImages
                                ? "Déposez vos images ici"
                                : "Cliquez ou glissez-déposez une ou plusieurs images"}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            Conversion automatique WebP (max 1200px, max {MAX_PRODUCT_IMAGES} images)
                          </span>
                        </div>
                      )}
                    </button>
                  </div>
                )}

                {/* Option B: Add Image URL Input */}
                {imageInputTab === "url" && (
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={pendingImageUrl}
                      onChange={(e) => setPendingImageUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddImageUrl();
                        }
                      }}
                      placeholder="https://images.unsplash.com/... ou /uploads/..."
                      disabled={formData.images.length >= MAX_PRODUCT_IMAGES}
                      className="flex-1 h-10 px-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal disabled:opacity-50"
                    />
                    <Button
                      type="button"
                      onClick={handleAddImageUrl}
                      disabled={
                        !pendingImageUrl.trim() ||
                        formData.images.length >= MAX_PRODUCT_IMAGES
                      }
                      className="h-10 px-3.5 rounded-xl bg-brand-teal hover:bg-brand-teal/90 text-white text-xs font-bold cursor-pointer shrink-0"
                    >
                      <Plus size={14} className="mr-1" />
                      Ajouter
                    </Button>
                  </div>
                )}

                {/* Multi-Image Gallery Grid with Reorder & Remove */}
                {formData.images.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {formData.images.map((imgUrl, idx) => (
                        <div
                          key={`${imgUrl}-${idx}`}
                          className={`group relative rounded-xl border p-1.5 bg-background transition-all ${
                            idx === 0
                              ? "border-[#4b9797] ring-1 ring-[#4b9797]/25"
                              : "border-border"
                          }`}
                        >
                          <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-white border border-border/60">
                            <img
                              src={imgUrl}
                              alt={`Image ${idx + 1}`}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = "/images/teflook-mark.png";
                              }}
                            />
                            <span
                              className={`absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-xs ${
                                idx === 0
                                  ? "bg-[#4b9797] text-white"
                                  : "bg-black/65 text-white"
                              }`}
                            >
                              {idx === 0 ? "Principale" : `#${idx + 1}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveImage(idx)}
                              className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-white/90 text-rose-600 hover:bg-rose-600 hover:text-white border border-rose-200 shadow-xs transition-colors cursor-pointer"
                              title="Supprimer cette image"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>

                          {/* Reorder & Promote Controls */}
                          <div className="mt-1.5 flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleMoveImage(idx, -1)}
                                disabled={idx === 0}
                                className="grid size-6 place-items-center rounded-md border border-border bg-muted/40 text-foreground hover:bg-brand-teal/15 hover:text-brand-teal disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                title="Déplacer à gauche"
                              >
                                <ArrowLeft size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveImage(idx, 1)}
                                disabled={idx === formData.images.length - 1}
                                className="grid size-6 place-items-center rounded-md border border-border bg-muted/40 text-foreground hover:bg-brand-teal/15 hover:text-brand-teal disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                title="Déplacer à droite"
                              >
                                <ArrowRight size={12} />
                              </button>
                            </div>

                            {idx > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleMakePrimaryImage(idx)}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-[#4b9797] hover:bg-[#4b9797]/10 transition-colors cursor-pointer"
                                title="Définir comme image principale"
                              >
                                <Star size={11} />
                                <span>Principale</span>
                              </button>
                            ) : (
                              <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-0.5 pr-1">
                                <Check size={11} /> Couverture
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      La première image (« Principale ») s'affiche sur les cartes boutique. Utilisez les flèches pour réorganiser l'ordre de la galerie.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-foreground">Description détaillée &amp; sections</label>
                  <span className="text-[10px] text-muted-foreground">Supporte sous-titres (C&apos;est quoi ?, etc.) et puces</span>
                </div>
                <textarea
                  rows={5}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder={`C'est quoi ?\nUn outil visuel pédagogique pour apaiser les transitions du quotidien...\n\nCe que votre enfant y gagne :\n• Autonomie dans ses routines\n• Meilleure gestion du temps sans stress`}
                  className="w-full p-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal resize-y leading-relaxed font-sans"
                />
              </div>

              <div>
                <label className="block font-bold text-foreground mb-1">
                  Description détaillée (Arabe)
                </label>
                <ArabicFieldTextarea
                  rows={3}
                  value={formData.description_ar}
                  onChange={(nextVal) =>
                    setFormData({ ...formData, description_ar: nextVal })
                  }
                  placeholder="أدخل وصف المنتج باللغة العربية..."
                  className="w-full py-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal resize-y leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Points forts / Caractéristiques (séparés par virgule)
                  </label>
                  <input
                    type="text"
                    value={formData.features}
                    onChange={(e) => setFormData({ ...formData, features: e.target.value })}
                    placeholder="Bois naturel, Sans écran, Certifié CE..."
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-brand-teal"
                  />
                </div>
                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Quantité en stock
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.stockQuantity}
                    onChange={(e) => {
                      const qty = e.target.value;
                      setFormData({
                        ...formData,
                        stockQuantity: qty,
                        inStock: Number(qty) > 0,
                      });
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs font-bold outline-none focus:border-brand-teal"
                  />
                </div>
                <div>
                  <label className="block font-bold text-foreground mb-1">
                    Coût d&apos;achat unitaire / COGS (MAD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.costPrice}
                    onChange={(e) => setFormData({ ...formData, costPrice: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background text-xs font-bold outline-none focus:border-brand-teal"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label htmlFor="inStockCheck" className="inline-flex items-center gap-2 font-bold text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    id="inStockCheck"
                    checked={formData.inStock}
                    onChange={(e) => setFormData({ ...formData, inStock: e.target.checked })}
                    className="rounded text-brand-teal focus:ring-brand-teal size-4 cursor-pointer"
                  />
                  Produit en stock (prêt à être commandé en COD)
                </label>

                <label htmlFor="isActiveCheck" className="inline-flex items-center gap-2 font-bold text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    id="isActiveCheck"
                    checked={formData.isActive}
                    onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                    className="rounded text-brand-teal focus:ring-brand-teal size-4 cursor-pointer"
                  />
                  Visible sur la boutique (décocher pour masquer)
                </label>
              </div>

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={isUploading || isSavingProduct}
                  className="bg-brand-orange text-white hover:bg-brand-orange/90 font-bold cursor-pointer"
                >
                  {isUploading
                    ? "Téléversement..."
                    : isSavingProduct
                    ? "Enregistrement..."
                    : "Enregistrer le produit"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DataImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        lockedEntity="products"
        onImported={(summary) => {
          void syncProductsFromServer();
          showToast(
            `Catalogue : ${summary.insertedCount} ajouté(s), ${summary.updatedCount} mis à jour.`
          );
        }}
      />
    </div>
  );
}
