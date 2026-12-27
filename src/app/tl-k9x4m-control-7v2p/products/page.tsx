"use client";

import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ADMIN_PRODUCTS_PATH } from "@/lib/admin-config";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Ellipsis,
  ExternalLink,
  FileText,
  Eye,
  EyeOff,
  FileUp,
  Image as ImageIcon,
  Link as LinkIcon,
  LoaderCircle,
  Package,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Video,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ProductImage,
  ProductSection,
  ProductToggle,
  productActionClass,
  productInputClass,
  productPrimaryActionClass,
} from "@/components/admin/AdminProductLayout";
import type { UpsellOffer } from "@/lib/upsells";
import {
  DEFAULT_PILLAR_CATEGORIES,
  PRODUCT_AGE_BRACKETS,
  getAdminCategories,
  getAdminProducts,
  normalizeProductAgeRanges,
  normalizeProductCategorySlugs,
  type AdminProduct,
} from "@/lib/cod-service";
import {
  getProductCardCoverImage,
  getProductGalleryMedia,
  isProductImageUrl,
  isProductVideoMime,
  isProductVideoUrl,
  MAX_PRODUCT_MEDIA,
  parseProductMediaItem,
  PRODUCT_VIDEO_MAX_BYTES,
  type ProductMediaItem,
} from "@/lib/product-media";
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
import { compressProductImageToR2WebP } from "@/lib/compress-image";
import {
  createEmptyProductPageContent,
  normalizeProductPageContent,
  type ProductPageContent,
} from "@/lib/product-page-content";
import { ProductContentEditor } from "@/components/admin/ProductContentEditor";
import { ProductDtcContentEditor } from "@/components/admin/ProductDtcContentEditor";

type HunterDraft = { title: string; cost: number; image: string; description: string };

const decimalFormatter = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 });
const formatMad = (amount: number) => decimalFormatter.format(amount) + " MAD";
const menuActionClass = "flex min-h-10 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";
const imageActionClass = "grid min-h-10 place-items-center bg-card text-muted-foreground hover:bg-muted focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring disabled:text-muted-foreground/40";
const priceFields = [
  { key: "priceMad", label: "Prix", required: true },
  { key: "oldPriceMad", label: "Prix comparé", required: false },
  { key: "costPrice", label: "Coût", required: false },
] as const;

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
      badgeColor?: string;
      pillarKey?: string;
    }[]
  >([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [inventoryMode, setInventoryMode] = useState(false);
  const [offers, setOffers] = useState<UpsellOffer[]>([]);
  const catalogHeadingRef = useRef<HTMLHeadingElement>(null);
  const editorHeadingRef = useRef<HTMLHeadingElement>(null);
  const editorTriggerRef = useRef<HTMLElement | null>(null);

  // Editor and dialogs
  const [editorOpen, setEditorOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminProduct | null>(null);
  const [isHunterDraft, setIsHunterDraft] = useState(false);

  useEffect(() => {
    if (editorOpen) {
      editorHeadingRef.current?.focus({ preventScroll: true });
      editorHeadingRef.current?.scrollIntoView({ block: "start" });
    } else if (editorTriggerRef.current) {
      const trigger = editorTriggerRef.current;
      editorTriggerRef.current = null;
      (trigger.isConnected ? trigger : catalogHeadingRef.current)?.focus();
    }
  }, [editorOpen]);

  const editingProductId = editingProduct?.id;
  useEffect(() => {
    if (!editorOpen || !editingProductId) return;
    const controller = new AbortController();

    async function loadOffers() {
      try {
        const response = await fetch("/api/upsells?includeInactive=true", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) {
          setOffers(Array.isArray(data.offers) ? data.offers : []);
        }
      } catch (error) {
        if (!controller.signal.aborted) console.warn("Unable to load product offers:", error);
      }
    }

    void loadOffers();
    return () => controller.abort();
  }, [editingProductId, editorOpen]);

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
    ageRanges: [TEFLOOK_TARGET_AGE.fr] as string[],
    ageRange: "",
    skills: "",
    features: "",
    sku: "",
    media: [] as ProductMediaItem[],
    description: "",
    description_ar: "",
    inStock: true,
    isActive: true,
    showStockBadge: false,
    whatsappOrderEnabled: true,
    stockQuantity: "25",
  });
  const [pageContent, setPageContent] = useState<ProductPageContent>(
    createEmptyProductPageContent
  );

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
  const [mediaUrlType, setMediaUrlType] = useState<ProductMediaItem["type"]>("image");
  const [pendingImageUrl, setPendingImageUrl] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isDraggingImages, setIsDraggingImages] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  const persistAndBroadcastProducts = useCallback((nextProducts: AdminProduct[]) => {
    setProducts(nextProducts);
    try {
      localStorage.setItem("teflook_admin_products_v2", JSON.stringify(nextProducts));
      window.dispatchEvent(new Event("teflook:products-updated"));
    } catch {}
  }, []);

  const syncProductsFromServer = useCallback(async () => {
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
  }, [persistAndBroadcastProducts]);

  function mapAdminCategoryList(
    cats: {
      id: string;
      slug: string;
      name: string;
      badgeColor?: string;
      pillarKey?: string;
    }[]
  ) {
    const base = cats.length > 0 ? cats : DEFAULT_PILLAR_CATEGORIES;
    return base.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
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

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setProducts(getAdminProducts());
      setCategories(mapAdminCategoryList(getAdminCategories()));
      void syncProductsFromServer();
    });

    void fetchStorefrontCategories({ fresh: true }).then((cats) => {
      if (active && cats.length > 0) {
        setCategories(mapAdminCategoryList(cats));
      }
    });
    return () => { active = false; };
  }, [syncProductsFromServer]);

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

  const openCreateEditor = useCallback((categorySlug: string, draft?: HunterDraft) => {
    setEditingProduct(null);
    setIsHunterDraft(Boolean(draft));
    setFormData({
      title: draft?.title || "",
      title_ar: "",
      priceMad: "",
      oldPriceMad: "",
      costPrice: String(draft?.cost ?? 0),
      categorySlugs: draft ? [] : [categorySlug],
      ageRanges: draft ? [] : [TEFLOOK_TARGET_AGE.fr],
      ageRange: "",
      skills: "",
      features: "",
      sku: "",
      media: getProductGalleryMedia({ images: draft?.image ? [draft.image] : [] }),
      description: draft?.description || "",
      description_ar: "",
      inStock: !draft,
      isActive: !draft,
      showStockBadge: false,
      whatsappOrderEnabled: true,
      stockQuantity: draft ? "0" : "25",
    });
    setPageContent(createEmptyProductPageContent());
    setAgeError(null);
    setCategoryError(null);
    setPendingImageUrl("");
    setImageInputTab("upload");
    setMediaUrlType("image");
    setEditorOpen(true);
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
        if (!controller.signal.aborted) openCreateEditor("", data);
      } catch (error) {
        if (!controller.signal.aborted) {
          setToast({ message: error instanceof Error ? error.message : "Impossible de préparer le brouillon Hunter.", type: "error" });
        }
      }
    }

    void loadHunterDraft();
    return () => controller.abort();
  }, [canEditProducts, openCreateEditor]);

  function startCreate(event: React.MouseEvent<HTMLButtonElement>) {
    editorTriggerRef.current = event.currentTarget;
    openCreateEditor(categories[0]?.slug || "discipline-gestion-de-soi");
  }

  function closeEditor() {
    if (isUploading) return;
    arabicKbd?.closeKeyboard();
    setEditorOpen(false);
  }

  function openEditor(prod: AdminProduct, trigger: HTMLButtonElement) {
    editorTriggerRef.current = trigger;
    setIsHunterDraft(false);
    setEditingProduct(prod);
    const existingMedia = getProductGalleryMedia(prod);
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
      oldPriceMad: prod.oldPriceMad != null ? String(prod.oldPriceMad) : "",
      costPrice: prod.costPrice != null ? String(prod.costPrice) : "0",
      categorySlugs:
        resolvedSlugs.length > 0
          ? resolvedSlugs
          : [categories[0]?.slug || "discipline-gestion-de-soi"],
      ageRanges: existingAgeRanges.length > 0 ? existingAgeRanges : [TEFLOOK_TARGET_AGE.fr],
      ageRange: prod.ageRange || existingAgeRanges.join(", "),
      skills: Array.isArray(prod.skills) ? prod.skills.join(", ") : "",
      features: Array.isArray(prod.features) ? prod.features.join(", ") : "",
      sku: prod.sku || prod.reference || "",
      media: existingMedia,
      description: prod.description || "",
      description_ar: prod.description_ar || "",
      inStock: prod.inStock,
      isActive: prod.isActive !== false,
      showStockBadge: Boolean(prod.showStockBadge),
      whatsappOrderEnabled: prod.whatsappOrderEnabled !== false,
      stockQuantity: String(
        prod.stockQuantity != null ? prod.stockQuantity : prod.inStock ? 25 : 0
      ),
    });
    setPageContent(
      normalizeProductPageContent(prod.pageContent ?? prod.page_content)
    );
    setAgeError(null);
    setCategoryError(null);
    setPendingImageUrl("");
    setImageInputTab("upload");
    setMediaUrlType("image");
    setEditorOpen(true);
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
      if (bracket === TEFLOOK_TARGET_AGE.fr || bracket === "Tous âges") {
        return {
          ...prev,
          ageRanges: exists ? [] : [bracket],
        };
      }
      const withoutAll = prev.ageRanges.filter((a) => a !== TEFLOOK_TARGET_AGE.fr && a !== "Tous âges");
      const next = exists
        ? withoutAll.filter((a) => a !== bracket)
        : [...withoutAll, bracket];
      return { ...prev, ageRanges: next };
    });
  }

  async function uploadMediaFiles(files: File[]) {
    if (isUploading || files.length === 0) return;
    const remainingSlots = MAX_PRODUCT_MEDIA - formData.media.length;
    if (remainingSlots <= 0) return;

    setIsUploading(true);
    try {
      const results = await Promise.allSettled(files.slice(0, remainingSlots).map(async (file) => {
        const isVideo = isProductVideoMime(file.type);
        if (!isVideo && !file.type.startsWith("image/")) {
          throw new Error(`${file.name} · Choisissez une photo ou une vidéo MP4/WebM.`);
        }
        if (isVideo && file.size > PRODUCT_VIDEO_MAX_BYTES) {
          throw new Error(`${file.name} · La vidéo dépasse 20 Mo.`);
        }

        const uploadData = new FormData();
        uploadData.append("file", isVideo ? file : await compressProductImageToR2WebP(file));
        const endpoint = isVideo ? "/api/upload?media=video" : "/api/upload?folder=products&target=r2";
        const response = await adminFetch(endpoint, { method: "POST", body: uploadData });
        const json = await response.json().catch(() => null);
        const item = parseProductMediaItem({ type: isVideo ? "video" : "image", url: json?.url, position: 0 });
        if (!response.ok || !item) {
          throw new Error(json?.error || `Échec de l’envoi de ${file.name}.`);
        }
        return item;
      }));

      const uploaded = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      setFormData((prev) => ({
        ...prev,
        media: [...prev.media, ...uploaded].map((item, position) => ({ ...item, position })),
      }));

      const failure = results.find((result) => result.status === "rejected");
      if (failure) {
        showToast(failure.reason instanceof Error ? failure.reason.message : "Impossible d’envoyer un média.", "error");
      } else {
        showToast(files.length > remainingSlots
          ? `${uploaded.length} média(s) ajouté(s). Limite de ${MAX_PRODUCT_MEDIA} atteinte.`
          : `${uploaded.length} média(s) ajouté(s).`);
      }
    } finally {
      setIsUploading(false);
    }
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    await uploadMediaFiles(files);
  }

  async function handleMediaDrop(event: React.DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingImages(false);
    await uploadMediaFiles(Array.from(event.dataTransfer.files || []));
  }

  function galleryWithPendingUrl() {
    const url = pendingImageUrl.trim();
    if (!url) return formData.media;
    if (formData.media.length >= MAX_PRODUCT_MEDIA) {
      showToast(`Maximum ${MAX_PRODUCT_MEDIA} médias par produit.`, "error");
      return;
    }
    if (mediaUrlType === "video" && !isProductVideoUrl(url)) {
      showToast("Saisissez une URL HTTPS directe vers un fichier MP4 ou WebM.", "error");
      return;
    }
    if (mediaUrlType === "image" && (!isProductImageUrl(url) || !/^(?:https:\/\/|\/)/i.test(url))) {
      showToast("Saisissez une URL HTTPS de photo ou un chemin local.", "error");
      return;
    }
    if (formData.media.some((item) => item.url === url)) {
      showToast("Ce média est déjà dans la galerie.", "error");
      return;
    }
    return [...formData.media, { type: mediaUrlType, url, position: formData.media.length } satisfies ProductMediaItem];
  }

  function handleAddMediaUrl() {
    const media = galleryWithPendingUrl();
    if (!media) return;
    setFormData((prev) => ({ ...prev, media }));
    setPendingImageUrl("");
  }

  function handleMoveMedia(index: number, delta: -1 | 1) {
    const targetIndex = index + delta;
    setFormData((prev) => {
      if (targetIndex < 0 || targetIndex >= prev.media.length) return prev;
      const next = [...prev.media];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return { ...prev, media: next.map((item, position) => ({ ...item, position })) };
    });
  }

  function handleRemoveMedia(index: number) {
    setFormData((prev) => ({
      ...prev,
      media: prev.media.filter((_, i) => i !== index).map((item, position) => ({ ...item, position })),
    }));
  }

  function handlePosterChange(index: number, posterUrl: string) {
    setFormData((prev) => ({
      ...prev,
      media: prev.media.map((item, i) => i === index && item.type === "video" ? { ...item, posterUrl } : item),
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEditProducts || !formData.title || !formData.priceMad || isSavingProduct || isUploading) return;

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

    const finalMedia = galleryWithPendingUrl();
    if (!finalMedia) return;
    const invalidPoster = finalMedia.some((item) => item.type === "video" && !parseProductMediaItem(item));
    if (invalidPoster) {
      showToast("Vérifiez l’URL du poster vidéo. Ce champ est facultatif.", "error");
      return;
    }

    const selectedAgeRanges = formData.ageRanges;
    const primaryAgeBracket = selectedAgeRanges[0] || TEFLOOK_TARGET_AGE.fr;
    const productId = editingProduct?.id || `prod-custom-${Date.now()}`;

    const productPayload = {
      ...(editingProduct
        ? {
            variants: editingProduct.variants,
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
      reference:
        editingProduct && formData.sku === (editingProduct.sku || editingProduct.reference || "")
          ? editingProduct.reference
          : formData.sku.trim() ? `Référence ${formData.sku.trim()}` : undefined,
      media: finalMedia,
      description: formData.description.trim(),
      description_ar: formData.description_ar.trim() || undefined,
      inStock: formData.inStock && stockQty > 0,
      isActive: formData.isActive,
      showStockBadge: formData.showStockBadge,
      whatsappOrderEnabled: formData.whatsappOrderEnabled,
      stockQuantity: stockQty,
      pageContent,
    };

    setIsSavingProduct(true);
    try {
      const res = await adminFetch("/api/products", {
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
      closeEditor();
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
      const res = await adminFetch("/api/products", {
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

      const res = await adminFetch("/api/products", {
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
      showToast(`${targetIds.length} produit(s) mis à jour !`);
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
        const res = await adminFetch(`/api/products?id=${encodeURIComponent(id)}`, { method: "DELETE" });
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
        if (editingProduct?.id === id) closeEditor();
        setDraftEdits((previous) => {
          const next = { ...previous };
          delete next[id];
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
      const res = await adminFetch("/api/products?all=true", { method: "DELETE" });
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
        const res = await adminFetch("/api/products?reset=true", { method: "DELETE" });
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

  const draftIds = Object.keys(draftEdits);
  const sellingPrice = Number(formData.priceMad);
  const margin = formData.priceMad === "" ? null : sellingPrice - Number(formData.costPrice);
  const relatedOffers = editingProductId
    ? offers.filter((offer) =>
      offer.offered_product_id === editingProductId || offer.trigger_product_ids?.includes(editingProductId)
    )
    : [];
  const saveLabel = isUploading ? "Téléversement…" : isSavingProduct ? "Enregistrement…" : "Enregistrer";

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white transition-all animate-in fade-in slide-in-from-top-4 ${
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          }`}
        >
          {toast.type === "error" ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toast.message}</span>
          <button type="button" aria-label="Fermer la notification" onClick={() => setToast(null)} className="ml-2 hover:opacity-80">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <div hidden={editorOpen} className="space-y-5 pb-12 md:pb-0">

        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 tabIndex={-1} ref={catalogHeadingRef}>Catalogue</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {products.length} produit{products.length === 1 ? "" : "s"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link href={ADMIN_PRODUCTS_PATH + "/builder"} className={productActionClass}>
              <FileText size={16} /> Product Page Builder
            </Link>
            {canEditProducts && (
              <button
                type="button"
                aria-pressed={inventoryMode}
                onClick={() => setInventoryMode(!inventoryMode)}
                className={productActionClass + (inventoryMode ? " bg-muted font-semibold" : "")}
              >
                <Package size={16} /> Stock
              </button>
            )}

            <details className="group relative">
              <summary className={productActionClass + " cursor-pointer list-none [&::-webkit-details-marker]:hidden"}>
                <Ellipsis size={18} /> <span className="sr-only sm:not-sr-only">Actions</span>
              </summary>
              <div className="absolute right-0 z-20 mt-2 w-52 space-y-1 rounded-xl border border-border bg-card p-1.5 shadow-lg">
                <button type="button" disabled={products.length === 0} onClick={handleExportProductsCsv} className={menuActionClass}>
                  <Download size={16} /> Exporter CSV
                </button>
                {canEditProducts && (
                  <>
                    <button type="button" onClick={() => setImportModalOpen(true)} className={menuActionClass}>
                      <FileUp size={16} /> Importer CSV
                    </button>
                    <button type="button" onClick={handleResetToDefaults} className={menuActionClass}>
                      <RotateCcw size={16} /> Restaurer la démo
                    </button>
                  </>
                )}
                {canDeleteProducts && products.length > 0 && (
                  <button type="button" onClick={() => setConfirmClearOpen(true)} className={menuActionClass + " text-destructive"}>
                    <Trash2 size={16} /> Vider le catalogue
                  </button>
                )}
              </div>
            </details>

            {canEditProducts && (
              <button type="button" onClick={startCreate} className={productPrimaryActionClass + " hidden md:inline-flex"}>
                <Plus size={18} /> Ajouter
              </button>
            )}
          </div>
        </header>

        {!canEditProducts && <AdminReadOnlyBanner />}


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
                  <h3 className="font-bold text-base text-foreground">Vider le catalogue ?</h3>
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

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                aria-label="Rechercher un produit"
                placeholder="Rechercher un produit"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className={productInputClass + " h-11 bg-card pl-10"}
              />
            </div>
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="product-filters"
              onClick={() => setFiltersOpen(!filtersOpen)}
              className={productActionClass}
            >
              <SlidersHorizontal size={17} />
              Filtrer
              {selectedCategory !== "all" && <span className="sr-only">, filtre actif</span>}
            </button>
          </div>
          <div id="product-filters" hidden={!filtersOpen} className="rounded-xl border border-border bg-card p-3">
            <label htmlFor="product-category-filter" className="mb-1.5 block text-sm font-medium">Collection / Pilier</label>
            <select
              id="product-category-filter"
              value={selectedCategory}
              onChange={(event) => setSelectedCategory(event.target.value)}
              className={productInputClass + " h-11 md:max-w-sm"}
            >
              <option value="all">Toutes les collections</option>
              {categories.map((category) => (
                <option key={category.slug} value={category.slug}>{category.name}</option>
              ))}
            </select>
          </div>
          {selectedCategory !== "all" && (
            <button type="button" onClick={() => setSelectedCategory("all")} className={productActionClass}>
              {categories.find((category) => category.slug === selectedCategory)?.name || selectedCategory}
              <X size={15} aria-hidden="true" />
              <span className="sr-only">Retirer le filtre</span>
            </button>
          )}
        </div>

        {canEditProducts && draftIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
            <p className="text-sm text-muted-foreground">{draftIds.length} produit(s) à enregistrer</p>
            <button type="button" disabled={savingBatch} onClick={() => void saveInventoryPatches(draftIds)} className={productPrimaryActionClass}>
              {savingBatch ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
              Enregistrer le lot
            </button>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-border bg-card px-4 py-12 text-center">
            <Package size={30} className="mx-auto mb-3 text-muted-foreground" aria-hidden="true" />
            <p className="font-semibold">Aucun produit</p>
            {(searchTerm || selectedCategory !== "all") && (
              <p className="mt-1 text-sm text-muted-foreground">Essayez une autre recherche ou collection.</p>
            )}
          </div>
        ) : inventoryMode && canEditProducts ? (
          <ul className="space-y-3">
            {filtered.map((prod) => {
              const draft = draftEdits[prod.id];
              const currentStock = Number(draft?.stockQuantity ?? prod.stockQuantity ?? (prod.inStock ? 25 : 0));
              const fields = [
                { key: "sku", label: "Référence / SKU", value: prod.sku || prod.reference || "" },
                { key: "priceMad", label: "Prix (MAD)", value: String(prod.priceMad) },
                { key: "oldPriceMad", label: "Prix comparé (MAD)", value: String(prod.oldPriceMad ?? "") },
                { key: "stockQuantity", label: "Quantité en stock", value: String(prod.stockQuantity ?? (prod.inStock ? 25 : 0)) },
              ] as const;

              return (
                <li key={prod.id} className="space-y-3 rounded-xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button type="button" onClick={(event) => openEditor(prod, event.currentTarget)} className="text-left text-sm font-semibold hover:underline">
                      {prod.title}
                    </button>
                    <span className="text-sm text-muted-foreground">
                      {currentStock === 0 ? "Rupture" : currentStock <= 5 ? "Stock bas (" + currentStock + ")" : "En stock"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {fields.map(({ key, label, value }) => (
                      <label key={key} className="min-w-0 space-y-1 text-sm text-muted-foreground">
                        <span className="block">{label}</span>
                        <input
                          type={key === "sku" ? "text" : "number"}
                          min={key === "sku" ? undefined : 0}
                          step={key === "stockQuantity" ? 1 : "any"}
                          value={draft?.[key] ?? value}
                          disabled={savingBatch}
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setDraftEdits((previous) => ({
                              ...previous,
                              [prod.id]: { ...previous[prod.id], [key]: nextValue },
                            }));
                          }}
                          className={productInputClass + " h-11 tabular-nums"}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button type="button" disabled={savingBatch} onClick={() => void toggleProductVisibility(prod)} className={productActionClass}>
                      {prod.isActive === false ? <EyeOff size={16} /> : <Eye size={16} />}
                      {prod.isActive === false ? "Masqué" : "Visible"}
                    </button>
                    {draft && (
                      <button type="button" disabled={savingBatch} onClick={() => void saveInventoryPatches([prod.id])} className={productPrimaryActionClass}>
                        <Save size={16} /> Enregistrer
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
            {filtered.map((prod) => (
              <li key={prod.id} className="min-w-0">
                <button
                  type="button"
                  onClick={(event) => openEditor(prod, event.currentTarget)}
                  className="group block h-full w-full overflow-hidden rounded-xl max-md:rounded-2xl border border-border bg-card text-left text-foreground shadow-xs transition-colors hover:border-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="relative block aspect-square overflow-hidden rounded-t-xl bg-muted">
                    <ProductImage src={getProductCardCoverImage(prod)} />
                    {prod.isActive === false && (
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-card px-2 py-1 text-xs font-medium text-muted-foreground">
                        <EyeOff size={13} aria-hidden="true" /> Masqué
                      </span>
                    )}
                  </span>
                  <span className="block p-3.5 md:p-3">
                    <span className="line-clamp-2 min-h-10 text-sm leading-5 font-semibold">{prod.title}</span>
                    <span className="mt-1 block text-sm tabular-nums text-muted-foreground">{formatMad(prod.priceMad)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {canEditProducts && (
          <div className="fixed inset-x-0 bottom-0 z-30 flex justify-end border-t border-border bg-background/95 pl-4 pr-[calc(4.5rem+env(safe-area-inset-right))] pt-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] backdrop-blur md:hidden">
            <button type="button" onClick={startCreate} className={productPrimaryActionClass + " w-full"}>
              <Plus size={18} /> Ajouter
            </button>
          </div>
        )}

      </div>

      {editorOpen && (
        <div className={"mx-auto max-w-6xl space-y-4 md:space-y-6 " + (arabicKbd?.isOpen ? "pb-72" : "pb-12 md:pb-0")}>
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-2">
              <button type="button" onClick={closeEditor} disabled={isSavingProduct || isUploading} className={productActionClass}>
                <ArrowLeft size={16} /> Catalogue
              </button>
              <h1 ref={editorHeadingRef} tabIndex={-1} className="scroll-mt-24">
                {editingProduct ? "Modifier le produit" : isHunterDraft ? "Brouillon produit Hunter" : "Ajouter un produit"}
              </h1>
              {editingProduct && <p className="text-sm text-muted-foreground">{editingProduct.title}</p>}
              {editingProduct && (
                <a href="#product-content-editor-title" className="text-sm font-medium text-brand-teal underline underline-offset-2">
                  Contenu riche
                </a>
              )}
            </div>
            {canEditProducts && (
              <button type="submit" form="admin-product-editor" disabled={isUploading || isSavingProduct} className={productPrimaryActionClass + " hidden md:inline-flex"}>
                <Save size={16} /> {saveLabel}
              </button>
            )}
          </header>

          <form id="admin-product-editor" onSubmit={handleSave} className="text-sm">
            <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
              <fieldset disabled={!canEditProducts || isSavingProduct} className="min-w-0 space-y-6">
                <ProductSection title="Médias" icon={ImageIcon}>
                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">Ordre galerie (vidéo possible en #1)</p>
                        <p className="text-muted-foreground">Couverture Home Page : 1re image automatique</p>
                        <p className="text-muted-foreground">{formData.media.length} / {MAX_PRODUCT_MEDIA} médias</p>
                      </div>
                      {canEditProducts && (
                        <button
                          type="button"
                          aria-expanded={imageInputTab === "url"}
                          aria-controls="product-media-url"
                          onClick={() => setImageInputTab(imageInputTab === "url" ? "upload" : "url")}
                          className={productActionClass}
                          disabled={isUploading}
                        >
                          <LinkIcon size={16} /> Ajouter par URL
                        </button>
                      )}
                    </div>
                    <div id="product-media-url" hidden={imageInputTab !== "url" || !canEditProducts}>
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                        <select
                          aria-label="Type de média à ajouter"
                          value={mediaUrlType}
                          onChange={(event) => setMediaUrlType(event.target.value === "video" ? "video" : "image")}
                          disabled={isUploading}
                          className={productInputClass + " col-span-2 h-11 sm:col-span-1"}
                        >
                          <option value="image">Photo</option>
                          <option value="video">Vidéo MP4 / WebM</option>
                        </select>
                        <input
                          type="text"
                          inputMode="url"
                          aria-label="URL de la photo ou de la vidéo"
                          value={pendingImageUrl}
                          onChange={(event) => setPendingImageUrl(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              handleAddMediaUrl();
                            }
                          }}
                          placeholder="https://…"
                          disabled={imageInputTab !== "url" || isUploading || formData.media.length >= MAX_PRODUCT_MEDIA}
                          className={productInputClass + " h-11"}
                        />
                        <button
                          type="button"
                          onClick={handleAddMediaUrl}
                          disabled={!pendingImageUrl.trim() || isUploading || formData.media.length >= MAX_PRODUCT_MEDIA}
                          className={productPrimaryActionClass + " shrink-0"}
                        >
                          Ajouter
                        </button>
                      </div>
                    </div>

                    {canEditProducts && (
                      <input type="file" ref={fileInputRef} multiple accept="image/*,video/mp4,video/webm" onChange={handleFileUpload} className="hidden" />
                    )}
                    <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                      {formData.media.map((item, index) => {
                        const isVideo = item.type === "video";
                        const isCover = index === formData.media.findIndex((entry) => entry.type === "image");
                        const poster = isVideo ? parseProductMediaItem(item) : undefined;
                        return (
                          <div key={item.url} className="min-w-0 overflow-hidden rounded-xl border border-border">
                            <div className="relative aspect-square bg-muted">
                              <ProductImage
                                src={isVideo ? (poster?.type === "video" && poster.posterUrl) || getProductCardCoverImage({ media: formData.media }) : item.url}
                                alt={isVideo ? "" : `Photo ${index + 1}`}
                              />
                              <span className="absolute start-2 top-2 rounded-md bg-card px-2 py-1 text-xs font-medium text-foreground">
                                {index + 1}. {isVideo ? "Vidéo" : isCover ? "Couverture" : "Photo"}
                              </span>
                              {isVideo && (
                                <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Ouvrir la vidéo ${index + 1}`} className="absolute bottom-2 end-2 rounded-md bg-card p-2 text-foreground">
                                  <Video size={18} />
                                </a>
                              )}
                            </div>
                            {canEditProducts && (
                              <>
                                {isVideo && (
                                  <input
                                    type="text"
                                    inputMode="url"
                                    value={item.posterUrl ?? ""}
                                    onChange={(event) => handlePosterChange(index, event.target.value)}
                                    aria-label={`URL du poster de la vidéo ${index + 1}`}
                                    placeholder="URL du poster (facultatif)"
                                    className={productInputClass + " h-10 rounded-none text-xs"}
                                  />
                                )}
                                <div className="grid grid-cols-3 gap-px border-t border-border bg-border">
                                  <button type="button" aria-label="Déplacer avant" title="Déplacer avant" disabled={isUploading || index === 0} onClick={() => handleMoveMedia(index, -1)} className={imageActionClass}>
                                    <ArrowLeft size={15} />
                                  </button>
                                  <button type="button" aria-label="Déplacer après" title="Déplacer après" disabled={isUploading || index === formData.media.length - 1} onClick={() => handleMoveMedia(index, 1)} className={imageActionClass}>
                                    <ArrowRight size={15} />
                                  </button>
                                  <button type="button" aria-label="Retirer ce média" title="Retirer ce média" disabled={isUploading} onClick={() => handleRemoveMedia(index)} className={imageActionClass + " text-destructive"}>
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                      {canEditProducts && formData.media.length < MAX_PRODUCT_MEDIA && (
                        <button
                          type="button"
                          disabled={isUploading}
                          onClick={() => fileInputRef.current?.click()}
                          onDragOver={(event) => {
                            event.preventDefault();
                            if (!isUploading) setIsDraggingImages(true);
                          }}
                          onDragLeave={() => setIsDraggingImages(false)}
                          onDrop={handleMediaDrop}
                          className={"flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-2 text-center text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring " + (isDraggingImages ? "border-primary bg-muted" : "border-input bg-background hover:bg-muted")}
                        >
                          {isUploading ? <LoaderCircle size={21} className="animate-spin" /> : <Upload size={21} />}
                          <span>{isUploading ? "Envoi des médias…" : isDraggingImages ? "Déposez vos médias" : "Ajouter des photos ou vidéos"}</span>
                          <span className="text-xs font-normal text-muted-foreground">Vidéos MP4 ou WebM · 20 Mo max.</span>
                        </button>
                      )}
                    </div>
                    {!canEditProducts && formData.media.length === 0 && (
                      <p className="text-sm text-muted-foreground">Aucun média</p>
                    )}
                  </div>
                </ProductSection>

                <ProductSection title="Détails" icon={FileText}>
                  <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="product-title" className="block font-bold text-foreground mb-1">Titre du produit (FR) *</label>
                      <input
                        id="product-title"
                        type="text"
                        required
                        value={formData.title}
                        onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                        placeholder="Ex: Minuteur Visuel Focus & Rituels"
                        className={productInputClass + " h-11"}
                      />
                    </div>
                    <div>
                      <label htmlFor="product-title-ar" className="block font-bold text-foreground mb-1">Titre du produit (Arabe)</label>
                      <ArabicFieldInput
                        id="product-title-ar"
                        value={formData.title_ar}
                        onChange={(nextVal) => setFormData({ ...formData, title_ar: nextVal })}
                        placeholder="مثال: مؤقت بصري للتركيز"
                        className={productInputClass + " h-11 pl-16"}
                      />
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                      <label htmlFor="product-description" className="block font-bold text-foreground">Description détaillée &amp; sections</label>
                      <span className="text-[10px] text-muted-foreground">Supporte sous-titres (C&apos;est quoi ?, etc.) et puces</span>
                    </div>
                    <textarea
                      id="product-description"
                      rows={5}
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      placeholder={`C'est quoi ?\nUn outil visuel pédagogique pour apaiser les transitions du quotidien...\n\nCe que votre enfant y gagne :\n• Autonomie dans ses routines\n• Meilleure gestion du temps sans stress`}
                      className={productInputClass + " resize-y py-3"}
                    />
                  </div>

                  <div className="px-4 py-3">
                    <label htmlFor="product-description-ar" className="block font-bold text-foreground mb-1">
                      Description détaillée (Arabe)
                    </label>
                    <ArabicFieldTextarea
                      id="product-description-ar"
                      rows={3}
                      value={formData.description_ar}
                      onChange={(nextVal) =>
                        setFormData({ ...formData, description_ar: nextVal })
                      }
                      placeholder="أدخل وصف المنتج باللغة العربية..."
                      className={productInputClass + " resize-y py-3 pl-16"}
                    />
                  </div>

                  {/* Multi-Select Pillars / Categories Checkboxes */}
                  <div className="space-y-2.5 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-foreground">
                          Collections / 6 Piliers *
                        </p>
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
                      className="grid gap-2 sm:grid-cols-2"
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
                                ? "border-brand-teal bg-[var(--admin-accent-soft)] text-foreground"
                                : "border-border bg-background text-muted-foreground hover:border-brand-teal hover:text-foreground"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition ${
                                  checked
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-input bg-card"
                                }`}
                              >
                                {checked && <Check size={11} strokeWidth={3} />}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-bold leading-tight text-foreground">
                                  {c.name}
                                </p>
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
                  <div className="space-y-2.5 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-foreground">
                        Tranches d&apos;âge / الفئات العمرية *
                      </p>
                      <span className="text-xs font-medium text-muted-foreground">
                        Sélection multiple ({formData.ageRanges.length} sélectionnée{formData.ageRanges.length > 1 ? "s" : ""})
                      </span>
                    </div>

                    <div
                      role="group"
                      aria-label="Tranches d'âge"
                      className="flex flex-wrap gap-2"
                    >
                      {Array.from(new Set([...PRODUCT_AGE_BRACKETS, ...formData.ageRanges])).map((bracket) => {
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
                                ? "border-brand-teal bg-[var(--admin-accent-soft)] text-foreground"
                                : "border-border bg-background text-muted-foreground hover:border-brand-teal"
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
                  <div className="grid gap-3 px-4 py-3 xl:grid-cols-2">
                    <div>
                      <label htmlFor="product-age" className="mb-1 block font-medium">
                        Âge recommandé
                      </label>
                      <input
                        id="product-age"
                        type="text"
                        value={formData.ageRange}
                        onChange={(e) => setFormData({ ...formData, ageRange: e.target.value })}
                        placeholder="Ex. 9–11 ans ou 12–14 ans"
                        className={productInputClass + " h-11"}
                      />
                      <span className="mt-1 block text-xs text-muted-foreground">Affiché dans l’onglet Détails</span>
                    </div>

                    <div>
                      <label htmlFor="product-skills" className="mb-1 block font-medium">
                        Compétences développées
                      </label>
                      <input
                        id="product-skills"
                        type="text"
                        value={formData.skills}
                        onChange={(e) => setFormData({ ...formData, skills: e.target.value })}
                        placeholder="Concentration, Créativité..."
                        className={productInputClass + " h-11"}
                      />
                      <span className="mt-1 block text-xs text-muted-foreground">Séparées par une virgule</span>
                    </div>

                    <div>
                      <label htmlFor="product-sku" className="mb-1 block font-medium">
                        Référence / SKU
                      </label>
                      <input
                        id="product-sku"
                        type="text"
                        value={formData.sku}
                        onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                        placeholder="Ex: 67907 ou REF-67907"
                        className={productInputClass + " h-11"}
                      />
                    </div>
                  </div>

                  <div className="px-4 py-3">
                    <label htmlFor="product-features" className="mb-1 block font-medium">Points forts / Caractéristiques</label>
                    <input
                      id="product-features"
                      type="text"
                      value={formData.features}
                      onChange={(event) => setFormData({ ...formData, features: event.target.value })}
                      placeholder="Bois naturel, Sans écran, Certifié CE…"
                      className={productInputClass + " h-11"}
                    />
                    <p className="mt-1 text-xs text-muted-foreground">Séparés par une virgule</p>
                  </div>
                </ProductSection>

                <ProductDtcContentEditor
                  value={pageContent}
                  disabled={!canEditProducts || isSavingProduct}
                  onChange={setPageContent}
                  onNotify={showToast}
                />
              </fieldset>

              <div className="min-w-0 space-y-6">
                <fieldset disabled={!canEditProducts || isSavingProduct} className="min-w-0 space-y-6">
                  <ProductSection title="Tarification" icon={Tag}>
                    {priceFields.map(({ key, label, required }) => (
                      <label key={key} className="grid min-h-14 grid-cols-[minmax(0,1fr)_minmax(0,9rem)] items-center gap-3 px-4 py-2 font-medium">
                        {label}
                        <span className="flex items-center gap-2">
                          <input
                            type="number"
                            step="any"
                            min={key === "costPrice" ? 0 : undefined}
                            required={required}
                            value={formData[key]}
                            onChange={(event) => setFormData({ ...formData, [key]: event.target.value })}
                            className={productInputClass + " h-10 text-right tabular-nums"}
                          />
                          <span className="text-xs text-muted-foreground">MAD</span>
                        </span>
                      </label>
                    ))}
                    <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 font-medium">
                      <span>Marge</span>
                      <output className="text-right tabular-nums text-muted-foreground">
                        {margin === null ? "—" : formatMad(margin)}
                        {margin !== null && sellingPrice > 0 && " · " + decimalFormatter.format(100 * margin / sellingPrice) + " %"}
                      </output>
                    </div>
                  </ProductSection>

                  <ProductSection title="Stock & Variantes" icon={Package}>
                    <label htmlFor="product-quantity" className="grid min-h-14 grid-cols-[minmax(0,1fr)_minmax(0,7rem)] items-center gap-3 px-4 py-2 font-medium">
                      Quantité en stock
                      <input
                        id="product-quantity"
                        type="number"
                        min="0"
                        value={formData.stockQuantity}
                        onChange={(event) => {
                          const quantity = event.target.value;
                          setFormData({ ...formData, stockQuantity: quantity, inStock: Number(quantity) > 0 });
                        }}
                        className={productInputClass + " h-10 text-right tabular-nums"}
                      />
                    </label>
                    <ProductToggle
                      label="Produit en stock"
                      checked={formData.inStock}
                      onChange={(checked) => setFormData({ ...formData, inStock: checked })}
                    />
                    {Boolean(editingProduct?.variants?.length) && (
                      <div className="px-4">
                        <h3 className="pt-3 text-sm font-semibold">Variantes</h3>
                        <ul className="divide-y divide-border">
                          {editingProduct?.variants?.map((variant, index) => (
                            <li key={variant.id ?? index} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3">
                              <div>
                                <p className="font-medium">{variant.title}</p>
                                {variant.sku && <p className="text-xs text-muted-foreground">{variant.sku}</p>}
                              </div>
                              <div className="text-right text-sm tabular-nums text-muted-foreground">
                                {variant.priceMad != null && <p>{formatMad(variant.priceMad)}</p>}
                                {variant.stockQuantity != null && <p>{variant.stockQuantity} en stock</p>}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {relatedOffers.length > 0 && (
                      <div className="px-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                          <h3 className="text-sm font-semibold">Offres associées</h3>
                          <a href="/tl-k9x4m-control-7v2p/upsells" className="text-sm text-brand-teal hover:underline">Gérer les offres</a>
                        </div>
                        <ul className="divide-y divide-border">
                          {relatedOffers.map((offer) => (
                            <li key={offer.id} className="flex items-center justify-between gap-3 py-3">
                              <span>{offer.title}</span>
                              <span className="text-xs text-muted-foreground">{offer.is_active ? "Active" : "Inactive"}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </ProductSection>
                </fieldset>

                <ProductSection title="Visibilité & Avancé" icon={Eye}>
                  <ProductToggle
                    label="Visible en boutique"
                    checked={formData.isActive}
                    disabled={!canEditProducts || isSavingProduct}
                    onChange={(checked) => setFormData({ ...formData, isActive: checked })}
                  />
                  <ProductToggle
                    label="Afficher le badge « En stock » sur le site"
                    checked={formData.showStockBadge}
                    disabled={!canEditProducts || isSavingProduct}
                    onChange={(checked) => setFormData({ ...formData, showStockBadge: checked })}
                  />
                  <ProductToggle
                    label="Activer le bouton « Commander via WhatsApp »"
                    checked={formData.whatsappOrderEnabled}
                    disabled={!canEditProducts || isSavingProduct}
                    onChange={(checked) => setFormData({ ...formData, whatsappOrderEnabled: checked })}
                  />
                  {editingProduct && (
                    <a
                      href={"/product/" + encodeURIComponent(editingProduct.handle || editingProduct.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 font-medium text-brand-teal hover:bg-muted"
                    >
                      Voir en boutique <ExternalLink size={16} aria-hidden="true" />
                    </a>
                  )}
                  {editingProduct && canDeleteProducts && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(editingProduct.id, editingProduct.title)}
                      disabled={isSavingProduct || isUploading}
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-b-xl px-4 py-3 text-left font-medium text-destructive hover:bg-[var(--admin-danger-soft)] focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                    >
                      Supprimer le produit <Trash2 size={17} aria-hidden="true" />
                    </button>
                  )}
                </ProductSection>
              </div>
            </div>

            {canEditProducts && !arabicKbd?.isOpen && (
              <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-border bg-background/95 px-4 pt-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] backdrop-blur md:static md:mt-6 md:justify-end md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
                <button type="button" disabled={isSavingProduct || isUploading} onClick={closeEditor} className={productActionClass}>Annuler</button>
                <button type="submit" disabled={isUploading || isSavingProduct} className={productPrimaryActionClass + " flex-1 md:flex-none"}>
                  <Save size={16} /> {saveLabel}
                </button>
              </div>
            )}
          </form>
          {editingProduct ? (
            <>
              <Link className={productActionClass} href={ADMIN_PRODUCTS_PATH + "/builder?id=" + encodeURIComponent(editingProduct.id)}>
                <FileText size={16} /> Ouvrir dans le Product Page Builder
              </Link>
              <ProductContentEditor key={editingProduct.id} productId={editingProduct.id} editable={canEditProducts} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Enregistrez le produit pour pouvoir publier ses blocs de contenu riche.</p>
          )}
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
