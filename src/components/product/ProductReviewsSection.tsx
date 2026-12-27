"use client";

import Link from "next/link";
import React, { useState, useEffect, useId, useMemo, useRef } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  LoaderCircle,
  MessageSquare,
  PenLine,
  Pencil,
  Star,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { compressReviewImage } from "@/lib/compress-image";
import {
  MAX_REVIEW_IMAGES,
  ProductReview,
  ProductRatingSummary,
  type StoredReviewOwnership,
  calculateRatingSummary,
  fetchReviewsByProduct,
  formatEditCountdown,
  formatReviewDate,
  getRemainingEditMs,
  getReviewImages,
  getStoredReviewTokens,
  isReviewEmail,
  reviewEditExpiredMessage,
  submitProductReview,
  updateProductReview,
} from "@/lib/reviews-service";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";
import { ProductReviewsHeading } from "./ProductReviewsHeading";

const REVIEW_PAGE_SIZE = 10;
const modalFocus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6F65] focus-visible:ring-offset-2";
const modalField = "w-full rounded-xl border border-[#2E6F65]/25 bg-[#FBF9F5] px-3.5 text-start text-sm text-[#1A2D2A] focus:border-[#2E6F65] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2E6F65]/35";
const modalLabel = "mb-1.5 block text-sm font-semibold text-[#1A2D2A]";
const REVIEW_SORT_OPTIONS = ["featured", "newest", "highest", "lowest"] as const;
type ReviewSort = (typeof REVIEW_SORT_OPTIONS)[number];

const reviewListLabels = {
  en: {
    sort: "Sort reviews",
    featured: "Featured",
    newest: "Newest",
    highest: "Highest Ratings",
    lowest: "Lowest Ratings",
    emptyRating: "No reviews with this rating.",
    more: "Read more",
    remaining: (count: string) => `${count} remaining`,
  },
  fr: {
    sort: "Trier les avis",
    featured: "Recommandés",
    newest: "Plus récents",
    highest: "Meilleures notes",
    lowest: "Notes les plus basses",
    emptyRating: "Aucun avis pour cette note.",
    more: "Voir plus",
    remaining: (count: string) => `${count} à afficher`,
  },
  ar: {
    sort: "ترتيب التقييمات",
    featured: "مميزة",
    newest: "الأحدث",
    highest: "الأعلى تقييماً",
    lowest: "الأقل تقييماً",
    emptyRating: "لا توجد آراء بهذه الدرجة.",
    more: "عرض المزيد",
    remaining: (count: string) => `متبقي ${count}`,
  },
};

function sortReviews(reviews: ProductReview[], sort: ReviewSort) {
  if (sort === "featured") return reviews;

  return [...reviews].sort((a, b) => {
    if (sort === "highest" && a.rating !== b.rating) return b.rating - a.rating;
    if (sort === "lowest" && a.rating !== b.rating) return a.rating - b.rating;

    const aDate = Date.parse(a.created_at);
    const bDate = Date.parse(b.created_at);
    if (Number.isNaN(aDate)) return Number.isNaN(bDate) ? 0 : 1;
    if (Number.isNaN(bDate)) return -1;
    return bDate - aDate;
  });
}

interface AttachedReviewPhoto {
  id: string;
  file: File;
  previewUrl: string;
}

interface ProductReviewsSectionProps {
  productId: string;
  productHandle?: string;
  productTitle: string;
  className?: string;
  onSummaryCalculated?: (summary: ProductRatingSummary) => void;
}

function ReviewComment({ comment, isAr }: { comment: string; isAr: boolean }) {
  const commentId = useId();
  const commentRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);

  useEffect(() => {
    const paragraph = commentRef.current;
    if (!paragraph || expanded) return;

    let active = true;
    const measure = () => {
      if (active) setIsTruncated(paragraph.scrollHeight > paragraph.clientHeight);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(paragraph);
    void document.fonts.ready.then(measure);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [comment, expanded, isAr]);

  return (
    <div className="mb-3 w-full min-w-0">
      <p
        id={commentId}
        ref={commentRef}
        dir="auto"
        className={cn(
          "whitespace-pre-line font-sans text-xs leading-relaxed text-[#3D524D] sm:text-sm",
          isAr && "leading-loose",
          !expanded && "line-clamp-3"
        )}
      >
        {comment}
      </p>
      {(isTruncated || expanded) && (
        <button
          type="button"
          aria-controls={commentId}
          aria-expanded={expanded}
          onClick={() => setExpanded((previous) => !previous)}
          className="mt-1 rounded-sm text-start text-xs font-semibold text-[#2E6F65] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E7B84B]"
        >
          {expanded ? (isAr ? "عرض أقل" : "Réduire") : (isAr ? "اقرأ المزيد" : "Lire plus")}
        </button>
      )}
    </div>
  );
}

export function ProductReviewsSection({
  productId,
  productHandle,
  productTitle,
  className,
  onSummaryCalculated,
}: ProductReviewsSectionProps) {
  const { locale, direction, t } = useTefLookLanguage();
  const reviewListId = useId();
  const formId = useId();
  const labels = reviewListLabels[locale] ?? reviewListLabels.en;
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewSort, setReviewSort] = useState<ReviewSort>("featured");
  const [ratingFilter, setRatingFilter] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(REVIEW_PAGE_SIZE);
  const [isLoading, setIsLoading] = useState(true);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Form State
  const [rating, setRating] = useState(0);
  const [step, setStep] = useState(0);
  const [reviewEmail, setReviewEmail] = useState("");
  const [accepted, setAccepted] = useState(false);
  const wizardHeading = useRef<HTMLHeadingElement>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const [hoverRating, setHoverRating] = useState(0);
  const [authorName, setAuthorName] = useState("");
  const [authorRole, setAuthorRole] = useState("");
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [attachedPhotos, setAttachedPhotos] = useState<AttachedReviewPhoto[]>([]);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [isCompressingImages, setIsCompressingImages] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    index: number;
  } | null>(null);
  const [ownedTokens, setOwnedTokens] = useState<
    Record<string, StoredReviewOwnership>
  >({});
  const [nowMs, setNowMs] = useState<number>(0);

  // Inline Edit State
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [editRating, setEditRating] = useState(5);
  const [editHoverRating, setEditHoverRating] = useState(0);
  const [editAuthorName, setEditAuthorName] = useState("");
  const [editAuthorRole, setEditAuthorRole] = useState("");
  const [editComment, setEditComment] = useState("");
  const [editExistingUrls, setEditExistingUrls] = useState<string[]>([]);
  const [editNewPhotos, setEditNewPhotos] = useState<AttachedReviewPhoto[]>([]);
  const [editPhotoNotice, setEditPhotoNotice] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isEditCompressing, setIsEditCompressing] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<AttachedReviewPhoto[]>([]);
  const editPhotosRef = useRef<AttachedReviewPhoto[]>([]);

  useEffect(() => {
    photosRef.current = attachedPhotos;
  }, [attachedPhotos]);

  useEffect(() => {
    editPhotosRef.current = editNewPhotos;
  }, [editNewPhotos]);

  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      editPhotosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, []);

  useEffect(() => {
    if (!lightboxState) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxState(null);
      } else if (e.key === "ArrowRight" && lightboxState.images.length > 1) {
        setLightboxState((prev) =>
          prev
            ? { ...prev, index: (prev.index + 1) % prev.images.length }
            : null
        );
      } else if (e.key === "ArrowLeft" && lightboxState.images.length > 1) {
        setLightboxState((prev) =>
          prev
            ? {
                ...prev,
                index: (prev.index - 1 + prev.images.length) % prev.images.length,
              }
            : null
        );
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [lightboxState]);

  // Load reviews on mount
  useEffect(() => {
    let isMounted = true;
    async function loadReviews() {
      setIsLoading(true);
      const data = await fetchReviewsByProduct(productId, productHandle);
      if (isMounted) {
        setReviews(data);
        setRatingFilter(null);
        setVisibleCount(REVIEW_PAGE_SIZE);
        setOwnedTokens(getStoredReviewTokens());
        setNowMs(Date.now());
        setIsLoading(false);
      }
    }
    loadReviews();
    return () => {
      isMounted = false;
    };
  }, [productId, productHandle]);

  const summary = calculateRatingSummary(reviews);
  const sortedReviews = useMemo(() => {
    const matchingReviews = ratingFilter === null ? reviews : reviews.filter((review) => review.rating === ratingFilter);
    return sortReviews(matchingReviews, reviewSort);
  }, [reviews, reviewSort, ratingFilter]);
  const remainingReviews = Math.max(0, sortedReviews.length - visibleCount);

  function toggleRatingFilter(rating: number) {
    setRatingFilter((currentRating) => currentRating === rating ? null : rating);
    setVisibleCount(REVIEW_PAGE_SIZE);
  }

  const onSummaryCalculatedRef = useRef(onSummaryCalculated);
  useEffect(() => {
    onSummaryCalculatedRef.current = onSummaryCalculated;
  }, [onSummaryCalculated]);

  useEffect(() => {
    if (!isLoading && onSummaryCalculatedRef.current) {
      onSummaryCalculatedRef.current(calculateRatingSummary(reviews));
    }
  }, [reviews, isLoading, productId]);

  async function processSelectedImageFiles(
    selectedFiles: File[],
    currentCount: number
  ): Promise<{
    photos: AttachedReviewPhoto[];
    notice: string | null;
    error: string | null;
  }> {
    const remainingSlots = MAX_REVIEW_IMAGES - currentCount;
    const maxNotice =
      locale === "ar" ? "الحد الأقصى 3 صور لكل تقييم" : "Maximum 3 photos par avis";

    if (remainingSlots <= 0) {
      return { photos: [], notice: maxNotice, error: null };
    }

    const notice = selectedFiles.length > remainingSlots ? maxNotice : null;
    const filesToCompress = selectedFiles.slice(0, remainingSlots);
    const results = await Promise.allSettled(
      filesToCompress.map((file) => compressReviewImage(file))
    );

    const photos: AttachedReviewPhoto[] = [];
    let error: string | null = null;

    results.forEach((result) => {
      if (result.status === "fulfilled") {
        photos.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file: result.value,
          previewUrl: URL.createObjectURL(result.value),
        });
      } else if (!error) {
        error =
          result.reason instanceof Error
            ? result.reason.message
            : locale === "ar"
            ? "تعذر تحسين إحدى الصور المختارة."
            : "Impossible d'optimiser l'une des images sélectionnées.";
      }
    });

    return { photos, notice, error };
  }

  async function handleImagesSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = "";
    if (selectedFiles.length === 0) return;

    setFormError(null);
    setIsCompressingImages(true);

    try {
      const { photos, notice, error } = await processSelectedImageFiles(
        selectedFiles,
        attachedPhotos.length
      );
      setPhotoNotice(notice);
      if (photos.length > 0) {
        setAttachedPhotos((prev) => [...prev, ...photos].slice(0, MAX_REVIEW_IMAGES));
      }
      if (error) {
        setFormError(error);
      }
    } finally {
      setIsCompressingImages(false);
    }
  }

  function handleRemovePhoto(photoId: string) {
    setPhotoNotice(null);
    setAttachedPhotos((prev) => {
      const target = prev.find((p) => p.id === photoId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((p) => p.id !== photoId);
    });
  }

  function startEditingReview(rev: ProductReview) {
    editPhotosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setEditingReviewId(rev.id);
    setEditRating(Math.max(1, Math.min(5, Math.round(rev.rating || 5))));
    setEditHoverRating(0);
    setEditAuthorName(rev.author_name || "");
    setEditAuthorRole(rev.author_role || "");
    setEditComment(rev.comment || "");
    setEditExistingUrls(getReviewImages(rev));
    setEditNewPhotos([]);
    setEditPhotoNotice(null);
    setEditError(null);
  }

  function cancelEditingReview() {
    editPhotosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setEditingReviewId(null);
    setEditNewPhotos([]);
    setEditExistingUrls([]);
    setEditPhotoNotice(null);
    setEditError(null);
  }

  async function handleEditImagesSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = "";
    if (selectedFiles.length === 0) return;

    setEditError(null);
    setIsEditCompressing(true);

    try {
      const currentTotal = editExistingUrls.length + editNewPhotos.length;
      const { photos, notice, error } = await processSelectedImageFiles(
        selectedFiles,
        currentTotal
      );
      setEditPhotoNotice(notice);
      if (photos.length > 0) {
        setEditNewPhotos((prev) =>
          [...prev, ...photos].slice(
            0,
            Math.max(0, MAX_REVIEW_IMAGES - editExistingUrls.length)
          )
        );
      }
      if (error) {
        setEditError(error);
      }
    } finally {
      setIsEditCompressing(false);
    }
  }

  function handleRemoveEditExistingUrl(urlToRemove: string) {
    setEditPhotoNotice(null);
    setEditExistingUrls((prev) => prev.filter((u) => u !== urlToRemove));
  }

  function handleRemoveEditNewPhoto(photoId: string) {
    setEditPhotoNotice(null);
    setEditNewPhotos((prev) => {
      const target = prev.find((p) => p.id === photoId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((p) => p.id !== photoId);
    });
  }

  useEffect(() => {
    if (!nowMs) return;

    const hasActiveEditWindow =
      editingReviewId !== null ||
      reviews.some((rev) => {
        const ownership = ownedTokens[rev.id];
        if (!ownership) return false;
        return getRemainingEditMs(rev.created_at, ownership.createdAt, nowMs) > 0;
      });

    if (!hasActiveEditWindow) return;

    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => window.clearInterval(interval);
  }, [nowMs, reviews, ownedTokens, editingReviewId]);

  useEffect(() => {
    if (!editingReviewId) return;
    const activeReview = reviews.find((r) => r.id === editingReviewId);
    const ownership = ownedTokens[editingReviewId];
    const remaining = activeReview
      ? getRemainingEditMs(activeReview.created_at, ownership?.createdAt, Date.now())
      : 0;

    const timeout = window.setTimeout(() => {
      cancelEditingReview();
      setToastMessage(
        locale === "ar"
          ? reviewEditExpiredMessage("ar")
          : reviewEditExpiredMessage("fr")
      );
      setTimeout(() => setToastMessage(null), 5000);
    }, remaining);

    return () => window.clearTimeout(timeout);
  }, [editingReviewId, reviews, ownedTokens, locale]);

  async function handleSaveEdit(e: React.FormEvent, revId: string) {
    e.preventDefault();
    if (isEditCompressing || isSavingEdit) return;
    if (!editAuthorName.trim() || !editComment.trim()) {
      setEditError(
        locale === "ar"
          ? "يرجى ملء الاسم ونص التقييم."
          : "Veuillez remplir votre nom et votre avis."
      );
      return;
    }

    const ownership = ownedTokens[revId];
    if (!ownership?.token) {
      setEditError(
        locale === "ar"
          ? "غير مصرح بتعديل هذا التقييم من هذا المتصفح."
          : "Modification non autorisée depuis ce navigateur."
      );
      return;
    }

    setEditError(null);
    setIsSavingEdit(true);

    const res = await updateProductReview({
      id: revId,
      editToken: ownership.token,
      authorName: editAuthorName.trim(),
      authorRole: editAuthorRole.trim(),
      rating: editRating,
      comment: editComment.trim(),
      existingImageUrls: editExistingUrls,
      newImageFiles: editNewPhotos.map((p) => p.file),
    });

    setIsSavingEdit(false);

    if (res.success && res.review) {
      setReviews((prev) =>
        prev.map((item) => (item.id === revId ? res.review! : item))
      );
      if (res.summary && onSummaryCalculatedRef.current) {
        onSummaryCalculatedRef.current(res.summary);
      }
      cancelEditingReview();
      setToastMessage(
        locale === "ar"
          ? "تم تحديث تقييمك بنجاح!"
          : "Votre avis a été mis à jour avec succès !"
      );
      setTimeout(() => setToastMessage(null), 5000);
    } else {
      setEditError(
        res.error ||
          (locale === "ar"
            ? "تعذر حفظ التعديلات."
            : "Erreur lors de la mise à jour de l'avis.")
      );
    }
  }

  const wizardSteps = locale === "ar"
    ? ["اختر تقييمك", "أضف صوراً", "اكتب تعليقك", "بياناتك"]
    : ["Choisissez votre note", "Ajoutez des photos", "Rédigez votre commentaire", "Vos coordonnées"];

  useEffect(() => {
    const dialog = reviewDialog.current;
    if (!isFormOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [isFormOpen]);

  useEffect(() => {
    if (isFormOpen) wizardHeading.current?.focus();
  }, [isFormOpen, step]);

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (isLoading || isCompressingImages || isSubmitting) return;
    if (step < 3) {
      if (step === 0 && rating === 0) {
        setFormError(locale === "ar" ? "اختر تقييماً من نجمة إلى خمس نجوم." : "Sélectionnez une note de 1 à 5 étoiles.");
      } else if (step === 2 && !comment.trim()) {
        setFormError(locale === "ar" ? "اكتب تعليقك قبل المتابعة." : "Écrivez votre commentaire avant de continuer.");
      } else {
        setFormError(null);
        setStep(step + 1);
      }
      return;
    }
    if (!accepted) return;
    if (!authorName.trim() || !comment.trim()) {
      setFormError(locale === "ar" ? "يرجى ملء جميع الحقول المطلوبة." : "Veuillez remplir votre nom et votre avis.");
      return;
    }
    const email = reviewEmail.trim();
    if (!isReviewEmail(email)) {
      setFormError(locale === "ar" ? "أدخل عنوان بريد إلكتروني صالحًا." : "Saisissez une adresse e-mail valide.");
      return;
    }

    setFormError(null);
    setIsSubmitting(true);

    const res = await submitProductReview({
      productId,
      productHandle,
      authorName: authorName.trim(),
      email,
      authorRole: authorRole.trim() || (locale === "ar" ? "ولي أمر" : "Parent"),
      rating,
      comment: comment.trim(),
      imageFiles: attachedPhotos.map((p) => p.file),
    }, locale);

    setIsSubmitting(false);

    if (res.success && res.review) {
      if (res.editToken) {
        const parsedCreated = res.review.created_at
          ? new Date(res.review.created_at).getTime()
          : NaN;
        const createdAtMs =
          Number.isFinite(parsedCreated) && parsedCreated > 0
            ? parsedCreated
            : Date.now();
        setOwnedTokens((prev) => ({
          ...prev,
          [res.review!.id]: { token: res.editToken!, createdAt: createdAtMs },
        }));
        setNowMs(Date.now());
      }
      setReviews((prev) => [res.review!, ...prev]);
      setIsFormOpen(false);
      setAuthorName("");
      setAuthorRole("");
      setComment("");
      setRating(0);
      setReviewEmail("");
      setAccepted(false);
      attachedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      setAttachedPhotos([]);
      setPhotoNotice(null);
      setToastMessage(t("reviews.success"));
      setTimeout(() => setToastMessage(null), 5000);
    } else {
      setFormError(res.error || (locale === "ar" ? "حدث خطأ أثناء إرسال التقييم." : "Erreur lors de l'envoi de l'avis."));
    }
  }

  const ratingDescriptions: Record<number, { fr: string; ar: string }> = {
    5: { fr: "Excellent ! Fortement recommandé", ar: "ممتاز ! أنصح به بشدة" },
    4: { fr: "Très bien, mon enfant apprécie", ar: "جيد جداً، طفلي سعيد به" },
    3: { fr: "Bien dans l'ensemble", ar: "جيد بشكل عام" },
    2: { fr: "Moyen, quelques réserves", ar: "متوسط، بعض الملاحظات" },
    1: { fr: "Décevant", ar: "غير مناسب" },
  };

  return (
    <section
      dir={direction}
      className={cn("mt-14 sm:mt-20 border-t border-border pt-12 sm:pt-16", className)}
      aria-label={t("reviews.title")}
    >
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 end-5 z-50 flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl bg-emerald-700 text-xs sm:text-sm font-bold text-white animate-in fade-in slide-in-from-top-4">
          <CheckCircle2 size={18} />
          <span>{toastMessage}</span>
          <button type="button" onClick={() => setToastMessage(null)} className="ms-2 hover:opacity-80 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      <ProductReviewsHeading />
      <div className="mb-8 flex sm:justify-end">
        <button
          type="button"
          onClick={() => { setStep(0); setFormError(null); setIsFormOpen(true); }}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#2E6F65] hover:bg-[#245951] text-white text-xs font-bold shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all active:scale-95 cursor-pointer sm:text-sm"
        >
          <PenLine size={15} className="shrink-0" />
          <span>{t("reviews.write")}</span>
        </button>
      </div>

      {/* 2. INTERACTIVE "WRITE A REVIEW" FLOATING MODAL */}
      {isFormOpen && (
        <dialog
          ref={reviewDialog}
          dir={direction}
          className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[#2E6F65]/25 bg-white p-5 text-start shadow-2xl shadow-[#102D28]/25 backdrop:bg-black/50 backdrop:backdrop-blur-xs sm:rounded-3xl sm:p-7"
          aria-labelledby={`${formId}-title`}
          onCancel={(event) => {
            event.preventDefault();
            if (!isSubmitting && !isCompressingImages) setIsFormOpen(false);
          }}
        >
            <div className="flex items-start justify-between gap-3 border-b border-[#2E6F65]/15 pb-4">
              <div>
                <h3 id={`${formId}-title`} className="text-xl font-bold leading-snug text-[#1A2D2A] sm:text-2xl">
                  {t("reviews.modalTitle")}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {t("reviews.modalSubtitle")} : <strong className="text-foreground">{productTitle}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                disabled={isSubmitting || isCompressingImages}
                aria-label={t("reviews.cancel")}
                className={cn("grid size-9 shrink-0 cursor-pointer place-items-center rounded-full border border-[#2E6F65]/20 text-[#2E6F65] hover:bg-[#2E6F65]/10", modalFocus)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              <div className="flex gap-1.5" aria-hidden="true">
                {wizardSteps.map((label, index) => (
                  <span key={label} className={cn("h-1.5 flex-1 rounded-full", index < step ? "bg-[#4C8F8B]" : index === step ? "bg-[#E7B84B]" : "bg-[#4C8F8B]/15")} />
                ))}
              </div>
              <h4 ref={wizardHeading} tabIndex={-1} className="font-display font-bold text-[#2E6F65] outline-none">
                <span className="sr-only">{locale === "ar" ? `الخطوة ${step + 1} من 4. ` : `Étape ${step + 1} sur 4. `}</span>
                {wizardSteps[step]}
              </h4>
            </div>
            <form onSubmit={handleSubmitReview} className="mt-4 space-y-5">
              {formError && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
                  {formError}
                </div>
              )}

              {step === 0 && <div>
                <span id={`${formId}-rating`} className={modalLabel}>
                  {t("reviews.ratingLabel")} *
                </span>
                <div role="group" aria-labelledby={`${formId}-rating`} className="flex flex-wrap items-center gap-1 rounded-xl border border-[#2E6F65]/15 bg-[#FBF9F5] p-2">
                  {[1, 2, 3, 4, 5].map((starValue) => {
                    const isActive = (hoverRating || rating) >= starValue;
                    return (
                      <button
                        type="button"
                        key={starValue}
                        onMouseEnter={() => setHoverRating(starValue)}
                        onMouseLeave={() => setHoverRating(0)}
                        onClick={() => setRating(starValue)}
                        aria-label={`${starValue} ${t(starValue === 1 ? "reviews.star" : "reviews.stars")}`}
                        aria-pressed={rating === starValue}
                        className={cn("grid size-9 cursor-pointer place-items-center rounded-lg transition-transform hover:scale-110", modalFocus)}
                      >
                        <Star
                          size={28}
                          className={cn(
                            "transition-colors",
                            isActive ? "fill-current text-[#E7B84B]" : "fill-transparent text-slate-400"
                          )}
                        />
                      </button>
                    );
                  })}
                  <span className="ms-2 text-xs font-semibold text-[#2E6F65]">
                    {ratingDescriptions[hoverRating || rating]?.[locale] || ""}
                  </span>
                </div>
              </div>}

              {step === 3 && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor={`${formId}-name`} className={modalLabel}>
                    {t("reviews.nameLabel")} *
                  </label>
                  <input
                    id={`${formId}-name`}
                    type="text"
                    required
                    placeholder={locale === "ar" ? "اسمك الأول أو العائلي" : "prénom ou nom"}
                    maxLength={120}
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    className={cn(modalField, "h-11")}
                  />
                </div>

                <div>
                  <label htmlFor={`${formId}-role`} className={modalLabel}>
                    {t("reviews.roleLabel")}
                  </label>
                  <input
                    id={`${formId}-role`}
                    type="text"
                    placeholder={locale === "ar" ? "مثال: ولي أمر" : "Ex : Parent"}
                    maxLength={100}
                    value={authorRole}
                    onChange={(e) => setAuthorRole(e.target.value)}
                    className={cn(modalField, "h-11")}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`${formId}-email`} className={modalLabel}>
                    {locale === "ar" ? "البريد الإلكتروني" : "E-mail"} *
                  </label>
                  <input id={`${formId}-email`} type="email" required autoComplete="email" dir="ltr" maxLength={254}
                    placeholder={locale === "ar" ? "بريدك الإلكتروني" : "votre email"}
                    aria-describedby={`${formId}-email-hint`}
                    value={reviewEmail} onChange={(event) => setReviewEmail(event.target.value)}
                    className={cn(modalField, "h-11", locale === "ar" && "placeholder:text-end")} />
                  <p id={`${formId}-email-hint`} className="mt-1 text-xs text-[#395851]">
                    {locale === "ar" ? "لن يُنشر بريدك الإلكتروني." : "Votre e-mail ne sera pas publié."}
                  </p>
                </div>
                <label className="flex items-start gap-2 text-sm leading-relaxed text-[#1A3C34] sm:col-span-2">
                  <input type="checkbox" required checked={accepted} onChange={(event) => setAccepted(event.target.checked)}
                    className="mt-1 size-4 shrink-0 accent-[#2E6F65]" />
                  <span>
                    {locale === "ar" ? "أوافق على " : "J’accepte les "}
                    <Link href="/terms" target="_blank" rel="noopener" className="font-semibold text-[#2E6F65] underline underline-offset-2">
                      {locale === "ar" ? "شروط الاستخدام" : "conditions d’utilisation"}
                    </Link>
                    {locale === "ar" ? " و" : " et la "}
                    <Link href="/privacy" target="_blank" rel="noopener" className="font-semibold text-[#2E6F65] underline underline-offset-2">
                      {locale === "ar" ? "سياسة الخصوصية" : "politique de confidentialité"}
                    </Link>.
                  </span>
                </label>
              </div>}

              {step === 2 && <div>
                <label htmlFor={`${formId}-comment`} className={modalLabel}>
                  {t("reviews.commentLabel")} *
                </label>
                <textarea
                  id={`${formId}-comment`}
                  required
                  rows={4}
                  maxLength={4000}
                  placeholder={t("reviews.commentPlaceholder")}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className={cn(modalField, "block resize-y py-3 leading-relaxed")}
                />
              </div>}

              {step === 1 && <div className="space-y-2.5">
                <span className={modalLabel}>
                  {locale === "ar"
                    ? `الصور اختيارية (${attachedPhotos.length}/3)`
                    : `Photos facultatives (${attachedPhotos.length}/3)`}
                </span>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleImagesSelect(e)}
                  hidden
                />

                {attachedPhotos.length > 0 && (
                  <div className="flex items-center gap-3 flex-wrap">
                    {attachedPhotos.map((photo, idx) => (
                      <div key={photo.id} className="relative group/preview">
                        <img
                          src={photo.previewUrl}
                          alt={
                            locale === "ar"
                              ? `معاينة الصورة ${idx + 1}`
                              : `Aperçu photo ${idx + 1}`
                          }
                          className="size-20 rounded-xl border border-[#2E6F65]/20 object-cover"
                        />
                        <span className="absolute bottom-1 start-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                          {Math.max(1, Math.round(photo.file.size / 1024))}{" "}
                          {locale === "ar" ? "ك.ب" : "Ko"}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(photo.id)}
                          aria-label={locale === "ar" ? "إزالة الصورة" : "Supprimer la photo"}
                          className={cn("absolute -top-2 -end-2 grid size-7 cursor-pointer place-items-center rounded-full border border-[#2E6F65]/25 bg-white text-[#2E6F65] shadow-sm hover:text-rose-700", modalFocus)}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {isCompressingImages && (
                  <div role="status" className="flex items-center justify-center gap-2.5 rounded-xl border border-[#2E6F65]/25 bg-[#2E6F65]/5 px-4 py-3 text-sm font-semibold text-[#2E6F65]">
                    <LoaderCircle size={17} className="animate-spin" />
                    <span>
                      {locale === "ar"
                        ? "جاري تحسين الصور..."
                        : "Optimisation des images..."}
                    </span>
                  </div>
                )}

                {attachedPhotos.length < MAX_REVIEW_IMAGES && !isCompressingImages && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={cn("flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-dashed border-[#2E6F65]/45 bg-[#FBF9F5] px-4 py-3 text-sm font-semibold text-[#2E6F65] transition-colors hover:border-[#2E6F65] hover:bg-[#2E6F65]/5", modalFocus)}
                  >
                    <ImagePlus size={18} className="shrink-0" />
                    <span>
                      {locale === "ar"
                        ? "إضافة صور"
                        : "Ajouter des photos"}
                    </span>
                  </button>
                )}

                {photoNotice && (
                  <p role="status" className="text-xs font-semibold text-rose-700">
                    {photoNotice}
                  </p>
                )}
              </div>}

              {/* Wizard navigation */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#2E6F65]/15 pt-4">
                <button
                  type="button"
                  disabled={isSubmitting || isCompressingImages}
                  onClick={() => {
                    setFormError(null);
                    if (step > 0) setStep(step - 1);
                    else setIsFormOpen(false);
                  }}
                  className={cn("min-h-11 cursor-pointer rounded-xl border border-[#2E6F65]/35 bg-white px-4 py-2 text-sm font-semibold text-[#2E6F65] hover:bg-[#2E6F65]/5", modalFocus)}
                >
                  {step === 0 ? t("reviews.cancel") : locale === "ar" ? "رجوع" : "Retour"}
                </button>
                <Button
                  type="submit"
                  disabled={(step === 3 && isLoading) || isSubmitting || isCompressingImages}
                  className={cn("h-auto min-h-11 gap-2 bg-[#2E6F65] px-5 py-2.5 text-sm font-semibold text-white shadow-none hover:bg-[#245951]", modalFocus)}
                >
                  {isSubmitting ? (
                    <>
                      <LoaderCircle size={15} className="animate-spin" />
                      <span>{t("reviews.submitting")}</span>
                    </>
                  ) : (
                    <span>{step === 3 ? t("reviews.submit") : step === 1 && attachedPhotos.length === 0
                      ? (locale === "ar" ? "متابعة بدون صور" : "Continuer sans photo")
                      : (locale === "ar" ? "متابعة" : "Continuer")}</span>
                  )}
                </Button>
              </div>
            </form>
        </dialog>
      )}

      {/* 3. RATING SUMMARY BOX (Average Score + Star Progress Bars) */}
      <div className="mb-10 rounded-2xl border border-slate-100 bg-white p-6 sm:p-8 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">
          {/* Left Column (Start in RTL/LTR): Big Score & Badge */}
          <div className="lg:col-span-5 flex flex-col items-center lg:items-start text-center lg:text-start lg:border-e lg:border-slate-100 lg:pe-8">
            <div className="flex items-baseline gap-2" dir="ltr">
              <span className="font-display text-4xl sm:text-5xl font-black tracking-tight text-slate-900 tabular-nums">
                {summary.averageRating > 0 ? summary.averageRating.toFixed(1) : "0.0"}
              </span>
              <span className="text-base sm:text-lg text-slate-400 font-semibold">/ 5</span>
            </div>

            {/* Stars */}
            <div className="mt-2.5 flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <Star
                  key={i}
                  size={20}
                  className={cn(
                    i <= Math.round(summary.averageRating)
                      ? "fill-current text-[#F5C242]"
                      : "fill-slate-100 text-slate-200"
                  )}
                />
              ))}
            </div>

            <p className="mt-2.5 text-xs sm:text-sm font-medium text-slate-500">
              {summary.totalReviews > 0 ? (
                <>
                  {t("reviews.basedOn")}{" "}
                  <strong className="font-bold text-slate-800">
                    {summary.totalReviews} {summary.totalReviews > 1 ? t("reviews.reviews") : t("reviews.review")}
                  </strong>
                </>
              ) : (
                locale === "ar" ? "لا توجد تقييمات مسجلة بعد" : "Aucun avis client pour le moment"
              )}
            </p>

            {summary.totalReviews > 0 && (
              <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full border border-[#CFE3E0] bg-[#F3F8F7] px-3 py-1 text-xs font-bold text-[#1A3C34]">
                <BadgeCheck aria-hidden="true" size={15} strokeWidth={1.6} className="shrink-0 text-[#2E6F65]" />
                <span>{summary.recommendPercentage}% {t("reviews.recommended")}</span>
              </div>
            )}
          </div>

          {/* Right Column (End in RTL/LTR): 5-to-1 Star Progress Bars */}
          <div className="lg:col-span-7 flex flex-col gap-1">
            {([5, 4, 3, 2, 1] as const).map((starNum) => {
              const count = summary.starCounts[starNum];
              const pct = summary.starPercentages[starNum];

              return (
                <button
                  key={starNum}
                  type="button"
                  aria-pressed={ratingFilter === starNum}
                  aria-controls={reviewListId}
                  onClick={() => toggleRatingFilter(starNum)}
                  className={cn(
                    "flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-lg border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]",
                    ratingFilter === starNum
                      ? "border-[#2E6F65]/50 bg-[#2E6F65]/10"
                      : "border-transparent hover:border-[#2E6F65]/20 hover:bg-[#2E6F65]/5"
                  )}
                >
                  <span className="flex w-8 shrink-0 items-center justify-end gap-1 font-bold text-slate-700 tabular-nums">
                    <span>{starNum}<span className="sr-only"> {t(starNum === 1 ? "reviews.star" : "reviews.stars")}</span></span>
                    <Star aria-hidden="true" size={13} fill="currentColor" className="shrink-0 text-[#E7B84B]" />
                  </span>

                  {/* Progress Bar Track */}
                  <span aria-hidden="true" className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200/80">
                    <span
                      className="block h-full rounded-full bg-[#E7B84B] transition-[width] duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </span>

                  <span className="w-8 shrink-0 text-end text-xs font-semibold text-slate-600 tabular-nums">
                    {count}<span className="sr-only"> {t(count === 1 ? "reviews.review" : "reviews.reviews")}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {!isLoading && reviews.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
          <label htmlFor={`${reviewListId}-sort`} className="text-xs font-semibold text-[#2E6F65] sm:text-sm">
            {labels.sort}
          </label>
          <div className="relative max-w-full">
            <select
              id={`${reviewListId}-sort`}
              value={reviewSort}
              onChange={(event) => {
                const nextSort = REVIEW_SORT_OPTIONS.find((option) => option === event.target.value);
                if (!nextSort || nextSort === reviewSort) return;
                setReviewSort(nextSort);
                setVisibleCount(REVIEW_PAGE_SIZE);
              }}
              className="min-h-10 max-w-full cursor-pointer appearance-none rounded-full border border-[#2E6F65]/35 bg-white ps-3 pe-9 text-xs font-semibold text-[#2E6F65] hover:border-[#2E6F65] focus:border-[#2E6F65] focus:outline-2 focus:outline-offset-2 focus:outline-[#2E6F65] sm:text-sm"
            >
              {REVIEW_SORT_OPTIONS.map((option) => (
                <option key={option} value={option}>{labels[option]}</option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-[#2E6F65]" />
          </div>
        </div>
      )}

      {isLoading ? (
        <div id={reviewListId} className="py-12 grid place-items-center">
          <div className="flex flex-col items-center gap-2">
            <LoaderCircle size={24} className="animate-spin text-[#4b9797]" />
            <p className="text-xs text-slate-500">
              {locale === "ar" ? "جاري تحميل التقييمات..." : "Chargement des avis..."}
            </p>
          </div>
        </div>
      ) : ratingFilter !== null && sortedReviews.length === 0 ? (
        <p id={reviewListId} role="status" className="rounded-2xl border border-[#2E6F65]/20 bg-white px-6 py-8 text-center text-sm text-slate-600">
          {labels.emptyRating}
        </p>
      ) : reviews.length === 0 ? (
        /* Empty State */
        <div id={reviewListId} className="border border-dashed border-slate-200 rounded-2xl p-8 sm:p-12 text-center bg-white shadow-sm">
          <div className="grid size-12 place-items-center rounded-2xl bg-[#4b9797]/10 mx-auto text-[#4b9797] mb-3">
            <MessageSquare size={22} />
          </div>
          <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900">
            {t("reviews.empty")}
          </h3>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            {t("reviews.emptySub")}
          </p>
          <button
            type="button"
            onClick={() => setIsFormOpen(true)}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#2E6F65] hover:bg-[#245951] text-white text-xs sm:text-sm font-bold shadow-sm hover:shadow-md transition-all cursor-pointer"
          >
            <PenLine size={14} />
            <span>{t("reviews.write")}</span>
          </button>
        </div>
      ) : (
        <div id={reviewListId} className="grid grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-3 lg:grid-cols-5">
          {sortedReviews.slice(0, visibleCount).map((rev) => {
            const isAr = locale === "ar";
            const ownership = ownedTokens[rev.id];
            const remainingEditMs = ownership
              ? getRemainingEditMs(rev.created_at, ownership.createdAt, nowMs)
              : 0;
            const canEdit = Boolean(ownership?.token && nowMs > 0 && remainingEditMs > 0);
            const countdownLabel = formatEditCountdown(remainingEditMs);
            const formattedDate = formatReviewDate(rev.created_at, locale);
            const isEditing = editingReviewId === rev.id;
            const bottomTag = rev.author_role
              ? `${rev.author_role} • ${productTitle}`
              : productTitle;
            const totalEditPhotos = editExistingUrls.length + editNewPhotos.length;

            return (
              <article
                key={rev.id}
                dir={direction}
                className={cn(
                  "flex min-w-0 flex-col rounded-xl border bg-white p-2.5 shadow-xs [overflow-wrap:anywhere] sm:p-3",
                  isEditing
                    ? "col-span-full border-[#2E6F65]/45 text-start sm:p-5"
                    : "items-start border-[#2E6F65]/15 text-start"
                )}
              >
                {isEditing ? (
                  <form
                    onSubmit={(e) => void handleSaveEdit(e, rev.id)}
                    className="space-y-4 w-full"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <h4
                        className={cn(
                          "font-display font-bold text-base sm:text-lg text-[#1A3C34]",
                          isAr && "font-sans"
                        )}
                      >
                        {isAr ? "تعديل تقييمك" : "Modifier votre avis"}
                      </h4>
                      <span
                        dir="ltr"
                        className="rounded-full bg-[#4b9797]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#4b9797] tabular-nums"
                      >
                        {countdownLabel}
                      </span>
                    </div>

                    {editError && (
                      <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-700">
                        {editError}
                      </div>
                    )}

                    {/* Inline Star Rating Selector */}
                    <div>
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                        {t("reviews.ratingLabel")}
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((starValue) => {
                          const isActive =
                            (editHoverRating || editRating) >= starValue;
                          return (
                            <button
                              type="button"
                              key={starValue}
                              onMouseEnter={() => setEditHoverRating(starValue)}
                              onMouseLeave={() => setEditHoverRating(0)}
                              onClick={() => setEditRating(starValue)}
                              aria-label={`${starValue} / 5`}
                              className="p-0.5 rounded-md hover:scale-110 transition-transform cursor-pointer"
                            >
                              <Star
                                size={22}
                                className={cn(
                                  "transition-colors",
                                  isActive
                                    ? "fill-current text-[#F5C242]"
                                    : "text-slate-300 fill-transparent"
                                )}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Inline Author Name & Optional Role */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                          {t("reviews.nameLabel")} *
                        </label>
                        <input
                          type="text"
                          required
                          value={editAuthorName}
                          onChange={(e) => setEditAuthorName(e.target.value)}
                          className="w-full h-9 px-3 text-xs sm:text-sm rounded-xl border border-slate-200 bg-[#FBF9F5] focus:bg-white focus:border-[#4b9797] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                          {t("reviews.roleLabel")}
                        </label>
                        <input
                          type="text"
                          value={editAuthorRole}
                          onChange={(e) => setEditAuthorRole(e.target.value)}
                          className="w-full h-9 px-3 text-xs sm:text-sm rounded-xl border border-slate-200 bg-[#FBF9F5] focus:bg-white focus:border-[#4b9797] focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Inline Comment Textarea */}
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                        {t("reviews.commentLabel")} *
                      </label>
                      <textarea
                        required
                        rows={4}
                        value={editComment}
                        onChange={(e) => setEditComment(e.target.value)}
                        className="w-full p-3 text-xs sm:text-sm rounded-xl border border-slate-200 bg-[#FBF9F5] focus:bg-white focus:border-[#4b9797] focus:outline-none resize-y"
                      />
                    </div>

                    {/* Inline Multi-Photo Manager (Max 3) */}
                    <div className="space-y-2">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {isAr
                          ? `الصور (${totalEditPhotos}/3)`
                          : `Photos (${totalEditPhotos}/3)`}
                      </span>

                      <input
                        ref={editFileInputRef}
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleEditImagesSelect(e)}
                        className="sr-only"
                      />

                      {totalEditPhotos > 0 && (
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {editExistingUrls.map((url, idx) => (
                            <div key={`existing-${idx}`} className="relative">
                              <img
                                src={url}
                                alt={`Photo ${idx + 1}`}
                                className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveEditExistingUrl(url)}
                                aria-label={isAr ? "إزالة الصورة" : "Supprimer la photo"}
                                className="absolute -top-2 -end-2 grid size-5 place-items-center rounded-full bg-white border border-slate-200 text-slate-600 hover:text-rose-600 shadow-xs cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ))}

                          {editNewPhotos.map((photo, idx) => (
                            <div key={photo.id} className="relative">
                              <img
                                src={photo.previewUrl}
                                alt={`Nouvelle photo ${idx + 1}`}
                                className="w-16 h-16 rounded-xl object-cover border border-[#4b9797]/40"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveEditNewPhoto(photo.id)}
                                aria-label={isAr ? "إزالة الصورة" : "Supprimer la photo"}
                                className="absolute -top-2 -end-2 grid size-5 place-items-center rounded-full bg-white border border-slate-200 text-slate-600 hover:text-rose-600 shadow-xs cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {isEditCompressing && (
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#4b9797]">
                          <LoaderCircle size={15} className="animate-spin" />
                          <span>
                            {isAr
                              ? "جاري تحسين الصور..."
                              : "Optimisation des images..."}
                          </span>
                        </div>
                      )}

                      {totalEditPhotos < MAX_REVIEW_IMAGES && !isEditCompressing && (
                        <button
                          type="button"
                          onClick={() => editFileInputRef.current?.click()}
                          className="inline-flex items-center gap-2 rounded-xl border border-dashed border-[#4b9797]/45 bg-[#FBF9F5] hover:border-[#4b9797] px-3 py-2 text-xs font-semibold text-[#1A3C34] transition-colors cursor-pointer"
                        >
                          <ImagePlus size={15} className="text-[#4b9797]" />
                          <span>
                            {isAr
                              ? `إضافة صور (${totalEditPhotos}/3)`
                              : `Ajouter des photos (${totalEditPhotos}/3)`}
                          </span>
                        </button>
                      )}

                      {editPhotoNotice && (
                        <p className="text-xs font-semibold text-[#ff3500]">
                          {editPhotoNotice}
                        </p>
                      )}
                    </div>

                    {/* Save & Cancel Buttons */}
                    <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={cancelEditingReview}
                        disabled={isSavingEdit}
                        className="px-4 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isAr ? "إلغاء" : "Annuler"}
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingEdit || isEditCompressing}
                        className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#4b9797] hover:bg-[#3a7d7d] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSavingEdit && <LoaderCircle size={13} className="animate-spin" />}
                        <span>
                          {isSavingEdit
                            ? isAr
                              ? "جاري الحفظ..."
                              : "Enregistrement..."
                            : isAr
                            ? "حفظ"
                            : "Enregistrer"}
                        </span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div
                      className="mb-2 flex items-center gap-0.5"
                      role="img"
                      aria-label={`${rev.rating} / 5`}
                    >
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          aria-hidden="true"
                          className={cn(
                            "size-3.5 shrink-0 sm:size-4",
                            i < rev.rating
                              ? "fill-current text-[#F5C242]"
                              : "fill-slate-200/70 text-slate-200"
                          )}
                        />
                      ))}
                    </div>

                    <h4
                      dir="auto"
                      className={cn(
                        "mb-1 w-full font-display text-sm font-bold text-[#1A3C34] sm:text-base",
                        isAr && "font-sans"
                      )}
                    >
                      {rev.author_name}
                    </h4>

                    <ReviewComment comment={rev.comment} isAr={isAr} />

                    {/* Optional Customer Multi-Photo Thumbnails (1 to 3) */}
                    {(() => {
                      const reviewImages = getReviewImages(rev);
                      if (reviewImages.length === 0) return null;
                      return (
                        <div className="mb-3 grid w-full grid-cols-3 gap-1.5">
                          {reviewImages.map((imgUrl, idx) => (
                            <button
                              key={`${rev.id}-img-${idx}`}
                              type="button"
                              onClick={() =>
                                setLightboxState({ images: reviewImages, index: idx })
                              }
                              aria-label={
                                isAr
                                  ? `تكبير الصورة ${idx + 1} لتقييم ${rev.author_name}`
                                  : `Agrandir la photo ${idx + 1} de l'avis de ${rev.author_name}`
                              }
                              className="min-w-0 cursor-zoom-in rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]"
                            >
                              <img
                                src={imgUrl}
                                alt={
                                  isAr
                                    ? `صورة تقييم ${rev.author_name} (${idx + 1})`
                                    : `Photo de l'avis de ${rev.author_name} (${idx + 1})`
                                }
                                loading="lazy"
                                decoding="async"
                                className="aspect-square w-full rounded-md border border-slate-200 object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      );
                    })()}

                    <div className="mt-auto flex w-full flex-col items-start gap-1.5 border-t border-slate-200/80 pt-2 font-sans text-xs text-slate-600">
                      <div className="flex w-full flex-wrap items-center gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          {rev.is_verified && (
                            <BadgeCheck
                              size={15}
                              role="img"
                              className="shrink-0 text-[#2E6F65]"
                              aria-label={t("reviews.verified")}
                            />
                          )}
                          <span dir="auto" className="min-w-0">{bottomTag}</span>
                        </span>

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => startEditingReview(rev)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#4B9393]/30 bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#4B9393] hover:bg-[#4B9393] hover:text-white transition-colors cursor-pointer tabular-nums"
                          >
                            <Pencil size={11} aria-hidden="true" />
                            <span>
                              {isAr
                                ? `تعديل (${countdownLabel})`
                                : `Modifier (${countdownLabel})`}
                            </span>
                          </button>
                        )}
                      </div>

                      {formattedDate && (
                        <time
                          dateTime={rev.created_at}
                          className="text-xs font-normal text-slate-500"
                        >
                          {formattedDate}
                        </time>
                      )}
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {!isLoading && remainingReviews > 0 && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            aria-controls={reviewListId}
            onClick={() => setVisibleCount((count) => count + REVIEW_PAGE_SIZE)}
            className="inline-flex min-h-11 cursor-pointer flex-wrap items-center justify-center gap-2 rounded-full border border-[#2E6F65]/35 bg-white px-4 py-2 text-sm font-semibold text-[#2E6F65] transition-colors hover:border-[#2E6F65] hover:bg-[#2E6F65]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]"
          >
            {labels.more}
            <span className="rounded-full bg-[#2E6F65]/10 px-2 py-0.5 text-xs font-medium">
              {labels.remaining(remainingReviews.toLocaleString(locale))}
            </span>
          </button>
        </div>
      )}

      {/* Full-Screen Multi-Image Lightbox Preview */}
      {lightboxState && lightboxState.images.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === "ar" ? "عرض صور التقييم" : "Aperçu des photos"}
          onClick={() => setLightboxState(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <button
            type="button"
            onClick={() => setLightboxState(null)}
            aria-label={locale === "ar" ? "إغلاق" : "Fermer"}
            className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>

          {lightboxState.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index:
                            (prev.index - 1 + prev.images.length) %
                            prev.images.length,
                        }
                      : null
                  );
                }}
                aria-label={locale === "ar" ? "الصورة السابقة" : "Photo précédente"}
                className="absolute start-3 sm:start-6 top-1/2 -translate-y-1/2 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 hover:bg-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft
                  size={22}
                  className={cn(locale === "ar" && "rotate-180")}
                />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index: (prev.index + 1) % prev.images.length,
                        }
                      : null
                  );
                }}
                aria-label={locale === "ar" ? "الصورة التالية" : "Photo suivante"}
                className="absolute end-3 sm:end-6 top-1/2 -translate-y-1/2 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 hover:bg-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight
                  size={22}
                  className={cn(locale === "ar" && "rotate-180")}
                />
              </button>
            </>
          )}

          <div
            className="flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxState.images[lightboxState.index]}
              alt={
                locale === "ar"
                  ? `صورة تقييم العميل (${lightboxState.index + 1}/${lightboxState.images.length})`
                  : `Photo du client (${lightboxState.index + 1}/${lightboxState.images.length})`
              }
              className="max-h-[82vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
            />
            {lightboxState.images.length > 1 && (
              <span
                dir="ltr"
                className="rounded-full bg-white/15 px-3.5 py-1 text-xs font-bold text-white tabular-nums"
              >
                {lightboxState.index + 1} / {lightboxState.images.length}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
