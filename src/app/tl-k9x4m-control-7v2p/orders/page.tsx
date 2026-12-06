"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  LoaderCircle,
  MapPin,
  MessageCircle,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  deleteCODOrder,
  fetchSyncedCODOrders,
  updateCODOrderStatus,
  type CODOrder,
  type OrderStatus,
} from "@/lib/cod-service";
import { supabase } from "@/lib/supabase";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: { value: OrderStatus; label: string; color: string }[] = [
  { value: "pending", label: "En attente", color: "bg-amber-100 text-amber-800 border-amber-300" },
  { value: "confirmed", label: "Confirmée", color: "bg-blue-100 text-blue-800 border-blue-300" },
  { value: "preparing", label: "En préparation", color: "bg-indigo-100 text-indigo-800 border-indigo-300" },
  { value: "shipped", label: "Expédiée", color: "bg-purple-100 text-purple-800 border-purple-300" },
  { value: "delivered", label: "Livrée", color: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  { value: "cancelled", label: "Annulée", color: "bg-rose-100 text-rose-800 border-rose-300" },
  { value: "returned", label: "Retour / RTO", color: "bg-orange-100 text-orange-800 border-orange-300" },
];

export default function AdminOrdersPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEditOrders = isSuperAdmin || permissions.orders.edit;
  const canDeleteOrders = isSuperAdmin || permissions.orders.delete;

  const [orders, setOrders] = useState<CODOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<CODOrder | null>(null);

  // Multi-select & bulk action state
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [bulkStatusValue, setBulkStatusValue] = useState<string>("");
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const masterCheckboxRef = useRef<HTMLInputElement>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const loadOrders = useCallback(async () => {
    setIsLoading(true);
    try {
      const synced = await fetchSyncedCODOrders();
      setOrders(synced);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();

    const channel = supabase
      .channel("teflook-admin-orders-page")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        () => {
          void loadOrders();
        }
      )
      .subscribe();

    const handleLocalOrder = () => {
      void loadOrders();
    };
    window.addEventListener("teflook:cod-order-created", handleLocalOrder);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("teflook_sync");
      bc.onmessage = (event) => {
        if (event.data?.type === "cod-order-created") {
          void loadOrders();
        }
      };
    }

    return () => {
      window.removeEventListener("teflook:cod-order-created", handleLocalOrder);
      if (bc) bc.close();
      void supabase.removeChannel(channel);
    };
  }, [loadOrders]);

  // Reset selection cleanly when filters or search change
  useEffect(() => {
    setSelectedOrderIds([]);
  }, [activeFilter, searchTerm]);

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const matchesFilter =
        activeFilter === "all" || order.status === activeFilter;
      const query = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !query ||
        order.id.toLowerCase().includes(query) ||
        order.customerName.toLowerCase().includes(query) ||
        order.customerPhone.includes(query) ||
        order.customerCity.toLowerCase().includes(query) ||
        order.customerAddress.toLowerCase().includes(query) ||
        (order.notes && order.notes.toLowerCase().includes(query)) ||
        Boolean(
          order.customFieldsSummary?.some(
            (entry) =>
              entry.labelFr.toLowerCase().includes(query) ||
              entry.labelAr.toLowerCase().includes(query) ||
              entry.value.toLowerCase().includes(query)
          )
        );

      return matchesFilter && matchesSearch;
    });
  }, [orders, activeFilter, searchTerm]);

  const filteredIds = useMemo(() => filteredOrders.map((o) => o.id), [filteredOrders]);
  const selectedSet = useMemo(() => new Set(selectedOrderIds), [selectedOrderIds]);
  const selectedVisibleCount = useMemo(
    () => filteredIds.filter((id) => selectedSet.has(id)).length,
    [filteredIds, selectedSet]
  );
  const allFilteredSelected =
    filteredIds.length > 0 && selectedVisibleCount === filteredIds.length;
  const someFilteredSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < filteredIds.length;

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  function toggleSelectAll() {
    if (allFilteredSelected) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(filteredIds);
    }
  }

  function toggleSelectOne(orderId: string) {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId)
        ? prev.filter((id) => id !== orderId)
        : [...prev, orderId]
    );
  }

  async function handleStatusChange(orderId: string, newStatus: OrderStatus) {
    const previousOrder = orders.find((o) => o.id === orderId);
    setOrders((prev) =>
      prev.map((order) =>
        order.id === orderId ? { ...order, status: newStatus } : order
      )
    );
    if (selectedOrder?.id === orderId) {
      setSelectedOrder({ ...selectedOrder, status: newStatus });
    }

    const ok = await updateCODOrderStatus(orderId, newStatus);
    if (!ok && previousOrder) {
      setOrders((prev) =>
        prev.map((order) =>
          order.id === orderId ? previousOrder : order
        )
      );
      if (selectedOrder?.id === orderId) {
        setSelectedOrder(previousOrder);
      }
      showToast("Erreur lors de la mise à jour du statut.", "error");
    }
  }

  async function handleDelete(orderId: string) {
    if (window.confirm("Êtes-vous sûr de vouloir supprimer cette commande ?")) {
      const ok = await deleteCODOrder(orderId);
      if (ok) {
        setOrders((prev) => prev.filter((order) => order.id !== orderId));
        setSelectedOrderIds((prev) => prev.filter((id) => id !== orderId));
        if (selectedOrder?.id === orderId) {
          setSelectedOrder(null);
        }
        showToast("Commande supprimée.");
      } else {
        showToast("Impossible de supprimer la commande.", "error");
      }
    }
  }

  async function handleBulkStatusChange(newStatus: OrderStatus) {
    if (!canEditOrders || selectedOrderIds.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    const idsToUpdate = [...selectedOrderIds];
    try {
      const res = await fetch("/api/orders/bulk", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderIds: idsToUpdate, status: newStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showToast(
          json?.error || "Erreur lors de la mise à jour en lot des commandes.",
          "error"
        );
        return;
      }

      const statusLabel =
        STATUS_OPTIONS.find((s) => s.value === newStatus)?.label || newStatus;
      setOrders((prev) =>
        prev.map((order) =>
          idsToUpdate.includes(order.id) ? { ...order, status: newStatus } : order
        )
      );
      setSelectedOrderIds([]);
      setBulkStatusValue("");
      showToast(
        `${json.updatedCount ?? idsToUpdate.length} commande(s) mise(s) à jour vers "${statusLabel}".`
      );
      await loadOrders();
    } catch {
      showToast("Erreur réseau lors de la mise à jour en lot.", "error");
    } finally {
      setIsBulkProcessing(false);
    }
  }

  async function handleBulkDeleteConfirm() {
    if (!canDeleteOrders || selectedOrderIds.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    const idsToDelete = [...selectedOrderIds];
    try {
      const res = await fetch("/api/orders/bulk", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderIds: idsToDelete }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showToast(
          json?.error || "Erreur lors de la suppression en lot.",
          "error"
        );
        return;
      }

      setOrders((prev) => prev.filter((o) => !idsToDelete.includes(o.id)));
      setSelectedOrderIds([]);
      setConfirmBulkDeleteOpen(false);
      if (selectedOrder && idsToDelete.includes(selectedOrder.id)) {
        setSelectedOrder(null);
      }
      showToast(`${json.deletedCount ?? idsToDelete.length} commande(s) supprimée(s).`);
    } catch {
      showToast("Erreur réseau lors de la suppression en lot.", "error");
    } finally {
      setIsBulkProcessing(false);
    }
  }

  function handleBulkExportCsv() {
    const selectedOrders = orders.filter((o) => selectedSet.has(o.id));
    if (selectedOrders.length === 0) return;

    const csvEscape = (v: unknown) =>
      `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;

    const header = [
      "ID Commande",
      "Date",
      "Nom Client",
      "Telephone",
      "Ville",
      "Adresse",
      "Articles",
      "Quantite Totale",
      "Total COD (MAD)",
      "Code Promo",
      "Remise (MAD)",
      "Statut",
      "Notes",
    ].join(",");

    const rows = selectedOrders.map((o) => {
      const totalQty = o.items.reduce((sum, i) => sum + Math.max(1, i.quantity), 0);
      const itemsSummary = o.items.map((i) => `${i.quantity}x ${i.title}`).join(" | ");
      const statusLabel =
        STATUS_OPTIONS.find((s) => s.value === o.status)?.label || o.status;
      return [
        csvEscape(o.id),
        csvEscape(new Date(o.createdAt).toLocaleString("fr-FR")),
        csvEscape(o.customerName),
        csvEscape(o.customerPhone),
        csvEscape(o.customerCity),
        csvEscape(o.customerAddress),
        csvEscape(itemsSummary),
        totalQty,
        o.totalMad,
        csvEscape(o.couponCode || ""),
        o.discountMad || 0,
        csvEscape(statusLabel),
        csvEscape(o.notes || ""),
      ].join(",");
    });

    const csvContent = `\uFEFF${header}\n${rows.join("\n")}`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teflook-commandes-cod-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${selectedOrders.length} commande(s) exportée(s) en CSV !`);
  }

  const getCount = (status: string) => {
    if (status === "all") return orders.length;
    return orders.filter((o) => o.status === status).length;
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Toast Notification */}
      {toast && (
        <div
          className={cn(
            "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white",
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          )}
        >
          <CheckCircle2 size={16} />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            Gestion des Commandes Cash on Delivery (COD)
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Suivi en direct des commandes Supabase, actions groupées, export transporteur et encaissements COD.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLoading}
          onClick={() => void loadOrders()}
          className="rounded-xl text-xs gap-2 self-start sm:self-auto cursor-pointer"
        >
          {isLoading ? (
            <LoaderCircle size={14} className="animate-spin" />
          ) : (
            <RefreshCw size={14} />
          )}
          <span>Actualiser</span>
        </Button>
      </div>

      {!canEditOrders && <AdminReadOnlyBanner />}

      {/* Filter Tabs & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
          {[
            { id: "all", label: "Toutes" },
            { id: "pending", label: "En attente" },
            { id: "confirmed", label: "Confirmées" },
            { id: "preparing", label: "En préparation" },
            { id: "shipped", label: "Expédiées" },
            { id: "delivered", label: "Livrées" },
            { id: "cancelled", label: "Annulées" },
            { id: "returned", label: "Retour / RTO" },
          ].map((tab) => {
            const isSelected = activeFilter === tab.id;
            const count = getCount(tab.id);
            return (
              <button
                key={tab.id}
                onClick={() => setActiveFilter(tab.id)}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 font-bold transition-all whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? "bg-brand-teal text-white shadow-xs"
                    : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    isSelected ? "bg-white/20 text-white" : "bg-secondary text-foreground"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search size={16} className="absolute inset-y-0 left-3 my-auto text-muted-foreground pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Rechercher client, tél, ville, #N°..."
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-card text-xs outline-none focus:border-brand-teal focus:ring-2 focus:ring-brand-teal/20 transition-all"
          />
        </div>
      </div>

      {/* Mobile Select All Header + Card View */}
      <div className="md:hidden space-y-3">
        {filteredOrders.length > 0 && (
          <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-2.5 text-xs">
            <label className="inline-flex items-center gap-2.5 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAll}
                className="size-4 rounded accent-[#3D998A] cursor-pointer"
              />
              <span>Tout sélectionner ({filteredOrders.length})</span>
            </label>
            {selectedOrderIds.length > 0 && (
              <span className="text-[11px] font-bold text-[#3D998A]">
                {selectedOrderIds.length} sélectionnée(s)
              </span>
            )}
          </div>
        )}

        {isLoading && orders.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground">
            Chargement des commandes...
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground rounded-2xl border border-border bg-card">
            Aucune commande trouvée.
          </div>
        ) : (
          filteredOrders.map((order) => {
            const isChecked = selectedSet.has(order.id);
            const statusOpt =
              STATUS_OPTIONS.find((s) => s.value === order.status) || STATUS_OPTIONS[0];
            return (
              <div
                key={order.id}
                className={cn(
                  "rounded-2xl border p-4 space-y-3 transition-colors",
                  isChecked
                    ? "border-[#3D998A] bg-[#3D998A]/5"
                    : "border-border bg-card"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelectOne(order.id)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Sélectionner commande ${order.id}`}
                      className="mt-1 size-4 rounded accent-[#3D998A] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(order)}
                        className="font-bold text-sm text-foreground hover:text-brand-teal text-left"
                      >
                        #{order.id}
                      </button>
                      <p className="text-xs font-bold text-foreground mt-0.5">
                        {order.customerName}
                      </p>
                      <p className="text-[11px] text-brand-teal font-semibold">
                        {order.customerCity} · {order.customerPhone}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-extrabold text-brand-orange-deep text-sm">
                      {order.totalMad} MAD
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {order.items.reduce((s, i) => s + i.quantity, 0)} art.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                  <select
                    value={order.status}
                    disabled={!canEditOrders}
                    onChange={(e) =>
                      handleStatusChange(order.id, e.target.value as OrderStatus)
                    }
                    className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold outline-none ${statusOpt.color}`}
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedOrder(order)}
                    className="h-7 px-2.5 text-xs"
                  >
                    Détails
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Orders List Table */}
      <div className="hidden md:block rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-[#F9F8F6] text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <th className="py-3.5 pl-4 pr-2 w-10">
                  <input
                    ref={masterCheckboxRef}
                    type="checkbox"
                    checked={allFilteredSelected}
                    disabled={filteredOrders.length === 0}
                    onChange={toggleSelectAll}
                    aria-label="Sélectionner toutes les commandes"
                    title="Tout sélectionner"
                    className="size-4 rounded accent-[#3D998A] cursor-pointer"
                  />
                </th>
                <th className="py-3.5 px-3">N° &amp; Date</th>
                <th className="py-3.5 px-4">Destinataire (Maroc)</th>
                <th className="py-3.5 px-4">Articles commandés</th>
                <th className="py-3.5 px-4">Montant COD</th>
                <th className="py-3.5 px-4">Statut Commande</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading && orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground text-sm">
                    <div className="inline-flex items-center gap-2">
                      <LoaderCircle size={16} className="animate-spin text-brand-teal" />
                      <span>Chargement des commandes depuis Supabase...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground text-sm">
                    Aucune commande trouvée correspondant à vos critères.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const isChecked = selectedSet.has(order.id);
                  const statusOpt =
                    STATUS_OPTIONS.find((s) => s.value === order.status) || STATUS_OPTIONS[0];

                  const cleanPhone = order.customerPhone.replace(/\D/g, "");
                  const whatsappUrl = `https://wa.me/212${cleanPhone.replace(/^0/, "")}?text=${encodeURIComponent(
                    `Bonjour ${order.customerName}, nous vous contactons depuis la maison TefLook concernant votre commande #${order.id} d'un montant de ${order.totalMad} MAD à livrer à ${order.customerCity}. Confirmez-vous la livraison ?`
                  )}`;

                  return (
                    <tr
                      key={order.id}
                      className={cn(
                        "transition-colors",
                        isChecked ? "bg-[#3D998A]/6" : "hover:bg-secondary/20"
                      )}
                    >
                      <td className="py-4 pl-4 pr-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(order.id)}
                          aria-label={`Sélectionner commande ${order.id}`}
                          className="size-4 rounded accent-[#3D998A] cursor-pointer"
                        />
                      </td>

                      <td className="py-4 px-3">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className="font-bold text-foreground text-sm hover:text-brand-teal transition-colors block text-left cursor-pointer"
                        >
                          #{order.id}
                        </button>
                        <span className="text-[10px] text-muted-foreground">
                          {new Date(order.createdAt).toLocaleDateString("fr-FR", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-bold text-foreground">{order.customerName}</div>
                        <div className="text-[11px] text-brand-teal font-semibold flex items-center gap-1 mt-0.5">
                          <MapPin size={12} />
                          <span>{order.customerCity}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-[200px]">
                          {order.customerAddress}
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-semibold text-foreground">
                          {order.items.reduce((s, i) => s + i.quantity, 0)} article(s)
                        </div>
                        <div className="text-[11px] text-muted-foreground max-w-[220px] truncate">
                          {order.items.map((i) => `${i.quantity}x ${i.title}`).join(" • ")}
                        </div>
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="font-extrabold text-brand-orange-deep text-sm">
                          {order.totalMad} MAD
                        </div>
                        <span className="text-[10px] text-emerald-700 font-semibold block">
                          Paiement en espèces
                        </span>
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <select
                          value={order.status}
                          disabled={!canEditOrders}
                          onChange={(e) =>
                            handleStatusChange(order.id, e.target.value as OrderStatus)
                          }
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold outline-none transition-all ${
                            canEditOrders ? "cursor-pointer" : "cursor-not-allowed opacity-75"
                          } ${statusOpt.color}`}
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-4 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 transition-colors"
                            title="Contacter le client sur WhatsApp"
                          >
                            <MessageCircle size={15} />
                          </a>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedOrder(order)}
                            className="h-8 px-2.5 rounded-lg text-xs cursor-pointer"
                          >
                            Détails
                          </Button>

                          {canDeleteOrders && (
                            <button
                              type="button"
                              onClick={() => handleDelete(order.id)}
                              className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                              title="Supprimer la commande"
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

      {/* Floating Shopify-style Bulk Action Toolbar */}
      {selectedOrderIds.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 md:left-72 md:right-8 md:bottom-6 z-40 rounded-2xl border border-[#3D998A]/40 bg-[#1A3C34] text-white px-4 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center rounded-xl bg-[#3D998A] px-3 py-1.5 text-xs font-extrabold tabular-nums">
              {selectedOrderIds.length}{" "}
              {selectedOrderIds.length > 1
                ? "commandes sélectionnées"
                : "commande sélectionnée"}
            </span>
            <button
              type="button"
              onClick={() => setSelectedOrderIds([])}
              className="text-xs font-semibold text-white/80 hover:text-white underline cursor-pointer"
            >
              Tout désélectionner
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEditOrders && (
              <div className="flex items-center gap-1.5">
                <select
                  value={bulkStatusValue}
                  disabled={isBulkProcessing}
                  onChange={(e) => {
                    const val = e.target.value as OrderStatus;
                    if (!val) return;
                    setBulkStatusValue(val);
                    void handleBulkStatusChange(val);
                  }}
                  aria-label="Changer le statut en lot"
                  className="h-9 rounded-xl border border-white/25 bg-white/10 px-3 text-xs font-bold text-white outline-none focus:border-white cursor-pointer disabled:opacity-50"
                >
                  <option value="" className="text-[#1A3C34]">
                    Changer le statut...
                  </option>
                  {STATUS_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      className="text-[#1A3C34]"
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <Button
              type="button"
              size="sm"
              disabled={isBulkProcessing}
              onClick={handleBulkExportCsv}
              className="h-9 rounded-xl bg-white text-[#1A3C34] hover:bg-[#F3EFE6] font-bold text-xs px-3.5 cursor-pointer"
            >
              <Download size={14} className="mr-1.5" />
              Exporter CSV
            </Button>

            {canDeleteOrders && (
              <Button
                type="button"
                size="sm"
                disabled={isBulkProcessing}
                onClick={() => setConfirmBulkDeleteOpen(true)}
                className="h-9 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-3.5 cursor-pointer"
              >
                {isBulkProcessing ? (
                  <LoaderCircle size={14} className="animate-spin mr-1.5" />
                ) : (
                  <Trash2 size={14} className="mr-1.5" />
                )}
                Supprimer
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {confirmBulkDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => !isBulkProcessing && setConfirmBulkDeleteOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl bg-card border border-border shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="size-10 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">
                  Supprimer les commandes sélectionnées ?
                </h3>
                <p className="text-xs text-muted-foreground">Confirmation requise</p>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-foreground/80 leading-relaxed">
              Êtes-vous sûr de vouloir supprimer{" "}
              <strong>{selectedOrderIds.length} commandes</strong> ? Cette action est irréversible.
            </p>
            <div className="pt-2 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isBulkProcessing}
                onClick={() => setConfirmBulkDeleteOpen(false)}
                className="cursor-pointer"
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={isBulkProcessing}
                onClick={() => void handleBulkDeleteConfirm()}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                {isBulkProcessing ? (
                  <LoaderCircle size={14} className="animate-spin mr-1.5" />
                ) : (
                  <Trash2 size={14} className="mr-1.5" />
                )}
                Oui, supprimer ({selectedOrderIds.length})
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setSelectedOrder(null)}
          />
          <div className="relative z-10 w-full max-w-xl rounded-2xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-border p-5 bg-[#F9F8F6]">
              <div>
                <span className="text-xs font-bold uppercase tracking-widest text-brand-teal">
                  Bordereau Commande COD
                </span>
                <h3 className="font-display text-xl font-bold text-foreground">
                  Commande #{selectedOrder.id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto text-xs">
              <div className="rounded-xl border border-border bg-secondary/30 p-4 space-y-2">
                <h4 className="font-bold text-foreground text-sm flex items-center gap-2">
                  <User size={15} className="text-brand-teal" />
                  Informations Client &amp; Expédition
                </h4>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <span className="text-muted-foreground block text-[11px]">Nom complet :</span>
                    <strong className="text-foreground text-xs">{selectedOrder.customerName}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px]">Téléphone :</span>
                    <strong className="text-foreground text-xs">{selectedOrder.customerPhone}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px]">Ville :</span>
                    <strong className="text-brand-teal text-xs">{selectedOrder.customerCity}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[11px]">Mode de paiement :</span>
                    <strong className="text-emerald-700 text-xs">Espèces à la livraison</strong>
                  </div>
                </div>
                <div className="border-t border-border/60 pt-2">
                  <span className="text-muted-foreground block text-[11px]">Adresse exacte :</span>
                  <p className="text-foreground font-medium mt-0.5">{selectedOrder.customerAddress}</p>
                </div>
                {selectedOrder.notes && (
                  <div className="border-t border-border/60 pt-2">
                    <span className="text-muted-foreground block text-[11px]">Instructions client :</span>
                    <p className="text-amber-800 font-medium italic mt-0.5">{selectedOrder.notes}</p>
                  </div>
                )}
                {selectedOrder.customFieldsSummary &&
                  selectedOrder.customFieldsSummary.length > 0 && (
                    <div className="border-t border-border/60 pt-2 space-y-1.5">
                      <span className="text-muted-foreground block text-[11px] font-semibold">
                        Détails du formulaire checkout :
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {selectedOrder.customFieldsSummary.map((entry, idx) => (
                          <div
                            key={`${entry.key}-${idx}`}
                            className="rounded-lg bg-white/80 border border-border/60 px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="text-muted-foreground block">
                              {entry.labelFr || entry.labelAr || entry.key}
                            </span>
                            <span className="font-semibold text-foreground break-words">
                              {entry.value || "-"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </div>

              <div>
                <h4 className="font-bold text-foreground text-sm mb-3">
                  Articles inclus ({selectedOrder.items.reduce((s, i) => s + i.quantity, 0)})
                </h4>
                <div className="divide-y divide-border border rounded-xl overflow-hidden">
                  {selectedOrder.items.map((item, idx) => (
                    <div key={idx} className="p-3 flex items-center justify-between gap-3 bg-card">
                      <div className="flex items-center gap-3 min-w-0">
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt=""
                            className="size-11 rounded-lg object-cover bg-secondary border border-border shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-foreground truncate">{item.title}</p>
                          {item.variantTitle && (
                            <p className="text-[11px] text-muted-foreground">{item.variantTitle}</p>
                          )}
                          <p className="text-[11px] text-muted-foreground">
                            {item.quantity} x {item.price} MAD
                          </p>
                        </div>
                      </div>
                      <span className="font-bold text-brand-orange-deep text-sm whitespace-nowrap">
                        {item.price * item.quantity} MAD
                      </span>
                    </div>
                  ))}
                  <div className="p-3 bg-[#F9F8F6] flex justify-between items-center font-bold text-sm">
                    <span>Total à encaisser par le livreur :</span>
                    <span className="text-brand-orange-deep text-base">{selectedOrder.totalMad} MAD</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
                <span className="font-bold text-foreground text-xs">Modifier le statut :</span>
                <select
                  value={selectedOrder.status}
                  disabled={!canEditOrders}
                  onChange={(e) =>
                    handleStatusChange(selectedOrder.id, e.target.value as OrderStatus)
                  }
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold outline-none focus:border-brand-teal disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
