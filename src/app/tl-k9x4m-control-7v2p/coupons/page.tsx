"use client";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Edit2,
  LoaderCircle,
  Percent,
  Plus,
  Save,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { cn } from "@/lib/utils";

interface CouponRecord {
  id: string;
  code: string;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  min_order_amount: number;
  usage_limit: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
}

export default function AdminCouponsPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.orders.edit;
  const canDelete = isSuperAdmin || permissions.orders.delete;

  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<CouponRecord | null>(null);
  const [form, setForm] = useState({
    code: "",
    discount_type: "percentage" as "percentage" | "fixed",
    discount_value: "10",
    min_order_amount: "0",
    usage_limit: "",
    expires_at: "",
    is_active: true,
  });

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/coupons", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      setCoupons(Array.isArray(json?.coupons) ? json.coupons : []);
      setNeedsMigration(Boolean(json?.needsMigration));
    } catch {
      showToast("Erreur lors du chargement des codes promo.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  function openCreateModal() {
    setEditingCoupon(null);
    setForm({
      code: "",
      discount_type: "percentage",
      discount_value: "10",
      min_order_amount: "0",
      usage_limit: "",
      expires_at: "",
      is_active: true,
    });
    setModalOpen(true);
  }

  function openEditModal(c: CouponRecord) {
    setEditingCoupon(c);
    setForm({
      code: c.code,
      discount_type: c.discount_type,
      discount_value: String(c.discount_value),
      min_order_amount: String(c.min_order_amount ?? 0),
      usage_limit: c.usage_limit != null ? String(c.usage_limit) : "",
      expires_at: c.expires_at ? c.expires_at.slice(0, 10) : "",
      is_active: c.is_active,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || saving) return;

    setSaving(true);
    try {
      const payload = {
        ...(editingCoupon ? { id: editingCoupon.id } : {}),
        code: form.code.trim().toUpperCase(),
        discount_type: form.discount_type,
        discount_value: Number(form.discount_value),
        min_order_amount: Number(form.min_order_amount || 0),
        usage_limit: form.usage_limit.trim() ? Number(form.usage_limit) : null,
        expires_at: form.expires_at.trim() ? `${form.expires_at}T23:59:59.000Z` : null,
        is_active: form.is_active,
      };

      const res = await adminFetch("/api/coupons", {
        method: editingCoupon ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(json?.error || "Erreur lors de la sauvegarde.", "error");
        return;
      }

      setModalOpen(false);
      showToast(editingCoupon ? "Code promo mis à jour !" : "Code promo créé !");
      await loadCoupons();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(c: CouponRecord) {
    if (!canEdit) return;
    const res = await adminFetch("/api/coupons", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: c.id, is_active: !c.is_active }),
    });
    if (res.ok) {
      setCoupons((prev) =>
        prev.map((item) => (item.id === c.id ? { ...item, is_active: !item.is_active } : item))
      );
      showToast(!c.is_active ? `Code ${c.code} activé` : `Code ${c.code} désactivé`);
    }
  }

  async function handleDelete(c: CouponRecord) {
    if (!canDelete) return;
    const res = await adminFetch(`/api/coupons?id=${encodeURIComponent(c.id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setCoupons((prev) => prev.filter((item) => item.id !== c.id));
      showToast(`Code ${c.code} supprimé.`);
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
            <Tag size={26} className="text-[#F47B56]" />
            <span>Codes promo</span>
          </h1>
        </div>

        <div className="admin-page-actions">
          {canEdit && (
              <Button
                type="button"
                onClick={openCreateModal}
                className="bg-[#3D998A] hover:bg-[#2E7D70] text-white font-bold rounded-xl cursor-pointer"
              >
                <Plus size={16} className="mr-1.5" />
                Nouveau Code Promo
              </Button>
          )}
        </div>
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      {needsMigration && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
          La table <code className="font-mono font-bold">public.coupons</code> n&apos;est pas encore créée dans Supabase. Exécutez la migration{" "}
          <code className="font-mono font-bold">20261204010000_cms_inventory_faqs_coupons.sql</code>.
        </div>
      )}

      {loading ? (
        <div className="py-12 grid place-items-center">
          <LoaderCircle size={26} className="animate-spin text-[#3D998A]" />
        </div>
      ) : coupons.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/60 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-foreground">Aucun code promo créé.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card overflow-x-auto shadow-xs">
          <table role="table" className="admin-responsive-table w-full text-left border-collapse md:min-w-[700px]">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-border bg-muted/40 text-[11px] font-bold uppercase text-muted-foreground">
                <th role="columnheader" className="px-4 py-3">Code</th>
                <th role="columnheader" className="px-4 py-3">Réduction</th>
                <th role="columnheader" className="px-4 py-3">Min. Commande</th>
                <th role="columnheader" className="px-4 py-3">Utilisations</th>
                <th role="columnheader" className="px-4 py-3">Expiration</th>
                <th role="columnheader" className="px-4 py-3">Statut</th>
                <th role="columnheader" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border text-xs">
              {coupons.map((c) => (
                <tr role="row" key={c.id} className="hover:bg-muted/20">
                  <td role="cell" data-label="Code" className="px-4 py-3.5 font-mono font-extrabold text-foreground">
                    {c.code}
                  </td>
                  <td role="cell" data-label="Réduction" className="px-4 py-3.5 font-bold text-[#3D998A]">
                    <span className="inline-flex items-center gap-1">
                      <Percent size={12} />
                      {c.discount_type === "percentage"
                        ? `-${c.discount_value}%`
                        : `-${c.discount_value} MAD`}
                    </span>
                  </td>
                  <td role="cell" data-label="Min. commande" className="px-4 py-3.5">
                    {c.min_order_amount > 0 ? `${c.min_order_amount} MAD` : "Aucun"}
                  </td>
                  <td role="cell" data-label="Utilisations" className="px-4 py-3.5 tabular-nums">
                    {c.used_count} / {c.usage_limit ?? "∞"}
                  </td>
                  <td role="cell" data-label="Expiration" className="px-4 py-3.5">
                    {c.expires_at
                      ? new Date(c.expires_at).toLocaleDateString("fr-FR")
                      : "Sans expiration"}
                  </td>
                  <td role="cell" data-label="Statut" className="px-4 py-3.5">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => void handleToggleActive(c)}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[10px] font-bold cursor-pointer",
                        c.is_active
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                      )}
                    >
                      {c.is_active ? "Actif" : "Inactif"}
                    </button>
                  </td>
                  <td role="cell" data-label="Actions" className="px-4 py-3.5 text-right">
                    {canEdit && (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          aria-label="Modifier"
                          className="size-8 rounded-lg border border-border grid place-items-center hover:border-[#3D998A] cursor-pointer"
                        >
                          <Edit2 size={13} />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(c)}
                            aria-label="Supprimer"
                            className="size-8 rounded-lg border border-rose-500/30 text-rose-600 grid place-items-center hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                {editingCoupon ? `Modifier ${editingCoupon.code}` : "Nouveau Code Promo"}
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
              <div>
                <label className="block text-xs font-bold mb-1">Code Promo *</label>
                <input
                  required
                  type="text"
                  placeholder="EX: RAMADAN15"
                  value={form.code}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      code: e.target.value.toUpperCase().replace(/\s+/g, ""),
                    }))
                  }
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-mono font-bold uppercase"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold mb-1">Type de réduction</label>
                  <select
                    value={form.discount_type}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        discount_type: e.target.value === "fixed" ? "fixed" : "percentage",
                      }))
                    }
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-semibold"
                  >
                    <option value="percentage">Pourcentage (%)</option>
                    <option value="fixed">Montant fixe (MAD)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    Valeur ({form.discount_type === "percentage" ? "%" : "MAD"}) *
                  </label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={form.discount_value}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, discount_value: e.target.value }))
                    }
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Commande min. (MAD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.min_order_amount}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, min_order_amount: e.target.value }))
                    }
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Limite d&apos;utilisation
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Illimité"
                    value={form.usage_limit}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, usage_limit: e.target.value }))
                    }
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  Date d&apos;expiration (optionnelle)
                </label>
                <input
                  type="date"
                  value={form.expires_at}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, expires_at: e.target.value }))
                  }
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, is_active: e.target.checked }))
                  }
                />
                Code promo actif
              </label>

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
    </div>
  );
}
