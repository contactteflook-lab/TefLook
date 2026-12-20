"use client";

import { MAX_BULK_ORDER_IDS } from "@/lib/list-pagination";

import { adminFetch, requireAdminConnection } from "@/lib/admin-offline";
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Download,
  FileUp,
  Filter,
  LoaderCircle,
  MessageCircle,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  deleteCODOrder,
  fetchSyncedCODOrders,
  getAdminProducts,
  updateCODOrderStatus,
  type AdminProduct,
  type CODOrder,
  type OrderStatus,
} from "@/lib/cod-service";
import { supabase } from "@/lib/supabase";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminOrderRow, getConfirmationStatus, orderAmount, ORDER_TIME_ZONE } from "@/components/admin/AdminOrderRow";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { DataImportModal } from "@/components/admin/DataImportModal";
import { exportRowsToCsv } from "@/lib/data-transfer";
import { whatsAppLink } from "@/lib/order-confirmation";
import { cn } from "@/lib/utils";
import { normalizeMoroccanPhone, type WhatsAppStatus } from "@/lib/whatsapp-types";

type DatePreset = "all" | "today" | "yesterday" | "7d" | "30d" | "month" | "custom";
type SortField = "date" | "customer" | "amount" | "status";
type SortDir = "asc" | "desc";

const ITEMS_PER_PAGE = 20;

const orderDay = new Intl.DateTimeFormat("fr-FR", {
  timeZone: ORDER_TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const SORT_OPTIONS: { field: SortField; label: string }[] = [
  { field: "date", label: "Date" },
  { field: "customer", label: "Destinataire" },
  { field: "amount", label: "Montant COD" },
  { field: "status", label: "Statut" },
];

function getPaginationTokens(
  current: number,
  total: number
): (number | "ellipsis")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const tokens: (number | "ellipsis")[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) tokens.push("ellipsis");
  for (let p = left; p <= right; p++) tokens.push(p);
  if (right < total - 1) tokens.push("ellipsis");
  tokens.push(total);
  return tokens;
}

const STATUS_OPTIONS: { value: OrderStatus; label: string; color: string }[] = [
  { value: "pending", label: "En attente", color: "bg-amber-100 text-amber-800 border-amber-300" },
  { value: "confirmed", label: "Confirmée", color: "bg-blue-100 text-blue-800 border-blue-300" },
  { value: "preparing", label: "En préparation", color: "bg-indigo-100 text-indigo-800 border-indigo-300" },
  { value: "shipped", label: "Expédiée", color: "bg-purple-100 text-purple-800 border-purple-300" },
  { value: "delivered", label: "Livrée", color: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  { value: "cancelled", label: "Annulée", color: "bg-rose-100 text-rose-800 border-rose-300" },
  { value: "returned", label: "Retour / RTO", color: "bg-orange-100 text-orange-800 border-orange-300" },
];

const STATUS_SORT_ORDER: Record<OrderStatus, number> = {
  pending: 1,
  confirmed: 2,
  preparing: 3,
  shipped: 4,
  delivered: 5,
  cancelled: 6,
  returned: 7,
};

function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00212")) return digits.slice(5);
  if (digits.startsWith("212") && digits.length >= 11) return digits.slice(3);
  if (digits.startsWith("0") && digits.length >= 9) return digits.slice(1);
  return digits;
}

const WHATSAPP_BADGES: Partial<Record<WhatsAppStatus, [string, string]>> = {
  no_whatsapp: ["Sans WhatsApp", "bg-rose-100 text-rose-800"],
  needs_call: ["Appel requis", "bg-amber-100 text-amber-900"],
  confirmed_wa: ["Confirmée sur WhatsApp", "bg-emerald-100 text-emerald-800"],
  awaiting_modification: ["Modification en cours", "bg-blue-100 text-blue-900"],
  awaiting_reconfirm: ["À reconfirmer", "bg-blue-100 text-blue-900"],
  reminder_sent: ["Rappel envoyé", "bg-slate-100 text-slate-800"],
  sent_fr: ["WhatsApp envoyé · FR", "bg-slate-100 text-slate-800"],
  sent_ar: ["WhatsApp envoyé · AR", "bg-slate-100 text-slate-800"],
  cancelled_wa: ["Annulée sur WA", "bg-rose-100 text-rose-800"],
  failed: ["Échec WhatsApp", "bg-rose-100 text-rose-800"],
};

function callRequired(order: CODOrder) {
  return order.status === "pending" && (order.whatsappStatus === "no_whatsapp" || order.whatsappStatus === "needs_call");
}

function OrderSecurityBadge({ order }: { order: CODOrder }) {
  if (!order.riskFlag) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900" title={order.riskReason ?? undefined}>
      <AlertTriangle aria-hidden="true" size={12} />
      À vérifier
    </span>
  );
}

function OrderWhatsAppBadges({ order, risk }: { order: CODOrder; risk: boolean }) {
  const status = order.whatsappStatus && WHATSAPP_BADGES[order.whatsappStatus];
  const badgeClass = "rounded-full px-2 py-0.5 text-[10px] font-bold";
  const confirmation = getConfirmationStatus(order);
  const confirmationBadge = {
    confirmed: ["Confirmation reçue", "bg-emerald-100 text-emerald-800"],
    pending: ["Confirmation en attente", "bg-slate-100 text-slate-800"],
    needs_review: ["Confirmation à vérifier", "bg-amber-100 text-amber-900"],
  }[confirmation];
  const riskBadge = order.riskLevel === "low" ? ["Fiable", "bg-emerald-100 text-emerald-800"]
    : order.riskLevel === "high" ? ["Risque élevé", "bg-rose-100 text-rose-800"]
    : ["À vérifier", "bg-amber-100 text-amber-900"];
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {(!order.riskFlag || order.riskLevel === "low" || order.riskLevel === "high") &&
        <span className={`${badgeClass} ${riskBadge[1]}`}>{riskBadge[0]}</span>}
      <OrderSecurityBadge order={order} />
      <span className={`${badgeClass} ${confirmationBadge[1]}`}>{confirmationBadge[0]}</span>
      {status && <span className={`${badgeClass} ${status[1]}`}>{status[0]}</span>}
      {order.wasModifiedByCustomer && <span className={`${badgeClass} bg-violet-100 text-violet-900`}>Modifiée par le client</span>}
      {risk && (
        <span className={`${badgeClass} inline-flex items-center gap-1 bg-red-100 text-red-800`}>
          <AlertTriangle aria-hidden="true" size={15} strokeWidth={1.75} className="shrink-0" />
          Risque Retour
        </span>
      )}
    </div>
  );
}

function OrderBlockActions({ order }: { order: CODOrder }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState<string[]>([]);
  const actions = [
    { type: "phone", label: "Bloquer téléphone", available: Boolean(order.customerPhone) },
    { type: "ip", label: "Bloquer IP", available: order.hasClientIp },
    { type: "device", label: "Bloquer appareil", available: order.hasClientDevice },
  ].filter(({ available }) => available);
  if (actions.length === 0) return null;

  async function block(type: string) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/admin/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, type }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Impossible de bloquer cette entrée.");
      setBlocked((current) => [...current, type]);
      setNotice("Entrée bloquée.");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map(({ type, label }) => (
          <button
            key={type} type="button" disabled={busy || blocked.includes(type)}
            onClick={() => void block(type)}
            className="min-h-10 rounded-lg border border-border px-3 py-2 font-semibold text-foreground hover:bg-muted disabled:opacity-50"
          >
            {label}
          </button>
        ))}
      </div>
      {notice && <p role="status" className="text-muted-foreground">{notice}</p>}
      {error && <p role="alert" className="text-red-700 dark:text-red-400">{error}</p>}
    </div>
  );
}

function OrderWhatsAppAction({ order }: { order: CODOrder }) {
  const phone = normalizeMoroccanPhone(order.customerPhone);
  if (!phone) return null;
  const awaitingConfirmation = order.status === "pending" && order.confirmationStatus !== "confirmed";
  const reference = `#${order.id}`;
  const textActionClass = "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#4B9393]/15 px-3 text-xs font-bold text-foreground hover:bg-[#4B9393]/25";
  if (awaitingConfirmation) {
    const total = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(order.totalMad);
    const message = `Bonjour ${order.customerName}, c’est TefLook. Pouvez-vous confirmer votre commande ${reference} de ${total} DH, à payer à la livraison ? Répondez « Je confirme ${reference} ». Chokran !`;
    return (
      <a href={whatsAppLink(phone, message)} target="_blank" rel="noopener noreferrer"
        className={textActionClass}>
        <MessageCircle aria-hidden="true" size={15} className="shrink-0" />
        WhatsApp 1-Click
      </a>
    );
  }
  return (
    <a href={whatsAppLink(phone, `Bonjour ${order.customerName}, c’est TefLook au sujet de votre commande ${reference}.`)}
      target="_blank" rel="noopener noreferrer" aria-label="Contacter le client sur WhatsApp"
      className={textActionClass}>
      <MessageCircle aria-hidden="true" size={15} />
      Contacter sur WhatsApp
    </a>
  );
}

const CHANGE_LABELS: Record<string, string> = {
  customer_name: "Nom", customer_phone: "Téléphone", customer_city: "Ville",
  customer_address: "Adresse", items: "Articles", total_mad: "Total",
};

function formatChange(field: string, value: unknown) {
  if (field === "items" && Array.isArray(value)) {
    return value.map((item) => `${item.quantity} × ${item.title}${item.variantTitle ? ` (${item.variantTitle})` : ""}`).join(", ");
  }
  if (field === "total_mad" && typeof value === "number") return `${value.toFixed(2)} DH`;
  return typeof value === "string" || typeof value === "number" ? String(value) : "—";
}

function AdminOrdersPage() {
  const deepLinkId = useSearchParams().get("orderId");
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEditOrders = isSuperAdmin || permissions.orders.edit;
  const canDeleteOrders = isSuperAdmin || permissions.orders.delete;

  const [orders, setOrders] = useState<CODOrder[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<CODOrder | null>(null);
  const detailsDialogRef = useRef<HTMLDialogElement>(null);
  const detailsOpen = selectedOrder !== null;
  const deepLinkShown = useRef<string | null>(null);
  const [onlyCallbacks, setOnlyCallbacks] = useState(false);
  const priorReturns = useMemo(() => {
    const oldest = new Map<string, number>();
    for (const order of orders) {
      const phone = normalizeMoroccanPhone(order.customerPhone);
      if (phone && (order.status === "returned" || order.status === "cancelled")) {
        const at = Date.parse(order.createdAt);
        if (at < (oldest.get(phone) ?? Infinity)) oldest.set(phone, at);
      }
    }
    return oldest;
  }, [orders]);
  const hasReturnRisk = (order: CODOrder) => {
    const phone = normalizeMoroccanPhone(order.customerPhone);
    return Boolean(phone && (priorReturns.get(phone) ?? Infinity) < Date.parse(order.createdAt));
  };

  // Advanced Filters & Sort State
  const [filtersOpenMobile, setFiltersOpenMobile] = useState(false);
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [dateTimeStart, setDateTimeStart] = useState("");
  const [dateTimeEnd, setDateTimeEnd] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<OrderStatus[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [productFilter, setProductFilter] = useState<string>("all");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [sortBy, setSortBy] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Multi-select & bulk action state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [bulkStatusValue, setBulkStatusValue] = useState<string>("");
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const masterCheckboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = detailsDialogRef.current;
    if (!detailsOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [detailsOpen]);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const loadOrders = useCallback(async () => {
    setIsLoading(true);
    try {
      const synced = await fetchSyncedCODOrders();
      setOrders(synced);
      setSelectedOrder((current) => current ? synced.find((order) => order.id === current.id) ?? null : null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!deepLinkId) {
      deepLinkShown.current = null;
      return;
    }
    if (deepLinkShown.current === deepLinkId) return;
    const order = orders.find((entry) => entry.id === deepLinkId);
    if (order) {
      deepLinkShown.current = deepLinkId;
      setSelectedOrder(order);
    }
  }, [deepLinkId, orders]);

  useEffect(() => {
    void loadOrders();
    setProducts(getAdminProducts());
    fetch("/api/products?includeInactive=true", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setProducts(data);
      })
      .catch(() => {});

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

  // Reset to page 1 and clear selection whenever filters or sort order change
  useEffect(() => {
    setCurrentPage(1);
    setSelectedOrderIds([]);
  }, [
    datePreset,
    dateTimeStart,
    dateTimeEnd,
    selectedStatuses,
    searchTerm,
    productFilter,
    minAmount,
    maxAmount,
    sortBy,
    sortDir,
  ]);

  // Clear selection cleanly when switching pages
  useEffect(() => {
    setSelectedOrderIds([]);
  }, [currentPage]);

  const productFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set(p.id, p.title);
    }
    for (const o of orders) {
      for (const item of o.items) {
        if (item.productId && !map.has(item.productId)) {
          map.set(item.productId, item.title);
        }
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [products, orders]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (datePreset !== "all") count += 1;
    if (selectedStatuses.length > 0) count += 1;
    if (searchTerm.trim()) count += 1;
    if (productFilter !== "all") count += 1;
    if (minAmount.trim() || maxAmount.trim()) count += 1;
    if (onlyCallbacks) count += 1;
    return count;
  }, [datePreset, selectedStatuses, searchTerm, productFilter, minAmount, maxAmount, onlyCallbacks]);

  function resetFilters() {
    setDatePreset("all");
    setDateTimeStart("");
    setDateTimeEnd("");
    setSelectedStatuses([]);
    setSearchTerm("");
    setProductFilter("all");
    setMinAmount("");
    setMaxAmount("");
    setOnlyCallbacks(false);
  }

  function toggleStatusFilter(status: OrderStatus) {
    setSelectedStatuses((prev) =>
      prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status]
    );
  }

  function toggleSort(field: SortField) {
    if (sortBy === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir(field === "date" || field === "amount" ? "desc" : "asc");
    }
  }

  const filteredOrders = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();

    let rangeStartMs: number | null = null;
    let rangeEndMs: number | null = null;

    if (datePreset === "today") {
      rangeStartMs = todayStart;
      rangeEndMs = todayEnd;
    } else if (datePreset === "yesterday") {
      rangeStartMs = todayStart - 86_400_000;
      rangeEndMs = todayStart - 1;
    } else if (datePreset === "7d") {
      rangeStartMs = todayStart - 6 * 86_400_000;
      rangeEndMs = todayEnd;
    } else if (datePreset === "30d") {
      rangeStartMs = todayStart - 29 * 86_400_000;
      rangeEndMs = todayEnd;
    } else if (datePreset === "month") {
      rangeStartMs = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
      rangeEndMs = todayEnd;
    } else if (datePreset === "custom") {
      if (dateTimeStart) {
        const t = new Date(dateTimeStart).getTime();
        if (!Number.isNaN(t)) rangeStartMs = t;
      }
      if (dateTimeEnd) {
        const t = new Date(dateTimeEnd).getTime();
        if (!Number.isNaN(t)) rangeEndMs = t;
      }
    }

    const query = searchTerm.trim().toLowerCase();
    const normalizedQueryDigits = normalizePhoneDigits(searchTerm);
    const minVal = minAmount.trim() !== "" ? Number(minAmount) : null;
    const maxVal = maxAmount.trim() !== "" ? Number(maxAmount) : null;

    const filtered = orders.filter((order) => {
      if (onlyCallbacks && !callRequired(order)) return false;
      // 1. Date & Time filter
      if (rangeStartMs !== null || rangeEndMs !== null) {
        const orderTime = new Date(order.createdAt).getTime();
        if (rangeStartMs !== null && orderTime < rangeStartMs) return false;
        if (rangeEndMs !== null && orderTime > rangeEndMs) return false;
      }

      // 2. Multi-select Status filter
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(order.status)) {
        return false;
      }

      // 3. Customer Search (Name, Phone +212/06/07, City, Address, ID, Custom fields)
      if (query) {
        const orderPhoneRaw = order.customerPhone.toLowerCase();
        const orderPhoneDigits = normalizePhoneDigits(order.customerPhone);
        const phoneMatched =
          orderPhoneRaw.includes(query) ||
          (normalizedQueryDigits.length >= 3 &&
            orderPhoneDigits.includes(normalizedQueryDigits));

        const textMatched =
          order.id.toLowerCase().includes(query) ||
          order.customerName.toLowerCase().includes(query) ||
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

        if (!phoneMatched && !textMatched) return false;
      }

      // 4. Ordered Products filter
      if (productFilter !== "all") {
        if (productFilter === "multi_items") {
          const totalQty = order.items.reduce((sum, i) => sum + Math.max(1, i.quantity), 0);
          if (totalQty <= 1 && order.items.length <= 1) return false;
        } else {
          const hasProd = order.items.some(
            (i) => i.productId === productFilter || i.title === productFilter
          );
          if (!hasProd) return false;
        }
      }

      // 5. COD Amount range filter
      const total = Number(order.totalMad || 0);
      if (minVal !== null && Number.isFinite(minVal) && total < minVal) return false;
      if (maxVal !== null && Number.isFinite(maxVal) && total > maxVal) return false;

      return true;
    });

    // 6. Sorting
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortBy === "date") {
        cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      } else if (sortBy === "customer") {
        cmp = a.customerName.localeCompare(b.customerName, "fr", { sensitivity: "base" });
      } else if (sortBy === "amount") {
        cmp = Number(a.totalMad || 0) - Number(b.totalMad || 0);
      } else if (sortBy === "status") {
        cmp = (STATUS_SORT_ORDER[a.status] || 99) - (STATUS_SORT_ORDER[b.status] || 99);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [
    orders,
    datePreset,
    dateTimeStart,
    dateTimeEnd,
    selectedStatuses,
    onlyCallbacks,
    searchTerm,
    productFilter,
    minAmount,
    maxAmount,
    sortBy,
    sortDir,
  ]);

  const filteredTotalMad = useMemo(
    () =>
      Math.round(
        filteredOrders.reduce((sum, o) => sum + Number(o.totalMad || 0), 0) * 100
      ) / 100,
    [filteredOrders]
  );

  const totalFilteredOrders = filteredOrders.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredOrders / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
  const endIdx = Math.min(startIdx + ITEMS_PER_PAGE, totalFilteredOrders);
  const paginatedOrders = useMemo(
    () => filteredOrders.slice(startIdx, startIdx + ITEMS_PER_PAGE),
    [filteredOrders, startIdx]
  );
  const orderGroups = useMemo(() => {
    const groups = new Map<string, { orders: CODOrder[]; totalMad: number }>();
    for (const order of paginatedOrders) {
      const date = new Date(order.createdAt);
      const day = Number.isFinite(date.getTime())
        ? orderDay.format(date).replace(/^\p{L}+[.,]?/u, (weekday) => `${weekday[0].toUpperCase()}${weekday.slice(1).replace(/[.,]$/, "")},`)
        : "Date inconnue";
      const group = groups.get(day) ?? { orders: [], totalMad: 0 };
      group.orders.push(order);
      group.totalMad += Number(order.totalMad || 0);
      groups.set(day, group);
    }
    return Array.from(groups, ([day, group]) => ({ day, ...group }));
  }, [paginatedOrders]);

  const paginatedIds = useMemo(() => paginatedOrders.map((o) => o.id), [paginatedOrders]);
  const filteredIds = useMemo(() => filteredOrders.map((o) => o.id), [filteredOrders]);
  const selectedSet = useMemo(() => new Set(selectedOrderIds), [selectedOrderIds]);
  const selectedOnPageCount = useMemo(
    () => paginatedIds.filter((id) => selectedSet.has(id)).length,
    [paginatedIds, selectedSet]
  );
  const allPageSelected =
    paginatedIds.length > 0 && selectedOnPageCount === paginatedIds.length;
  const somePageSelected =
    selectedOnPageCount > 0 && selectedOnPageCount < paginatedIds.length;
  const showSelection = selectionMode || selectedOrderIds.length > 0;

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected, showSelection]);

  function toggleSelectPage() {
    if (allPageSelected) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(paginatedIds);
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
    if (!requireAdminConnection()) return;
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
      setSelectedOrder((current) => current?.id === orderId ? previousOrder : current);
      showToast("Erreur lors de la mise à jour du statut.", "error");
    } else if (ok) {
      await loadOrders();
    }
  }

  async function handleDelete(orderId: string) {
    if (!requireAdminConnection()) return;
    if (window.confirm("Êtes-vous sûr de vouloir supprimer cette commande ?")) {
      const ok = await deleteCODOrder(orderId);
      if (ok) {
        setOrders((prev) => prev.filter((order) => order.id !== orderId));
        setSelectedOrderIds((prev) => prev.filter((id) => id !== orderId));
        setSelectedOrder((current) => current?.id === orderId ? null : current);
        showToast("Commande supprimée.");
      } else {
        showToast("Impossible de supprimer la commande.", "error");
      }
    }
  }

  async function handleBulkStatusChange(newStatus: OrderStatus) {
    if (!requireAdminConnection()) return;
    if (!canEditOrders || selectedOrderIds.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    const idsToUpdate = [...selectedOrderIds];
    try {
      let affected = 0;
      for (let start = 0; start < idsToUpdate.length; start += MAX_BULK_ORDER_IDS) {
        const orderIds = idsToUpdate.slice(start, start + MAX_BULK_ORDER_IDS);
        const res = await adminFetch("/api/orders/bulk", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderIds, status: newStatus }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.success) throw new Error(json?.error || "Erreur lors de la mise à jour en lot.");
        affected += json.updatedCount ?? orderIds.length;
        setSelectedOrderIds((selected) => selected.filter((id) => !orderIds.includes(id)));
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
        `${affected} commande(s) mise(s) à jour vers "${statusLabel}".`
      );
      await loadOrders();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Erreur réseau lors de la mise à jour en lot.", "error");
      await loadOrders();
    } finally {
      setIsBulkProcessing(false);
    }
  }

  async function handleBulkDeleteConfirm() {
    if (!requireAdminConnection()) return;
    if (!canDeleteOrders || selectedOrderIds.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    const idsToDelete = [...selectedOrderIds];
    try {
      let affected = 0;
      for (let start = 0; start < idsToDelete.length; start += MAX_BULK_ORDER_IDS) {
        const orderIds = idsToDelete.slice(start, start + MAX_BULK_ORDER_IDS);
        const res = await adminFetch("/api/orders/bulk", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderIds }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.success) throw new Error(json?.error || "Erreur lors de la suppression en lot.");
        affected += json.deletedCount ?? orderIds.length;
        setSelectedOrderIds((selected) => selected.filter((id) => !orderIds.includes(id)));
      }

      setOrders((prev) => prev.filter((o) => !idsToDelete.includes(o.id)));
      setSelectedOrderIds([]);
      setConfirmBulkDeleteOpen(false);
      if (selectedOrder && idsToDelete.includes(selectedOrder.id)) {
        setSelectedOrder(null);
      }
      showToast(`${affected} commande(s) supprimée(s).`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Erreur réseau lors de la suppression en lot.", "error");
      await loadOrders();
    } finally {
      setIsBulkProcessing(false);
    }
  }

  function handleExportFilteredCsv() {
    if (filteredOrders.length === 0) {
      showToast("Aucune commande à exporter pour ces filtres.", "error");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    exportRowsToCsv(
      `teflook-commandes-cod-${stamp}.csv`,
      [
        { key: "id", header: "ID", accessor: (o) => o.id },
        {
          key: "code",
          header: "Code",
          accessor: (o) => String(o.id).slice(-6).toUpperCase(),
        },
        {
          key: "date",
          header: "Date",
          accessor: (o) => new Date(o.createdAt).toLocaleString("fr-FR"),
        },
        { key: "customer", header: "Client", accessor: (o) => o.customerName },
        { key: "phone", header: "Téléphone", accessor: (o) => o.customerPhone },
        { key: "city", header: "Ville", accessor: (o) => o.customerCity },
        { key: "address", header: "Adresse", accessor: (o) => o.customerAddress },
        {
          key: "items",
          header: "Articles",
          accessor: (o) => o.items.map((i) => `${i.quantity}x ${i.title}`).join(" | "),
        },
        { key: "total", header: "Total MAD", accessor: (o) => o.totalMad },
        { key: "coupon", header: "Code Promo", accessor: (o) => o.couponCode || "" },
        { key: "discount", header: "Remise MAD", accessor: (o) => o.discountMad || 0 },
        {
          key: "status",
          header: "Statut",
          accessor: (o) =>
            STATUS_OPTIONS.find((s) => s.value === o.status)?.label || o.status,
        },
        { key: "notes", header: "Notes", accessor: (o) => o.notes || "" },
      ],
      filteredOrders
    );
    showToast(`${filteredOrders.length} commande(s) exportée(s) en CSV UTF-8.`);
  }

  function handleBulkExportCsv() {
    const selectedOrders = filteredOrders.filter((o) => selectedSet.has(o.id));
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

  function renderSortIcon(field: SortField) {
    if (sortBy !== field) {
      return <ArrowUpDown size={12} className="opacity-45" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp size={12} className="text-[#3D998A]" />
    ) : (
      <ArrowDown size={12} className="text-[#3D998A]" />
    );
  }

  const toastNotification = toast && (
    <div
      role={toast.type === "error" ? "alert" : "status"}
      className={cn(
        "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white",
        toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
      )}
    >
      <CheckCircle2 aria-hidden="true" size={16} />
      <span>{toast.message}</span>
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-4 md:space-y-5 md:pb-24 md:px-2 xl:px-4">
      {!detailsOpen && toastNotification}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
            Commandes COD
          </h1>
        </div>
        <div className="admin-page-actions flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setFiltersOpenMobile((v) => !v)}
            aria-expanded={filtersOpenMobile}
            aria-controls="admin-order-filters"
            className="lg:hidden rounded-xl text-xs gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal size={14} />
            <span>Filtres {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filteredOrders.length === 0}
            onClick={handleExportFilteredCsv}
            className="rounded-xl text-xs gap-1.5 cursor-pointer"
          >
            <Download size={14} />
            <span>Export CSV ({filteredOrders.length})</span>
          </Button>
          {canEditOrders && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setImportModalOpen(true)}
              className="rounded-xl text-xs gap-1.5 border-[#2A7B7B]/35 text-[#2A7B7B] hover:bg-[#2A7B7B]/10 cursor-pointer"
            >
              <FileUp size={14} />
              <span>Importer CSV</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading}
            onClick={() => void loadOrders()}
            className="rounded-xl text-xs gap-2 cursor-pointer"
          >
            {isLoading ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            <span>Actualiser</span>
          </Button>
        </div>
      </div>

      {!canEditOrders && <AdminReadOnlyBanner />}

      <button type="button" aria-pressed={onlyCallbacks}
        onClick={() => { setOnlyCallbacks(!onlyCallbacks); setCurrentPage(1); }}
        className={cn("rounded-xl border px-3 py-2 text-sm font-semibold",
          onlyCallbacks ? "border-rose-600 bg-rose-600 text-white" : "border-rose-300 bg-rose-50 text-rose-900")}>
        À appeler (No WA / 2h30+) · {orders.filter(callRequired).length}
      </button>

      {/* Advanced Multi-Criteria Filter & Sorting Bar */}
      <div
        id="admin-order-filters"
        className={cn(
          "admin-orders-filter space-y-4 p-3.5 md:p-4",
          filtersOpenMobile ? "block" : "hidden lg:block"
        )}
      >
        {/* Row 1: Date & Time Range Presets + Custom DateTime Pickers */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 max-md:gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-muted-foreground mr-1">
              <Calendar size={13} className="text-[#3D998A]" />
              Date :
            </span>
            {(
              [
                ["all", "Tout"],
                ["today", "Aujourd'hui"],
                ["yesterday", "Hier"],
                ["7d", "7 derniers jours"],
                ["30d", "30 derniers jours"],
                ["month", "Ce mois"],
              ] as [DatePreset, string][]
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setDatePreset(preset);
                  if (preset !== "custom") {
                    setDateTimeStart("");
                    setDateTimeEnd("");
                  }
                }}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer",
                  datePreset === preset
                    ? "bg-[#3D998A] text-white"
                    : "bg-background border border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">
                Début :
              </label>
              <input
                type="datetime-local"
                value={dateTimeStart}
                onChange={(e) => {
                  setDateTimeStart(e.target.value);
                  setDatePreset(e.target.value || dateTimeEnd ? "custom" : "all");
                }}
                className="h-9 px-2.5 rounded-xl border border-border bg-background text-[11px] outline-none focus:border-[#3D998A]"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">
                Fin :
              </label>
              <input
                type="datetime-local"
                value={dateTimeEnd}
                onChange={(e) => {
                  setDateTimeEnd(e.target.value);
                  setDatePreset(dateTimeStart || e.target.value ? "custom" : "all");
                }}
                className="h-9 px-2.5 rounded-xl border border-border bg-background text-[11px] outline-none focus:border-[#3D998A]"
              />
            </div>
          </div>
        </div>

        {/* Row 2: Multi-Select Status Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60 max-md:gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-muted-foreground mr-1">
            <Filter size={13} className="text-[#3D998A]" />
            Statuts :
          </span>
          <button
            type="button"
            onClick={() => setSelectedStatuses([])}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer",
              selectedStatuses.length === 0
                ? "bg-brand-teal text-white"
                : "bg-background border border-border text-muted-foreground hover:text-foreground"
            )}
          >
            <span>Toutes</span>
            <span className="rounded-full bg-black/10 px-1.5 text-[10px]">
              {getCount("all")}
            </span>
          </button>

          {STATUS_OPTIONS.map((opt) => {
            const active = selectedStatuses.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => toggleStatusFilter(opt.value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border transition-all cursor-pointer",
                  active
                    ? "bg-[#1A3C34] text-white border-[#1A3C34]"
                    : "bg-background border-border text-muted-foreground hover:text-foreground"
                )}
              >
                <span>{opt.label}</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[10px]",
                    active ? "bg-white/20 text-white" : "bg-secondary text-foreground"
                  )}
                >
                  {getCount(opt.value)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 3: Customer Search, Product Selector & COD Amount Range */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-border/60">
          {/* Customer Search */}
          <div className="md:col-span-4 relative">
            <Search
              size={15}
              className="absolute inset-y-0 left-3 my-auto text-muted-foreground pointer-events-none"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Destinataire : Nom, +212 / 06 / 07, ville, adresse, #N°..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-[#3D998A]"
            />
          </div>

          {/* Product Selector */}
          <div className="md:col-span-4 relative flex items-center">
            <Package
              size={15}
              className="absolute left-3 text-muted-foreground pointer-events-none"
            />
            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              aria-label="Filtrer par article commandé"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-background text-xs font-semibold outline-none focus:border-[#3D998A]"
            >
              <option value="all">Tous les articles commandés</option>
              <option value="multi_items">Commandes multi-articles (2+)</option>
              {productFilterOptions.map((prod) => (
                <option key={prod.id} value={prod.id}>
                  {prod.title}
                </option>
              ))}
            </select>
          </div>

          {/* Min / Max Amount & Quick Presets */}
          <div className="md:col-span-4 flex flex-wrap items-center gap-2">
            <input
              type="number"
              min="0"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              placeholder="Min MAD"
              className="w-24 flex-1 h-10 px-3 rounded-xl border border-border bg-background text-xs font-semibold outline-none focus:border-[#3D998A]"
            />
            <span className="text-xs text-muted-foreground">—</span>
            <input
              type="number"
              min="0"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              placeholder="Max MAD"
              className="w-24 flex-1 h-10 px-3 rounded-xl border border-border bg-background text-xs font-semibold outline-none focus:border-[#3D998A]"
            />
            <button
              type="button"
              onClick={() => {
                if (minAmount === "300" && maxAmount === "") {
                  setMinAmount("");
                } else {
                  setMinAmount("300");
                  setMaxAmount("");
                }
              }}
              className={cn(
                "h-10 px-2.5 rounded-xl border text-[11px] font-bold whitespace-nowrap cursor-pointer",
                minAmount === "300" && maxAmount === ""
                  ? "bg-emerald-600 text-white border-emerald-600"
                  : "bg-background border-border text-muted-foreground hover:text-foreground"
              )}
              title="Commandes éligibles livraison gratuite (≥ 300 MAD)"
            >
              ≥ 300 MAD
            </button>
            <button
              type="button"
              onClick={() => {
                if (minAmount === "" && maxAmount === "299") {
                  setMaxAmount("");
                } else {
                  setMinAmount("");
                  setMaxAmount("299");
                }
              }}
              className={cn(
                "h-10 px-2.5 rounded-xl border text-[11px] font-bold whitespace-nowrap cursor-pointer",
                minAmount === "" && maxAmount === "299"
                  ? "bg-amber-600 text-white border-amber-600"
                  : "bg-background border-border text-muted-foreground hover:text-foreground"
              )}
              title="Commandes inférieures à 300 MAD"
            >
              &lt; 300 MAD
            </button>
          </div>
        </div>
      </div>

      {/* Live Summary Counter & Reset Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs">
        <p className="font-semibold text-foreground">
          Affichage de{" "}
          <span className="font-extrabold text-[#3D998A]">{filteredOrders.length}</span>{" "}
          commande{filteredOrders.length > 1 ? "s" : ""} sur{" "}
          <span className="font-bold">{orders.length}</span> — Total filtré :{" "}
          <span className="font-extrabold text-brand-orange-deep">
            {filteredTotalMad.toLocaleString("fr-FR")} MAD
          </span>
        </p>

        {activeFilterCount > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resetFilters}
            className="h-8 rounded-xl text-xs font-bold gap-1.5 text-rose-600 border-rose-200 hover:bg-rose-50 cursor-pointer"
          >
            <RotateCcw size={13} />
            Réinitialiser les filtres ({activeFilterCount})
          </Button>
        )}
      </div>

      {/* Optional Prompt to Select All Filtered Orders Across Pages */}
      {allPageSelected &&
        totalFilteredOrders > paginatedOrders.length &&
        selectedOrderIds.length < totalFilteredOrders && (
          <div className="rounded-xl border border-[#2A7B7B]/30 bg-[#2A7B7B]/10 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              Les <strong>{paginatedOrders.length}</strong> commandes de cette page sont sélectionnées.
            </span>
            <button
              type="button"
              onClick={() => setSelectedOrderIds(filteredIds)}
              className="font-extrabold text-[#2A7B7B] hover:underline cursor-pointer"
            >
              Sélectionner toutes les {totalFilteredOrders} commandes filtrées
            </button>
          </div>
        )}

      <div className="space-y-4 md:space-y-5">
        {paginatedOrders.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 px-1 text-xs text-muted-foreground md:px-2">
            <div role="group" aria-label="Trier les commandes" className="flex flex-wrap items-center gap-x-3">
              {SORT_OPTIONS.map(({ field, label }) => (
                <button
                  key={field}
                  type="button"
                  aria-pressed={sortBy === field}
                  aria-label={sortBy === field ? `${label}, ordre ${sortDir === "asc" ? "croissant" : "décroissant"}` : label}
                  onClick={() => toggleSort(field)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-semibold hover:text-foreground aria-pressed:text-foreground"
                >
                  {label}
                  {renderSortIcon(field)}
                </button>
              ))}
            </div>
            {showSelection && (
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
                <input
                  ref={masterCheckboxRef}
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={toggleSelectPage}
                  className="size-4 accent-(--admin-accent)"
                />
                Sélectionner la page ({paginatedOrders.length})
              </label>
            )}
            <button
              type="button"
              aria-pressed={showSelection}
              onClick={() => {
                setSelectionMode(!showSelection);
                if (showSelection) setSelectedOrderIds([]);
              }}
              className="ml-auto min-h-11 cursor-pointer px-2 font-semibold text-brand-teal focus-visible:outline-ring"
            >
              {showSelection ? "Quitter la sélection" : "Sélectionner"}
            </button>
          </div>
        )}

        {isLoading && orders.length === 0 ? (
          <p role="status" className="py-10 text-center text-xs text-muted-foreground">
            Chargement des commandes...
          </p>
        ) : orderGroups.length === 0 ? (
          <p className="rounded-xl border border-border bg-card py-10 text-center text-xs text-muted-foreground">
            Aucune commande trouvée.
          </p>
        ) : (
          orderGroups.map(({ day, orders: dayOrders, totalMad }) => (
            <section key={day} className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-1 text-xs text-muted-foreground md:px-2">
                <h2 className="font-semibold">{day}</h2>
                <p className="ml-auto text-right tabular-nums">
                  {dayOrders.length} commande{dayOrders.length > 1 ? "s" : ""} · {orderAmount.format(totalMad)}
                </p>
              </div>
              <ul className="admin-order-rows overflow-hidden rounded-xl border border-border bg-card divide-y divide-border/60 max-md:rounded-2xl">
                {dayOrders.map((order) => {
                  const isChecked = selectedSet.has(order.id);
                  return (
                    <li key={order.id} className={cn("flex", isChecked && "bg-(--admin-accent-soft)")}>
                      {showSelection && (
                        <label className="grid min-w-11 shrink-0 cursor-pointer place-items-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(order.id)}
                            aria-label={`Sélectionner commande ${order.id}`}
                            className="size-4 accent-(--admin-accent)"
                          />
                        </label>
                      )}
                      <AdminOrderRow order={order} statusBadge={<OrderSecurityBadge order={order} />} onOpen={() => setSelectedOrder(order)} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      {/* Responsive Bottom Pagination Bar */}
      {totalFilteredOrders > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 shadow-xs text-xs">
          <p className="font-medium text-muted-foreground text-center sm:text-left">
            Affichage de{" "}
            <span className="font-bold text-foreground">{startIdx + 1}</span> à{" "}
            <span className="font-bold text-foreground">{endIdx}</span> sur{" "}
            <span className="font-bold text-foreground">{totalFilteredOrders}</span>{" "}
            commande{totalFilteredOrders > 1 ? "s" : ""}
          </p>

          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="h-8 px-3 rounded-xl border border-border bg-background font-bold text-foreground hover:border-[#2A7B7B] hover:text-[#2A7B7B] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              ← Précédent
            </button>

            {getPaginationTokens(safePage, totalPages).map((token, idx) =>
              token === "ellipsis" ? (
                <span
                  key={`ellipsis-${idx}`}
                  className="px-2 text-muted-foreground font-bold select-none"
                >
                  ...
                </span>
              ) : (
                <button
                  key={token}
                  type="button"
                  onClick={() => setCurrentPage(token)}
                  aria-current={token === safePage ? "page" : undefined}
                  className={cn(
                    "min-w-[32px] h-8 px-2.5 rounded-xl border font-bold tabular-nums transition-colors cursor-pointer",
                    token === safePage
                      ? "bg-[#2A7B7B] text-white border-[#2A7B7B] shadow-xs"
                      : "bg-background border-border text-foreground hover:border-[#2A7B7B] hover:text-[#2A7B7B]"
                  )}
                >
                  {token}
                </button>
              )
            )}

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-3 rounded-xl border border-border bg-background font-bold text-foreground hover:border-[#2A7B7B] hover:text-[#2A7B7B] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              Suivant →
            </button>
          </div>
        </div>
      )}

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
        <dialog
          ref={detailsDialogRef}
          aria-labelledby="admin-order-details-title"
          onClose={(event) => { if (!event.currentTarget.open) setSelectedOrder(null); }}
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-xs"
        >
          {toastNotification}
          <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted p-4 md:p-5">
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-widest text-brand-teal">
                  Bordereau Commande COD
                </span>
                <h3 id="admin-order-details-title" className="font-display text-lg font-bold break-words text-foreground md:text-xl">
                  Commande #{selectedOrder.id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => detailsDialogRef.current?.close()}
                aria-label="Fermer les détails de la commande"
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-card"
              >
                <X size={18} />
              </button>
            </div>

            <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-4 text-xs md:max-h-[75vh] md:p-6">
              <OrderWhatsAppBadges order={selectedOrder} risk={hasReturnRisk(selectedOrder)} />
              {selectedOrder.riskFlag && selectedOrder.riskReason && (
                <p className="text-muted-foreground">{selectedOrder.riskReason}</p>
              )}
              {hasReturnRisk(selectedOrder) && (
                <p className="text-muted-foreground">Une commande précédente liée à ce numéro a été annulée ou retournée.</p>
              )}
              <OrderWhatsAppAction order={selectedOrder} />
              {canEditOrders && <OrderBlockActions key={selectedOrder.id} order={selectedOrder} />}
              {selectedOrder.wasModifiedByCustomer && Object.keys(selectedOrder.modifiedFields ?? {}).length > 0 && (
                <section className="space-y-2 rounded-xl border border-violet-200 p-4">
                  <h4 className="text-sm font-bold">Modifications WhatsApp</h4>
                  {Object.entries(selectedOrder.modifiedFields ?? {}).map(([field, change]) => (
                    <div key={field}>
                      <p className="mb-1 font-semibold">{CHANGE_LABELS[field] || field}</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="break-words rounded-lg bg-rose-50 p-2 text-rose-900">
                          <span className="block font-semibold">Avant</span>{formatChange(field, change.before)}
                        </div>
                        <div className="break-words rounded-lg bg-emerald-50 p-2 text-emerald-900">
                          <span className="block font-semibold">Après</span>{formatChange(field, change.after)}
                        </div>
                      </div>
                    </div>
                  ))}
                </section>
              )}
              <div className="rounded-xl border border-border bg-secondary/30 p-4 space-y-2">
                <h4 className="font-bold text-foreground text-sm flex items-center gap-2">
                  <User size={15} className="text-brand-teal" />
                  Client et livraison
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
                    <p className="mt-0.5 font-medium text-(--admin-warning)">{selectedOrder.notes}</p>
                  </div>
                )}
                {selectedOrder.customFieldsSummary &&
                  selectedOrder.customFieldsSummary.length > 0 && (
                    <div className="border-t border-border/60 pt-2 space-y-1.5">
                      <span className="text-muted-foreground block text-[11px] font-semibold">
                        Détails du formulaire checkout :
                      </span>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                        {selectedOrder.customFieldsSummary.map((entry, idx) => (
                          <div
                            key={`${entry.key}-${idx}`}
                            className="rounded-lg bg-card border border-border/60 px-2.5 py-1.5 text-[11px]"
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
                  <div className="flex items-center justify-between gap-2 bg-muted p-3 text-sm font-bold">
                    <span>Total à encaisser par le livreur :</span>
                    <span className="text-brand-orange-deep text-base">{selectedOrder.totalMad} MAD</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
                <span className="font-bold text-foreground text-xs">Modifier le statut :</span>
                <select
                  value={selectedOrder.status}
                  aria-label="Modifier le statut de la commande"
                  disabled={!canEditOrders}
                  onChange={(e) =>
                    handleStatusChange(selectedOrder.id, e.target.value as OrderStatus)
                  }
                  className="min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold outline-none focus:border-brand-teal disabled:opacity-60 disabled:cursor-not-allowed md:min-h-0"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              {canDeleteOrders && (
                <button
                  type="button"
                  onClick={() => void handleDelete(selectedOrder.id)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-destructive hover:underline"
                >
                  <Trash2 aria-hidden="true" size={15} />
                  Supprimer la commande
                </button>
              )}
            </div>
          </div>
        </dialog>
      )}

      <DataImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        lockedEntity="orders"
        onImported={(summary) => {
          void loadOrders();
          showToast(
            `Commandes : ${summary.updatedCount} mise(s) à jour, ${summary.insertedCount} ajoutée(s).`
          );
        }}
      />
    </div>
  );
}

export default function OrdersPage() {
  return <Suspense fallback={<p role="status">Chargement des commandes…</p>}><AdminOrdersPage /></Suspense>;
}
