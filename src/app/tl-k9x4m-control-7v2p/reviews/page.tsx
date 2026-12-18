"use client";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  CheckCircle2,
  Download,
  Edit2,
  Eye,
  EyeOff,
  FileUp,
  LoaderCircle,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getReviewImages, type ProductReview } from "@/lib/reviews-service";
import type { AdminProduct } from "@/lib/cod-service";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { DataImportModal } from "@/components/admin/DataImportModal";
import { exportRowsToCsv } from "@/lib/data-transfer";

export default function AdminReviewsPage() {
  const router = useRouter();
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEditReviews = isSuperAdmin || permissions.reviews.edit;
  const canDeleteReviews = isSuperAdmin || permissions.reviews.delete;

  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedProductFilter, setSelectedProductFilter] = useState<string>("all");
  const [selectedRatingFilter, setSelectedRatingFilter] = useState<string>("all");
  const [selectedVisibilityFilter, setSelectedVisibilityFilter] = useState<
    "all" | "visible" | "hidden"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Modal State (Create & Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingReview, setEditingReview] = useState<ProductReview | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    index: number;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(
    null
  );

  const [formData, setFormData] = useState({
    productId: "",
    authorName: "",
    authorRole: "Parent",
    rating: 5,
    comment: "",
    isVerified: true,
    isActive: true,
  });

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Load reviews (including hidden for admin) & products
  const loadData = useCallback(async () => {
    try {
      const [reviewsRes, productsRes] = await Promise.all([
        fetch("/api/reviews?includeInactive=true", { cache: "no-store" }),
        fetch("/api/products?includeInactive=true", { cache: "no-store" }),
      ]);

      if (reviewsRes.ok) {
        const revData = await reviewsRes.json();
        if (Array.isArray(revData)) {
          setReviews(revData);
        }
      }

      if (productsRes.ok) {
        const prodData = await productsRes.json();
        if (Array.isArray(prodData)) {
          setProducts(prodData);
          if (prodData.length > 0) {
            setFormData((prev) => prev.productId ? prev : { ...prev, productId: prodData[0].id });
          }
        }
      }
    } catch (e) {
      console.error("loadData error:", e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function handleExportReviewsCsv() {
    if (filtered.length === 0) {
      showToast("Aucun avis à exporter.", "error");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    exportRowsToCsv(
      `teflook-avis-${stamp}.csv`,
      [
        { key: "id", header: "ID", accessor: (r) => r.id },
        { key: "product_id", header: "Produit ID", accessor: (r) => r.product_id || "" },
        { key: "product_handle", header: "Handle Produit", accessor: (r) => r.product_handle || "" },
        { key: "author_name", header: "Auteur", accessor: (r) => r.author_name },
        { key: "author_role", header: "Rôle / Ville", accessor: (r) => r.author_role || "" },
        { key: "rating", header: "Note", accessor: (r) => r.rating },
        { key: "comment", header: "Commentaire", accessor: (r) => r.comment },
        {
          key: "is_verified",
          header: "Vérifié",
          accessor: (r) => (r.is_verified === false ? "Non" : "Oui"),
        },
        {
          key: "is_active",
          header: "Visible",
          accessor: (r) => (r.is_active === false ? "Masqué" : "Visible"),
        },
        { key: "created_at", header: "Date", accessor: (r) => r.created_at || "" },
      ],
      filtered
    );
    showToast(`${filtered.length} avis exporté(s) en CSV UTF-8.`);
  }

  function openCreateModal() {
    setEditingReview(null);
    setFormData({
      productId: products[0]?.id || "",
      authorName: "",
      authorRole: "Parent",
      rating: 5,
      comment: "",
      isVerified: true,
      isActive: true,
    });
    setModalOpen(true);
  }

  function openEditModal(rev: ProductReview) {
    setEditingReview(rev);
    setFormData({
      productId: rev.product_id || products[0]?.id || "",
      authorName: rev.author_name || "",
      authorRole: rev.author_role || "Parent",
      rating: rev.rating || 5,
      comment: rev.comment || "",
      isVerified: rev.is_verified !== false,
      isActive: rev.is_active !== false,
    });
    setModalOpen(true);
  }

  async function handleToggleVisibility(id: string, currentActive: boolean | undefined) {
    if (!canEditReviews) return;
    const prevActive = currentActive !== false;
    const newActive = !prevActive;

    setReviews((prev) =>
      prev.map((r) => (r.id === id ? { ...r, is_active: newActive } : r))
    );

    try {
      const res = await adminFetch("/api/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, is_active: newActive }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || data?.error) {
        setReviews((prev) =>
          prev.map((r) => (r.id === id ? { ...r, is_active: prevActive } : r))
        );
        showToast(data?.error || "Erreur lors de la mise à jour de la visibilité.", "error");
        return;
      }

      if (data?.review) {
        setReviews((prev) => prev.map((r) => (r.id === id ? data.review : r)));
      }
      showToast(
        newActive
          ? "Avis affiché sur la boutique (Visible)."
          : "Avis masqué de la boutique."
      );
      router.refresh();
    } catch {
      setReviews((prev) =>
        prev.map((r) => (r.id === id ? { ...r, is_active: prevActive } : r))
      );
      showToast("Erreur réseau lors de la mise à jour.", "error");
    }
  }

  async function handleToggleVerified(id: string, currentStatus: boolean | undefined) {
    if (!canEditReviews) return;
    const prevStatus = Boolean(currentStatus);
    const newStatus = !prevStatus;

    setReviews((prev) =>
      prev.map((r) => (r.id === id ? { ...r, is_verified: newStatus } : r))
    );

    try {
      const res = await adminFetch("/api/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, is_verified: newStatus }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || data?.error) {
        setReviews((prev) =>
          prev.map((r) => (r.id === id ? { ...r, is_verified: prevStatus } : r))
        );
        showToast(data?.error || "Erreur lors de la mise à jour.", "error");
        return;
      }

      showToast("Statut acheteur vérifié mis à jour.");
      router.refresh();
    } catch {
      setReviews((prev) =>
        prev.map((r) => (r.id === id ? { ...r, is_verified: prevStatus } : r))
      );
      showToast("Erreur réseau.", "error");
    }
  }

  async function handleDelete(id: string, author: string) {
    if (window.confirm(`Supprimer définitivement l'avis de "${author}" ?`)) {
      const prevReviews = reviews;
      setReviews((prev) => prev.filter((r) => r.id !== id));
      try {
        const res = await adminFetch(`/api/reviews?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && !data?.error) {
          showToast(`Avis de "${author}" supprimé avec succès.`);
          router.refresh();
        } else {
          setReviews(prevReviews);
          showToast(data?.error || "Erreur lors de la suppression.", "error");
        }
      } catch {
        setReviews(prevReviews);
        showToast("Erreur réseau lors de la suppression.", "error");
      }
    }
  }

  async function handleSaveReview(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.productId || !formData.authorName.trim() || !formData.comment.trim()) {
      showToast("Veuillez renseigner tous les champs obligatoires.", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const selectedProd = products.find((p) => p.id === formData.productId);

      if (editingReview) {
        const res = await adminFetch("/api/reviews", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingReview.id,
            productId: formData.productId,
            productHandle: selectedProd?.handle || editingReview.product_handle || formData.productId,
            authorName: formData.authorName.trim(),
            authorRole: formData.authorRole.trim() || "Parent",
            rating: Number(formData.rating),
            comment: formData.comment.trim(),
            isVerified: formData.isVerified,
            isActive: formData.isActive,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.error || !data?.review) {
          showToast(data?.error || "Erreur lors de la mise à jour de l'avis.", "error");
          return;
        }

        setReviews((prev) =>
          prev.map((r) => (r.id === editingReview.id ? data.review : r))
        );
        setModalOpen(false);
        setEditingReview(null);
        showToast("Avis mis à jour avec succès !");
        router.refresh();
      } else {
        const res = await adminFetch("/api/reviews", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productId: formData.productId,
            productHandle: selectedProd?.handle || formData.productId,
            authorName: formData.authorName.trim(),
            authorRole: formData.authorRole.trim() || "Parent",
            rating: Number(formData.rating),
            comment: formData.comment.trim(),
            isVerified: formData.isVerified,
            isActive: formData.isActive,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success && data.review) {
          setReviews((prev) => [data.review, ...prev]);
          setModalOpen(false);
          showToast("Nouvel avis enregistré avec succès !");
          router.refresh();
        } else {
          showToast(data.error || "Erreur lors de l'enregistrement de l'avis.", "error");
        }
      }
    } catch {
      showToast("Erreur réseau lors de l'enregistrement.", "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  // Filter reviews
  const filtered = reviews.filter((r) => {
    const matchProduct =
      selectedProductFilter === "all" ||
      r.product_id === selectedProductFilter ||
      r.product_handle === selectedProductFilter;

    const matchRating =
      selectedRatingFilter === "all" || String(r.rating) === selectedRatingFilter;

    const isVisible = r.is_active !== false;
    const matchVisibility =
      selectedVisibilityFilter === "all" ||
      (selectedVisibilityFilter === "visible" && isVisible) ||
      (selectedVisibilityFilter === "hidden" && !isVisible);

    const query = searchQuery.trim().toLowerCase();
    const matchSearch =
      !query ||
      r.author_name.toLowerCase().includes(query) ||
      r.comment.toLowerCase().includes(query) ||
      (r.author_role && r.author_role.toLowerCase().includes(query));

    return matchProduct && matchRating && matchVisibility && matchSearch;
  });

  const averageRating =
    reviews.length > 0
      ? (reviews.reduce((sum, r) => sum + (r.rating || 5), 0) / reviews.length).toFixed(1)
      : "0.0";

  const verifiedCount = reviews.filter((r) => r.is_verified).length;
  const visibleCount = reviews.filter((r) => r.is_active !== false).length;
  const hiddenCount = reviews.length - visibleCount;

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white transition-all animate-in fade-in slide-in-from-top-4 ${
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          }`}
        >
          {toast.type === "error" ? <X size={18} /> : <CheckCircle2 size={18} />}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-2 hover:opacity-80 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            Avis clients ({reviews.length})
          </h1>
        </div>

        <div className="admin-page-actions flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            type="button"
            variant="outline"
            disabled={filtered.length === 0}
            onClick={handleExportReviewsCsv}
            className="rounded-xl text-xs sm:text-sm gap-1.5 cursor-pointer"
          >
            <Download size={15} />
            Exporter CSV ({filtered.length})
          </Button>
          {canEditReviews && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportModalOpen(true)}
              className="rounded-xl text-xs sm:text-sm gap-1.5 border-[#2A7B7B]/35 text-[#2A7B7B] hover:bg-[#2A7B7B]/10 cursor-pointer"
            >
              <FileUp size={15} />
              Importer CSV
            </Button>
          )}
          {canEditReviews && (
            <Button
              onClick={openCreateModal}
              className="bg-brand-teal hover:bg-[#3d7d7d] text-white rounded-xl shadow-xs cursor-pointer"
            >
              <Plus size={16} className="mr-1.5" />
              Ajouter un avis
            </Button>
          )}
        </div>
      </div>

      {!canEditReviews && <AdminReadOnlyBanner />}

      {/* Metrics Banner */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card min-w-0 p-3.5 md:p-4 shadow-xs">
          <p className="admin-kpi-label block text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Note moyenne
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="admin-kpi-value font-display text-2xl font-extrabold text-[#1A2D2A] tabular-nums">
              {averageRating}
            </span>
            <span className="text-sm font-semibold text-muted-foreground">/ 5</span>
            <div className="flex items-center text-[#ffbf00] ml-2">
              <Star size={16} fill="currentColor" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card min-w-0 p-3.5 md:p-4 shadow-xs">
          <p className="admin-kpi-label block text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Avis visibles
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="admin-kpi-value font-display text-2xl font-extrabold text-[#1A2D2A] tabular-nums">
              {visibleCount}
            </span>
            <span className="hidden items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 sm:inline-flex">
              <Eye size={12} /> Visibles
            </span>
            {hiddenCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200 px-2.5 py-0.5 text-xs font-bold">
                <EyeOff size={12} /> {hiddenCount} masqué{hiddenCount > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card min-w-0 p-3.5 md:p-4 shadow-xs">
          <p className="admin-kpi-label block text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Avis Vérifiés
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="admin-kpi-value font-display text-2xl font-extrabold text-emerald-700 tabular-nums">
              {verifiedCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold">
              <BadgeCheck size={13} className="text-emerald-600" />
              {reviews.length > 0 ? Math.round((verifiedCount / reviews.length) * 100) : 0}% du total
            </span>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3 rounded-2xl border border-border bg-card">
        {/* Search */}
        <div className="relative flex-1 max-w-sm">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            placeholder="Rechercher par auteur ou mot-clé..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-border bg-[#FBF9F5] focus:bg-white focus:outline-none"
          />
        </div>

        {/* Dropdowns */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedVisibilityFilter}
            onChange={(e) =>
              setSelectedVisibilityFilter(e.target.value as "all" | "visible" | "hidden")
            }
            aria-label="Filtrer par visibilité"
            className="h-9 px-3 text-xs font-semibold rounded-xl border border-border bg-[#FBF9F5] focus:outline-none"
          >
            <option value="all">Visibles &amp; Masqués ({reviews.length})</option>
            <option value="visible">Visibles uniquement ({visibleCount})</option>
            <option value="hidden">Masqués uniquement ({hiddenCount})</option>
          </select>

          <select
            value={selectedProductFilter}
            onChange={(e) => setSelectedProductFilter(e.target.value)}
            aria-label="Filtrer par produit"
            className="h-9 px-3 text-xs font-semibold rounded-xl border border-border bg-[#FBF9F5] focus:outline-none max-w-[200px]"
          >
            <option value="all">Tous les produits ({products.length})</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <select
            value={selectedRatingFilter}
            onChange={(e) => setSelectedRatingFilter(e.target.value)}
            aria-label="Filtrer par note"
            className="h-9 px-3 text-xs font-semibold rounded-xl border border-border bg-[#FBF9F5] focus:outline-none"
          >
            <option value="all">Toutes les notes</option>
            <option value="5">5 étoiles</option>
            <option value="4">4 étoiles</option>
            <option value="3">3 étoiles</option>
            <option value="2">2 étoiles</option>
            <option value="1">1 étoile</option>
          </select>
        </div>
      </div>

      {/* Reviews Cards List */}
      {isLoading ? (
        <div className="py-14 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-brand-teal" />
          <p className="mt-2 text-xs text-muted-foreground font-semibold">
            Chargement des avis...
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center bg-card">
          <MessageSquare size={32} className="mx-auto text-muted-foreground/60 mb-3" />
          <h3 className="font-display text-base font-bold text-foreground">
            Aucun avis trouvé
          </h3>
          <p className="mt-1 text-xs text-muted-foreground max-w-sm mx-auto">
            {reviews.length === 0
              ? "Aucun avis parent enregistré dans la base de données pour l'instant."
              : "Aucun avis ne correspond aux filtres sélectionnés."}
          </p>
          {canEditReviews && (
            <Button
              onClick={openCreateModal}
              size="sm"
              className="mt-4 bg-brand-teal hover:bg-[#3d7d7d] text-white rounded-xl text-xs cursor-pointer"
            >
              <Plus size={13} className="mr-1" /> Ajouter le premier avis
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
          {filtered.map((rev) => {
            const matchedProduct = products.find(
              (p) => p.id === rev.product_id || p.handle === rev.product_handle
            );
            const dateFormatted = rev.created_at
              ? new Date(rev.created_at).toLocaleDateString("fr-FR", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })
              : "";
            const isVisible = rev.is_active !== false;

            return (
              <div
                key={rev.id}
                className={`rounded-2xl border p-3.5 shadow-xs transition-all md:p-5 flex flex-col justify-between hover:shadow-md ${
                  isVisible
                    ? "border-border bg-card"
                    : "border-slate-200 bg-slate-50/70 opacity-85"
                }`}
              >
                <div>
                  {/* Header Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-foreground text-sm">
                          {rev.author_name}
                        </span>
                        {rev.author_role && (
                          <span className="text-[11px] font-semibold text-brand-teal">
                            ({rev.author_role})
                          </span>
                        )}

                        {rev.is_verified && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-300/80 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <BadgeCheck size={12} className="text-emerald-600" />
                            <span>Vérifié</span>
                          </span>
                        )}

                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            isVisible
                              ? "bg-teal-50 text-teal-800 border-teal-200"
                              : "bg-slate-200/80 text-slate-600 border-slate-300"
                          }`}
                        >
                          {isVisible ? <Eye size={11} /> : <EyeOff size={11} />}
                          {isVisible ? "Visible" : "Masqué"}
                        </span>
                      </div>

                      {/* Stars & Product Title */}
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <div className="flex items-center text-[#ffbf00]">
                          {[...Array(5)].map((_, i) => (
                            <Star
                              key={i}
                              size={13}
                              fill={i < rev.rating ? "currentColor" : "none"}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] font-bold text-muted-foreground">
                          · {matchedProduct?.title || rev.product_handle || rev.product_id}
                        </span>
                      </div>
                    </div>

                    <span className="text-[10px] text-muted-foreground shrink-0 font-medium">
                      {dateFormatted}
                    </span>
                  </div>

                  {/* Comment */}
                  <p className="mt-3 text-xs text-foreground/85 leading-relaxed italic bg-secondary/30 p-3 rounded-xl border border-border/50">
                    « {rev.comment} »
                  </p>

                  {/* Customer Review Photo Thumbnails */}
                  {(() => {
                    const reviewImages = getReviewImages(rev);
                    if (reviewImages.length === 0) return null;
                    return (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {reviewImages.map((imgUrl, idx) => (
                          <button
                            key={`${rev.id}-admin-img-${idx}`}
                            type="button"
                            onClick={() =>
                              setLightboxState({ images: reviewImages, index: idx })
                            }
                            aria-label={`Voir la photo ${idx + 1} de ${rev.author_name}`}
                            className="group/thumb rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal cursor-zoom-in"
                          >
                            <img
                              src={imgUrl}
                              alt={`Photo ${idx + 1} de l'avis de ${rev.author_name}`}
                              loading="lazy"
                              decoding="async"
                              className="w-16 h-16 rounded-xl object-cover border border-border shadow-2xs transition-transform duration-200 group-hover/thumb:scale-105"
                            />
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {/* Bottom Actions */}
                <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Instant Visibility Toggle Switch Button */}
                    <button
                      type="button"
                      disabled={!canEditReviews}
                      onClick={() => handleToggleVisibility(rev.id, rev.is_active)}
                      aria-pressed={isVisible}
                      title={
                        isVisible
                          ? "Masquer cet avis de la boutique"
                          : "Rendre cet avis visible sur la boutique"
                      }
                      className={`inline-flex items-center gap-2 h-7 px-2.5 rounded-lg border text-[11px] font-bold transition-colors ${
                        canEditReviews ? "cursor-pointer" : "cursor-not-allowed opacity-70"
                      } ${
                        isVisible
                          ? "border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100"
                          : "border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      <span
                        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                          isVisible ? "bg-teal-600" : "bg-slate-400"
                        }`}
                      >
                        <span
                          className={`inline-block size-3 transform rounded-full bg-white shadow transition-transform ${
                            isVisible ? "translate-x-3.5" : "translate-x-0.5"
                          }`}
                        />
                      </span>
                      <span>{isVisible ? "Visible" : "Masqué"}</span>
                    </button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canEditReviews}
                      onClick={() => handleToggleVerified(rev.id, rev.is_verified)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-bold ${
                        canEditReviews ? "cursor-pointer" : "cursor-not-allowed opacity-75"
                      } ${
                        rev.is_verified
                          ? "border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <ShieldCheck size={13} className="mr-1" />
                      {rev.is_verified ? "Vérifié ✓" : "Non vérifié"}
                    </Button>
                  </div>

                  <div className="flex items-center gap-1">
                    {canEditReviews && (
                      <button
                        type="button"
                        onClick={() => openEditModal(rev)}
                        className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:text-brand-teal hover:bg-brand-mist/50 transition-colors cursor-pointer"
                        title="Modifier cet avis"
                      >
                        <Edit2 size={14} />
                      </button>
                    )}

                    {canDeleteReviews && (
                      <button
                        type="button"
                        onClick={() => handleDelete(rev.id, rev.author_name)}
                        className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Supprimer cet avis"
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

      {/* LIGHTBOX PREVIEW MODAL */}
      {lightboxState && lightboxState.images.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxState(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxState(null)}
            aria-label="Fermer l'aperçu"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X size={20} />
          </button>
          <div
            className="flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxState.images[lightboxState.index]}
              alt="Photo de l'avis client"
              className="max-h-[82vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
            />
            {lightboxState.images.length > 1 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setLightboxState((prev) =>
                      prev
                        ? {
                            ...prev,
                            index:
                              (prev.index - 1 + prev.images.length) % prev.images.length,
                          }
                        : null
                    )
                  }
                  className="px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold text-white cursor-pointer"
                >
                  Précédent
                </button>
                <span className="text-xs font-bold text-white tabular-nums">
                  {lightboxState.index + 1} / {lightboxState.images.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setLightboxState((prev) =>
                      prev
                        ? { ...prev, index: (prev.index + 1) % prev.images.length }
                        : null
                    )
                  }
                  className="px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold text-white cursor-pointer"
                >
                  Suivant
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ADD / EDIT REVIEW MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-border max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="font-display text-lg font-bold text-foreground">
                {editingReview ? "Modifier l'avis parent" : "Ajouter un avis parent"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveReview} className="mt-4 space-y-4">
              {/* Product Select */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Produit associé *
                </label>
                <select
                  required
                  value={formData.productId}
                  onChange={(e) => setFormData({ ...formData, productId: e.target.value })}
                  className="w-full h-10 px-3 text-xs sm:text-sm rounded-xl border border-border bg-[#FBF9F5] focus:outline-none"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.priceMad} MAD)
                    </option>
                  ))}
                </select>
              </div>

              {/* Author & Role */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Nom de l&apos;auteur *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Nadia Bennis"
                    value={formData.authorName}
                    onChange={(e) =>
                      setFormData({ ...formData, authorName: e.target.value })
                    }
                    className="w-full h-10 px-3 text-xs sm:text-sm rounded-xl border border-border bg-[#FBF9F5] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Profil / Rôle
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Maman de Rayan (6 ans)"
                    value={formData.authorRole}
                    onChange={(e) =>
                      setFormData({ ...formData, authorRole: e.target.value })
                    }
                    className="w-full h-10 px-3 text-xs sm:text-sm rounded-xl border border-border bg-[#FBF9F5] focus:outline-none"
                  />
                </div>
              </div>

              {/* Rating */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Note attribuée (1 à 5)
                </label>
                <select
                  value={formData.rating}
                  onChange={(e) =>
                    setFormData({ ...formData, rating: Number(e.target.value) })
                  }
                  className="w-full h-10 px-3 text-xs sm:text-sm rounded-xl border border-border bg-[#FBF9F5] focus:outline-none font-bold text-[#ffbf00]"
                >
                  <option value={5}>5 étoiles (Excellent)</option>
                  <option value={4}>4 étoiles (Très bien)</option>
                  <option value={3}>3 étoiles (Bien)</option>
                  <option value={2}>2 étoiles (Moyen)</option>
                  <option value={1}>1 étoile (Décevant)</option>
                </select>
              </div>

              {/* Visibility & Verified Toggles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({ ...prev, isActive: !prev.isActive }))
                  }
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    formData.isActive
                      ? "border-teal-300 bg-teal-50/70"
                      : "border-slate-200 bg-slate-50"
                  }`}
                >
                  <div>
                    <span className="block text-xs font-bold text-foreground">
                      Visibilité boutique
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {formData.isActive ? "Visible aux clients" : "Masqué du site"}
                    </span>
                  </div>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      formData.isActive ? "bg-teal-600" : "bg-slate-400"
                    }`}
                  >
                    <span
                      className={`inline-block size-3.5 transform rounded-full bg-white shadow transition-transform ${
                        formData.isActive ? "translate-x-4.5" : "translate-x-1"
                      }`}
                    />
                  </span>
                </button>

                <label
                  htmlFor="isVerifiedCheckbox"
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-[#FBF9F5] p-3 cursor-pointer"
                >
                  <div>
                    <span className="block text-xs font-bold text-foreground">
                      Acheteur Vérifié
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Affiche le badge vert
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    id="isVerifiedCheckbox"
                    checked={formData.isVerified}
                    onChange={(e) =>
                      setFormData({ ...formData, isVerified: e.target.checked })
                    }
                    className="size-4 rounded text-brand-teal focus:ring-brand-teal cursor-pointer"
                  />
                </label>
              </div>

              {/* Comment */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Commentaire / Témoignage *
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Partagez le retour d'expérience avec ce matériel..."
                  value={formData.comment}
                  onChange={(e) => setFormData({ ...formData, comment: e.target.value })}
                  className="w-full p-3 text-xs sm:text-sm rounded-xl border border-border bg-[#FBF9F5] focus:outline-none resize-y"
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl cursor-pointer"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="bg-brand-teal hover:bg-[#3d7d7d] text-white rounded-xl font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <LoaderCircle size={14} className="animate-spin mr-1.5" />
                      Enregistrement...
                    </>
                  ) : editingReview ? (
                    "Enregistrer les modifications"
                  ) : (
                    "Enregistrer l'avis"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DataImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        lockedEntity="reviews"
        onImported={(summary) => {
          setIsLoading(true);
          void loadData();
          showToast(
            `Avis : ${summary.insertedCount} ajouté(s), ${summary.updatedCount} mis à jour.`
          );
        }}
      />
    </div>
  );
}
