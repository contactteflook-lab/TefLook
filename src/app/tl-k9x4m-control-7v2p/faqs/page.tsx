"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit2,
  FileUp,
  Globe,
  HelpCircle,
  LoaderCircle,
  Package,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { DataImportModal } from "@/components/admin/DataImportModal";
import { exportRowsToCsv } from "@/lib/data-transfer";
import {
  ArabicFieldInput,
  ArabicFieldTextarea,
  useArabicKeyboard,
} from "@/components/admin/ArabicVirtualKeyboard";
import {
  ProductCombobox,
  ProductMultiSelectPicker,
} from "@/components/admin/ProductCombobox";
import { getAdminProducts, type AdminProduct } from "@/lib/cod-service";
import { cn } from "@/lib/utils";

interface FaqRecord {
  id: string;
  scope: "home" | "product";
  product_id: string | null;
  question_fr: string;
  question_ar: string;
  answer_fr: string;
  answer_ar: string;
  display_order: number;
  is_active: boolean;
  show_whatsapp_cta: boolean;
}

export default function AdminFaqsPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const arabicKbd = useArabicKeyboard();
  const canEdit = isSuperAdmin || permissions.products.edit;
  const canDelete = isSuperAdmin || permissions.products.delete;

  const [faqs, setFaqs] = useState<FaqRecord[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeScope, setActiveScope] = useState<"home" | "product">("home");
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [needsMigration, setNeedsMigration] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<FaqRecord | null>(null);
  const [faqToDelete, setFaqToDelete] = useState<FaqRecord | null>(null);
  const [deletingFaq, setDeletingFaq] = useState(false);
  const [form, setForm] = useState({
    scope: "home" as "home" | "product",
    product_ids: [] as string[],
    apply_to_all_products: false,
    question_fr: "",
    question_ar: "",
    answer_fr: "",
    answer_ar: "",
    display_order: "0",
    is_active: true,
    show_whatsapp_cta: false,
  });

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const localProducts = getAdminProducts();
      setProducts(localProducts);

      const [faqRes, prodRes] = await Promise.all([
        fetch("/api/faqs?includeInactive=true", { cache: "no-store" }),
        fetch("/api/products?includeInactive=true", { cache: "no-store" }),
      ]);
      const faqJson = await faqRes.json().catch(() => ({}));
      const prodJson = await prodRes.json().catch(() => null);

      if (Array.isArray(prodJson) && prodJson.length > 0) {
        setProducts(prodJson);
      }
      setFaqs(Array.isArray(faqJson?.faqs) ? faqJson.faqs : []);
      setNeedsMigration(Boolean(faqJson?.needsMigration));
    } catch {
      showToast("Erreur lors du chargement des FAQs.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredFaqs = useMemo(() => {
    return faqs.filter((f) => {
      if (f.scope !== activeScope) return false;
      if (activeScope === "product" && selectedProductId) {
        return f.product_id === selectedProductId || f.product_id === null;
      }
      return true;
    });
  }, [faqs, activeScope, selectedProductId]);

  const productTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) map.set(p.id, p.title);
    return map;
  }, [products]);

  function handleExportFaqsCsv() {
    if (faqs.length === 0) {
      showToast("Aucune FAQ à exporter.", "error");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    exportRowsToCsv(
      `teflook-faqs-${stamp}.csv`,
      [
        { key: "id", header: "ID", accessor: (f) => f.id },
        { key: "scope", header: "Scope", accessor: (f) => f.scope },
        { key: "product_id", header: "Produit ID", accessor: (f) => f.product_id || "" },
        { key: "question_fr", header: "Question FR", accessor: (f) => f.question_fr },
        { key: "answer_fr", header: "Réponse FR", accessor: (f) => f.answer_fr },
        { key: "question_ar", header: "Question AR", accessor: (f) => f.question_ar },
        { key: "answer_ar", header: "Réponse AR", accessor: (f) => f.answer_ar },
        { key: "display_order", header: "Ordre", accessor: (f) => f.display_order },
        {
          key: "is_active",
          header: "Actif",
          accessor: (f) => (f.is_active === false ? "Non" : "Oui"),
        },
      ],
      faqs
    );
    showToast(`${faqs.length} FAQ(s) exportée(s) en CSV UTF-8.`);
  }

  function openCreateModal() {
    setEditingFaq(null);
    setForm({
      scope: activeScope,
      product_ids:
        activeScope === "product" && selectedProductId ? [selectedProductId] : [],
      apply_to_all_products: activeScope === "product" && !selectedProductId,
      question_fr: "",
      question_ar: "",
      answer_fr: "",
      answer_ar: "",
      display_order: String(filteredFaqs.length + 1),
      is_active: true,
      show_whatsapp_cta: false,
    });
    setModalOpen(true);
  }

  function openEditModal(item: FaqRecord) {
    setEditingFaq(item);
    setForm({
      scope: item.scope,
      product_ids:
        item.scope === "product" && item.product_id ? [item.product_id] : [],
      apply_to_all_products: item.scope === "product" && !item.product_id,
      question_fr: item.question_fr,
      question_ar: item.question_ar || "",
      answer_fr: item.answer_fr,
      answer_ar: item.answer_ar || "",
      display_order: String(item.display_order ?? 0),
      is_active: item.is_active,
      show_whatsapp_cta: item.show_whatsapp_cta,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || saving) return;

    if (
      form.scope === "product" &&
      !form.apply_to_all_products &&
      form.product_ids.length === 0
    ) {
      showToast(
        "Veuillez sélectionner au moins un produit ou « Tous les produits ».",
        "error"
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(editingFaq ? { id: editingFaq.id } : {}),
        scope: form.scope,
        apply_to_all_products:
          form.scope === "product" ? form.apply_to_all_products : false,
        product_ids:
          form.scope === "product" && !form.apply_to_all_products
            ? form.product_ids
            : [],
        question_fr: form.question_fr,
        question_ar: form.question_ar,
        answer_fr: form.answer_fr,
        answer_ar: form.answer_ar,
        display_order: Number(form.display_order || 0),
        is_active: form.is_active,
        show_whatsapp_cta: form.show_whatsapp_cta,
      };

      const res = await fetch("/api/faqs", {
        method: editingFaq ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(json?.error || "Erreur lors de l'enregistrement.", "error");
        return;
      }

      const savedCount = Number(json?.count || 1);
      setModalOpen(false);
      if (editingFaq) {
        showToast(
          savedCount > 1
            ? `FAQ mise à jour et appliquée à ${savedCount} produits !`
            : "FAQ mise à jour !"
        );
      } else if (form.scope === "product" && form.apply_to_all_products) {
        showToast("FAQ globale ajoutée à tous les produits !");
      } else if (form.scope === "product" && savedCount > 1) {
        showToast(`FAQ ajoutée avec succès à ${savedCount} produits !`);
      } else {
        showToast("Nouvelle FAQ ajoutée !");
      }
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: FaqRecord) {
    if (!canEdit) return;
    const res = await fetch("/api/faqs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, is_active: !item.is_active }),
    });
    if (res.ok) {
      setFaqs((prev) =>
        prev.map((f) => (f.id === item.id ? { ...f, is_active: !f.is_active } : f))
      );
      showToast(!item.is_active ? "FAQ activée" : "FAQ masquée");
    }
  }

  async function handleConfirmDelete() {
    if (!canDelete || !faqToDelete || deletingFaq) return;
    setDeletingFaq(true);
    try {
      const res = await fetch(`/api/faqs?id=${encodeURIComponent(faqToDelete.id)}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        showToast(
          json?.error || "Erreur lors de la suppression de la FAQ.",
          "error"
        );
        return;
      }
      setFaqs((prev) => prev.filter((f) => f.id !== faqToDelete.id));
      setFaqToDelete(null);
      showToast("FAQ supprimée avec succès");
    } catch {
      showToast("Erreur réseau lors de la suppression de la FAQ.", "error");
    } finally {
      setDeletingFaq(false);
    }
  }

  return (
    <div className="space-y-6">
      {toast && (
        <div
          className={cn(
            "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs font-bold text-white",
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          )}
        >
          <CheckCircle2 size={16} />
          <span>{toast.message}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
            <HelpCircle size={26} className="text-[#3D998A]" />
            <span>Gestion des FAQs Dynamiques</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Gérez séparément les questions de la page d&apos;accueil et les FAQs spécifiques à chaque produit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={faqs.length === 0}
            onClick={handleExportFaqsCsv}
            className="rounded-xl text-xs sm:text-sm gap-1.5 cursor-pointer"
          >
            <Download size={15} />
            Exporter CSV ({faqs.length})
          </Button>
          {canEdit && (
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
          {canEdit && (
            <Button
              type="button"
              onClick={openCreateModal}
              className="bg-[#3D998A] hover:bg-[#2E7D70] text-white font-bold rounded-xl cursor-pointer"
            >
              <Plus size={16} className="mr-1.5" />
              Nouvelle FAQ
            </Button>
          )}
        </div>
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      {needsMigration && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
          La table <code className="font-mono font-bold">public.faqs</code> n&apos;est pas encore créée dans Supabase. Exécutez la migration{" "}
          <code className="font-mono font-bold">20261204010000_cms_inventory_faqs_coupons.sql</code> dans votre SQL Editor.
        </div>
      )}

      {/* Scope Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-border bg-card p-1">
          <button
            type="button"
            onClick={() => setActiveScope("home")}
            className={cn(
              "inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer",
              activeScope === "home"
                ? "bg-[#3D998A] text-white"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Globe size={14} />
            Page d&apos;accueil ({faqs.filter((f) => f.scope === "home").length})
          </button>
          <button
            type="button"
            onClick={() => setActiveScope("product")}
            className={cn(
              "inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer",
              activeScope === "product"
                ? "bg-[#3D998A] text-white"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Package size={14} />
            Par Produit ({faqs.filter((f) => f.scope === "product").length})
          </button>
        </div>

        {activeScope === "product" && (
          <ProductCombobox
            products={products}
            value={selectedProductId}
            onChange={setSelectedProductId}
            allOptionLabel="Tous les produits"
            placeholder="Tous les produits..."
            allowClear
            ariaLabel="Filtrer les FAQs par produit"
            className="w-full sm:w-80"
          />
        )}
      </div>

      {/* FAQ List */}
      {loading ? (
        <div className="py-12 grid place-items-center">
          <LoaderCircle size={26} className="animate-spin text-[#3D998A]" />
        </div>
      ) : filteredFaqs.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/60 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-foreground">
            Aucune FAQ configurée pour{" "}
            {activeScope === "home"
              ? "la page d'accueil"
              : productTitleById.get(selectedProductId) || "ce produit"}
            .
          </p>
          {canEdit && (
            <Button
              type="button"
              onClick={openCreateModal}
              variant="outline"
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              <Plus size={14} className="mr-1.5" />
              Ajouter une question
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFaqs.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-border bg-card p-5 shadow-xs flex flex-col sm:flex-row sm:items-start justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#3D998A]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#2E7D70] dark:text-[#63C7B6]">
                    Ordre #{item.display_order}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                      item.is_active
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                    )}
                  >
                    {item.is_active ? "Active" : "Masquée"}
                  </span>
                  {item.scope === "product" &&
                    (item.product_id ? (
                      <span className="rounded-full bg-[#F47B56]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#D65A32]">
                        {productTitleById.get(item.product_id) || item.product_id}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        <Sparkles aria-hidden="true" size={15} strokeWidth={1.75} className="shrink-0" />
                        Tous les produits (Catalogue)
                      </span>
                    ))}
                </div>
                <h3 className="text-sm font-bold text-foreground">{item.question_fr}</h3>
                {item.question_ar && (
                  <p dir="rtl" className="text-xs font-semibold text-muted-foreground">
                    {item.question_ar}
                  </p>
                )}
                <p className="text-xs text-muted-foreground leading-relaxed">{item.answer_fr}</p>
              </div>

              {(canEdit || canDelete) && (
                <div className="flex items-center gap-2 shrink-0">
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(item)}
                        className="h-8 px-3 rounded-xl border border-border text-xs font-bold hover:border-[#3D998A] cursor-pointer"
                      >
                        {item.is_active ? "Masquer" : "Activer"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        aria-label="Modifier"
                        className="size-8 rounded-xl border border-border grid place-items-center hover:border-[#3D998A] cursor-pointer"
                      >
                        <Edit2 size={14} />
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setFaqToDelete(item)}
                      aria-label="Supprimer"
                      title="Supprimer cette FAQ"
                      className="size-8 rounded-xl border border-rose-500/30 text-rose-600 grid place-items-center hover:bg-rose-500/10 cursor-pointer transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {modalOpen && (
        <div
          className={cn(
            "fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-center p-4 overflow-y-auto",
            arabicKbd?.isOpen ? "items-start pt-6 pb-64" : "items-center"
          )}
        >
          <div className="w-full max-w-2xl rounded-3xl border border-border bg-card p-6 shadow-2xl max-h-[88vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                {editingFaq ? "Modifier la FAQ" : "Nouvelle FAQ"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1">Emplacement</label>
                  <select
                    value={form.scope}
                    onChange={(e) => {
                      const nextScope =
                        e.target.value === "product" ? "product" : "home";
                      setForm((prev) => ({
                        ...prev,
                        scope: nextScope,
                        product_ids:
                          nextScope === "product" &&
                          prev.product_ids.length === 0 &&
                          !prev.apply_to_all_products &&
                          selectedProductId
                            ? [selectedProductId]
                            : prev.product_ids,
                        apply_to_all_products:
                          nextScope === "product" &&
                          prev.product_ids.length === 0 &&
                          !selectedProductId
                            ? true
                            : prev.apply_to_all_products,
                      }));
                    }}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-semibold"
                  >
                    <option value="home">Page d&apos;accueil (Globale)</option>
                    <option value="product">Page Produit (Multi-sélection / Tous)</option>
                  </select>
                </div>

                {form.scope === "product" ? (
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      Produit(s) lié(s) *
                    </label>
                    <ProductMultiSelectPicker
                      products={products}
                      selectedIds={form.product_ids}
                      applyToAll={form.apply_to_all_products}
                      onChange={({ selectedIds, applyToAll }) =>
                        setForm((prev) => ({
                          ...prev,
                          product_ids: selectedIds,
                          apply_to_all_products: applyToAll,
                        }))
                      }
                      placeholder="Choisir un ou plusieurs produits..."
                      ariaLabel="Produits liés à la FAQ"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold mb-1">Ordre d&apos;affichage</label>
                    <input
                      type="number"
                      value={form.display_order}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, display_order: e.target.value }))
                      }
                      className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1">Question (Français) *</label>
                  <input
                    required
                    type="text"
                    value={form.question_fr}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, question_fr: e.target.value }))
                    }
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Question (Arabe)</label>
                  <ArabicFieldInput
                    value={form.question_ar}
                    onChange={(nextVal) =>
                      setForm((prev) => ({ ...prev, question_ar: nextVal }))
                    }
                    placeholder="اكتب السؤال بالعربية..."
                    className="w-full h-10 rounded-xl border border-border bg-background text-xs outline-none focus:border-[#2A7B7B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1">Réponse (Français) *</label>
                  <textarea
                    required
                    rows={4}
                    value={form.answer_fr}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, answer_fr: e.target.value }))
                    }
                    className="w-full rounded-xl border border-border bg-background p-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Réponse (Arabe)</label>
                  <ArabicFieldTextarea
                    rows={4}
                    value={form.answer_ar}
                    onChange={(nextVal) =>
                      setForm((prev) => ({ ...prev, answer_ar: nextVal }))
                    }
                    placeholder="اكتب الإجابة بالعربية..."
                    className="w-full rounded-xl border border-border bg-background py-3 text-xs outline-none focus:border-[#2A7B7B]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, is_active: e.target.checked }))
                    }
                  />
                  FAQ visible sur le site
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.show_whatsapp_cta}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, show_whatsapp_cta: e.target.checked }))
                    }
                  />
                  Afficher le bouton WhatsApp
                </label>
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
                  className="bg-[#3D998A] hover:bg-[#2E7D70] text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  {saving ? (
                    <LoaderCircle size={14} className="animate-spin mr-1.5" />
                  ) : (
                    <Save size={14} className="mr-1.5" />
                  )}
                  Enregistrer
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal */}
      {faqToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-faq-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => !deletingFaq && setFaqToDelete(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-rose-500/12 text-rose-600">
                <AlertTriangle size={22} />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="delete-faq-modal-title"
                  className="font-display text-lg font-bold text-foreground"
                >
                  Supprimer cette FAQ ?
                </h2>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  Cette action est irréversible. La question sera définitivement supprimée de la boutique.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-background/70 p-3.5 space-y-1">
              <p className="text-xs font-bold text-foreground leading-snug">
                « {faqToDelete.question_fr} »
              </p>
              {faqToDelete.question_ar && (
                <p
                  dir="rtl"
                  lang="ar"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  {faqToDelete.question_ar}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                disabled={deletingFaq}
                onClick={() => setFaqToDelete(null)}
                className="rounded-xl text-xs font-semibold cursor-pointer"
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={deletingFaq}
                onClick={() => void handleConfirmDelete()}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {deletingFaq ? (
                  <>
                    <LoaderCircle size={14} className="animate-spin" />
                    Suppression...
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    Oui, supprimer
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      <DataImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        lockedEntity="faqs"
        onImported={(summary) => {
          void loadData();
          showToast(
            `FAQs : ${summary.insertedCount} ajoutée(s), ${summary.updatedCount} mise(s) à jour.`
          );
        }}
      />
    </div>
  );
}
