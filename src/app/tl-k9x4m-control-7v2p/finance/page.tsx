"use client";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Coins,
  Download,
  Edit2,
  FileSpreadsheet,
  Info,
  LoaderCircle,
  Megaphone,
  Package,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ADMIN_PRODUCTS_PATH } from "@/lib/admin-config";
import {
  CodStatusDonutChart,
  RevenueProfitAreaChart,
  TopProductsProfitBarChart,
  type DailySeriesPoint,
  type ProductProfitChartRow,
  type StatusBreakdownItem,
} from "@/components/admin/FinanceCharts";
import { cn } from "@/lib/utils";

type RangeKey = "today" | "7d" | "30d" | "month" | "all" | "custom";
type ExpenseCategory = "ads" | "shipping" | "packaging" | "software" | "other";
type LedgerFilter = "all" | "delivered" | "returned";

interface FinanceKpis {
  totalOrders: number;
  pendingCount: number;
  confirmedCount: number;
  shippedCount: number;
  deliveredCount: number;
  cancelledCount: number;
  returnedCount: number;
  grossRevenueMad: number;
  deliveredRevenueMad: number;
  pendingCodMad: number;
  pendingCallsMad: number;
  cancelledMad: number;
  returnedMad: number;
  confirmationRatePct: number;
  deliveryRatePct: number;
  rtoRatePct: number;
  aovMad: number;
  cogsMad: number;
  missingCogsCount: number;
  missingCogsSample: string[];
  shippingFeesMad: number;
  rtoLossMad: number;
  totalShippingAndRtoMad: number;
  loggedShippingMad: number;
  adSpendMad: number;
  otherExpensesMad: number;
  totalExpensesMad: number;
  grossProfitMad: number;
  netProfitMad: number;
  netMarginPct: number;
  mer: number;
  roas: number;
  blendedRoas: number;
}

interface FinanceLedgerRow {
  id: string;
  createdAt: string;
  customerName: string;
  customerCity: string;
  status: string;
  itemsSummary: string;
  unitsCount: number;
  orderTotalMad: number;
  collectedRevenueMad: number;
  cogsMad: number;
  shippingCostMad: number;
  rtoLossMad: number;
  netMarginMad: number;
  marginPct: number;
}

interface ExpenseRecord {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  expense_date: string;
  notes: string;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  ads: "Publicité (Meta/TikTok)",
  shipping: "Livraison & COD",
  packaging: "Emballage",
  software: "Logiciels & SaaS",
  other: "Autres frais",
};

function formatDelta(
  current: number,
  previous: number
): { label: string; positive: boolean } | null {
  if (previous === 0 && current === 0) return null;
  if (previous === 0) return { label: "+100%", positive: current >= 0 };
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(pct * 10) / 10;
  return {
    label: `${rounded >= 0 ? "+" : ""}${rounded}%`,
    positive: rounded >= 0,
  };
}

function getRatioBadge(
  value: number,
  thresholds: { good: number; warn: number; lowerIsBetter?: boolean }
): { label: string; cls: string; barCls: string } {
  if (thresholds.lowerIsBetter) {
    if (value <= thresholds.good) {
      return {
        label: "Sain",
        cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
        barCls: "bg-emerald-500",
      };
    }
    if (value <= thresholds.warn) {
      return {
        label: "À surveiller",
        cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
        barCls: "bg-amber-500",
      };
    }
    return {
      label: "Critique",
      cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
      barCls: "bg-rose-500",
    };
  }

  if (value >= thresholds.good) {
    return {
      label: "Sain",
      cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
      barCls: "bg-emerald-500",
    };
  }
  if (value >= thresholds.warn) {
    return {
      label: "Moyen",
      cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
      barCls: "bg-amber-500",
    };
  }
  return {
    label: "Critique",
    cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
    barCls: "bg-rose-500",
  };
}

export default function AdminFinancePage() {
  const [range, setRange] = useState<RangeKey>("30d");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [shippingPerOrder, setShippingPerOrder] = useState("35");
  const [rtoFeePerOrder, setRtoFeePerOrder] = useState("20");

  // Optional live extra ad spend simulator / quick entry
  const [extraAdSpendInput, setExtraAdSpendInput] = useState("");
  const [savingQuickAdSpend, setSavingQuickAdSpend] = useState(false);

  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [kpis, setKpis] = useState<FinanceKpis | null>(null);
  const [prevKpis, setPrevKpis] = useState<FinanceKpis | null>(null);
  const [dailySeries, setDailySeries] = useState<DailySeriesPoint[]>([]);
  const [statusBreakdown, setStatusBreakdown] = useState<StatusBreakdownItem[]>([]);
  const [productProfitability, setProductProfitability] = useState<
    ProductProfitChartRow[]
  >([]);
  const [ledger, setLedger] = useState<FinanceLedgerRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [catalogCogsHealth, setCatalogCogsHealth] = useState<{
    totalProducts: number;
    productsMissingCostCount: number;
  }>({ totalProducts: 0, productsMissingCostCount: 0 });
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>("all");

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(
    null
  );
  const [expenseForm, setExpenseForm] = useState({
    title: "",
    category: "ads" as ExpenseCategory,
    amount: "",
    expense_date: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  const loadFinanceData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        range,
        shippingPerOrder: shippingPerOrder || "35",
        rtoFeePerOrder: rtoFeePerOrder || "20",
      });
      if (range === "custom") {
        params.set("startDate", startDate);
        params.set("endDate", endDate);
      }

      const res = await fetch(`/api/admin/finance?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Erreur de chargement Finance");
      }
      setNeedsMigration(Boolean(json.needsMigration));
      setKpis(json.kpis || null);
      setPrevKpis(json.previousKpis || null);
      setDailySeries(Array.isArray(json.dailySeries) ? json.dailySeries : []);
      setStatusBreakdown(
        Array.isArray(json.statusBreakdown) ? json.statusBreakdown : []
      );
      setProductProfitability(
        Array.isArray(json.productProfitability)
          ? json.productProfitability
          : []
      );
      setLedger(Array.isArray(json.ledger) ? json.ledger : []);
      setExpenses(Array.isArray(json.expenses) ? json.expenses : []);
      if (json.catalogCogsHealth) {
        setCatalogCogsHealth(json.catalogCogsHealth);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur de chargement.",
        "error"
      );
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate, shippingPerOrder, rtoFeePerOrder, showToast]);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

  // Real-time adjusted Ad Spend, Net Profit, Marge %, and ROAS when user enters extra/live Ad Spend
  const simulatedExtraAds = Math.max(0, Number(extraAdSpendInput) || 0);
  const effectiveMetrics = useMemo(() => {
    if (!kpis) return null;
    const totalAdSpendMad =
      Math.round((kpis.adSpendMad + simulatedExtraAds) * 100) / 100;
    const finalNetProfitMad =
      Math.round((kpis.netProfitMad - simulatedExtraAds) * 100) / 100;
    const finalNetMarginPct =
      kpis.deliveredRevenueMad > 0
        ? Math.round((finalNetProfitMad / kpis.deliveredRevenueMad) * 1000) / 10
        : 0;
    const realRoas =
      totalAdSpendMad > 0
        ? Math.round((kpis.deliveredRevenueMad / totalAdSpendMad) * 100) / 100
        : 0;
    const blendedRoas =
      totalAdSpendMad > 0
        ? Math.round((kpis.grossRevenueMad / totalAdSpendMad) * 100) / 100
        : 0;

    return {
      totalAdSpendMad,
      finalNetProfitMad,
      finalNetMarginPct,
      realRoas,
      blendedRoas,
    };
  }, [kpis, simulatedExtraAds]);

  async function handleSaveQuickAdSpend() {
    if (simulatedExtraAds <= 0 || savingQuickAdSpend) return;
    setSavingQuickAdSpend(true);
    try {
      const res = await adminFetch("/api/admin/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Dépenses Pub Meta / TikTok (${range})`,
          category: "ads",
          amount: simulatedExtraAds,
          expense_date:
            range === "custom"
              ? endDate
              : new Date().toISOString().slice(0, 10),
          notes: "Enregistré depuis le calculateur ROAS / Bénéfice Net",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Erreur sauvegarde dépense pub");
      }
      setExtraAdSpendInput("");
      showToast("Dépense publicitaire enregistrée dans le journal.");
      await loadFinanceData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur sauvegarde.",
        "error"
      );
    } finally {
      setSavingQuickAdSpend(false);
    }
  }

  function openNewExpense() {
    setEditingExpense(null);
    setExpenseForm({
      title: "",
      category: "ads",
      amount: "",
      expense_date: new Date().toISOString().slice(0, 10),
      notes: "",
    });
    setModalOpen(true);
  }

  function openEditExpense(exp: ExpenseRecord) {
    setEditingExpense(exp);
    setExpenseForm({
      title: exp.title,
      category: exp.category,
      amount: String(exp.amount),
      expense_date: exp.expense_date,
      notes: exp.notes || "",
    });
    setModalOpen(true);
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!expenseForm.title.trim() || expenseForm.amount === "" || savingExpense) {
      return;
    }

    setSavingExpense(true);
    try {
      const method = editingExpense ? "PATCH" : "POST";
      const res = await fetch("/api/admin/finance", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingExpense ? { id: editingExpense.id } : {}),
          title: expenseForm.title.trim(),
          category: expenseForm.category,
          amount: Number(expenseForm.amount),
          expense_date: expenseForm.expense_date,
          notes: expenseForm.notes.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Erreur sauvegarde dépense");
      setModalOpen(false);
      showToast(editingExpense ? "Dépense mise à jour." : "Dépense ajoutée.");
      await loadFinanceData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur sauvegarde.",
        "error"
      );
    } finally {
      setSavingExpense(false);
    }
  }

  async function handleDeleteExpense(id: string) {
    try {
      const res = await adminFetch(
        `/api/admin/finance?id=${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        }
      );
      if (!res.ok) throw new Error("Erreur suppression");
      showToast("Dépense supprimée.");
      await loadFinanceData();
    } catch {
      showToast("Impossible de supprimer la dépense.", "error");
    }
  }

  const filteredLedger = useMemo(() => {
    if (ledgerFilter === "all") return ledger;
    return ledger.filter((row) => row.status === ledgerFilter);
  }, [ledger, ledgerFilter]);

  function handleExportCsv() {
    if (!kpis || !effectiveMetrics) return;
    const csvEscape = (v: unknown) =>
      `"${String(v ?? "").replace(/"/g, '""')}"`;

    const summaryRows: string[][] = [
      ["RAPPORT FINANCIER TEFLOOK (COD MAROC)", range, new Date().toISOString()],
      [],
      ["Indicateur KPI", "Valeur", "Unité / Détail"],
      ["Commandes Totales", String(kpis.totalOrders), "commandes"],
      ["Commandes Livrées", String(kpis.deliveredCount), "colis"],
      ["Commandes Retour / RTO", String(kpis.returnedCount), "colis"],
      ["Chiffre d'Affaires Brut (Pipeline)", String(kpis.grossRevenueMad), "MAD"],
      ["Revenu Encaissé Réel (Livrées)", String(kpis.deliveredRevenueMad), "MAD"],
      ["Cash en Transit (Pending COD)", String(kpis.pendingCodMad), "MAD"],
      ["Coût Produits Vendus (COGS)", String(kpis.cogsMad), "MAD"],
      ["Frais de Livraison", String(kpis.shippingFeesMad), "MAD"],
      ["Pertes Retours (RTO)", String(kpis.rtoLossMad), "MAD"],
      ["Dépenses Pubs (Meta/TikTok)", String(effectiveMetrics.totalAdSpendMad), "MAD"],
      ["Autres Dépenses", String(kpis.otherExpensesMad), "MAD"],
      ["Bénéfice Net Final Estimé", String(effectiveMetrics.finalNetProfitMad), "MAD"],
      ["Marge Nette", `${effectiveMetrics.finalNetMarginPct}%`, ""],
      ["ROAS Réel (Encaissé / Pub)", `${effectiveMetrics.realRoas}x`, ""],
      ["Taux de Confirmation", `${kpis.confirmationRatePct}%`, ""],
      ["Taux de Livraison Réelle", `${kpis.deliveryRatePct}%`, ""],
      ["Taux de Retour (RTO)", `${kpis.rtoRatePct}%`, ""],
      ["Panier Moyen (AOV)", String(kpis.aovMad), "MAD"],
      [],
      [
        "ID Commande",
        "Date",
        "Client",
        "Ville",
        "Statut",
        "Articles",
        "Revenu Encaissé (MAD)",
        "COGS Produits (MAD)",
        "Livraison (MAD)",
        "Perte RTO (MAD)",
        "Marge Nette (MAD)",
        "Marge (%)",
      ],
    ];

    for (const row of filteredLedger) {
      summaryRows.push([
        row.id,
        row.createdAt ? row.createdAt.slice(0, 10) : "",
        row.customerName,
        row.customerCity,
        row.status === "delivered" ? "Livrée" : "Retour / RTO",
        row.itemsSummary,
        String(row.collectedRevenueMad),
        String(row.cogsMad),
        String(row.shippingCostMad),
        String(row.rtoLossMad),
        String(row.netMarginMad),
        `${row.marginPct}%`,
      ]);
    }

    const csv = summaryRows.map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teflook-rapport-financier-${range}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 md:space-y-6">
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

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
            <Wallet size={26} className="text-[#2A7B7B]" />
            <span>Finance COD</span>
          </h1>
        </div>

        <div className="admin-page-actions flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportCsv}
            disabled={!kpis}
            className="rounded-xl text-xs font-bold cursor-pointer border-[#2A7B7B]/30 hover:border-[#2A7B7B]"
          >
            <Download size={14} className="mr-1.5 text-[#2A7B7B]" />
            Exporter CSV
          </Button>
          <Button
            type="button"
            onClick={openNewExpense}
            className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
          >
            <Plus size={15} className="mr-1.5" />
            Ajouter dépense
          </Button>
        </div>
      </div>

      {needsMigration && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <div>
            Exécutez la migration{" "}
            <code className="font-mono font-bold">
              20261205000000_finance_cogs_and_expenses.sql
            </code>{" "}
            dans Supabase pour activer{" "}
            <code className="font-mono">cost_price</code> et le journal{" "}
            <code className="font-mono">business_expenses</code>.
          </div>
        </div>
      )}

      {!needsMigration &&
        kpis &&
        (kpis.missingCogsCount > 0 || catalogCogsHealth.productsMissingCostCount > 0) && (
          <div className="rounded-2xl border border-[#2A7B7B]/25 bg-[#2A7B7B]/8 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-foreground">
              <Info size={15} className="text-[#2A7B7B] shrink-0" />
              <span>
                {kpis.missingCogsCount > 0 ? (
                  <>
                    <strong>{kpis.missingCogsCount}</strong> produit(s) livré(s) ont un{" "}
                    <code className="font-mono font-bold">cost_price = 0 MAD</code>{" "}
                    ({kpis.missingCogsSample.join(", ")}).
                  </>
                ) : (
                  <>
                    <strong>{catalogCogsHealth.productsMissingCostCount}</strong> produit(s)
                    du catalogue n&apos;ont pas encore de coût d&apos;achat (COGS) renseigné.
                  </>
                )}{" "}
                Renseignez le champ COGS pour affiner votre marge nette réelle.
              </span>
            </div>
            <Link prefetch={false}
              href={ADMIN_PRODUCTS_PATH}
              className="text-[#2A7B7B] font-bold hover:underline shrink-0"
            >
              Configurer dans Catalogue Produits →
            </Link>
          </div>
        )}

      <div className="space-y-2">
        <div className="admin-page-actions flex flex-wrap items-center gap-1.5">
          {(
            [
              ["today", "Aujourd'hui"],
              ["7d", "7 jours"],
              ["30d", "30 jours"],
              ["month", "Ce mois"],
              ["all", "Tout"],
              ["custom", "Dates"],
            ] as [RangeKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={range === key}
              onClick={() => setRange(key)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer",
                range === key
                  ? "bg-[#2A7B7B] text-white shadow-2xs"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {range === "custom" && (
          <div className="flex items-center gap-2 ml-2">
            <Calendar size={14} className="text-muted-foreground" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-8 rounded-lg border border-border bg-background px-2 text-xs"
            />
            <span className="text-xs text-muted-foreground">→</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-8 rounded-lg border border-border bg-background px-2 text-xs"
            />
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-20 grid place-items-center">
          <LoaderCircle size={30} className="animate-spin text-[#2A7B7B]" />
        </div>
      ) : (
        kpis &&
        effectiveMetrics && (
          <>
            {/* 1. Primary 6 COD Financial KPIs */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
              {/* Card 1: Chiffre d'Affaires Brut */}
              <div className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="admin-kpi-label text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    CA brut
                  </span>
                  {prevKpis &&
                    (() => {
                      const d = formatDelta(
                        kpis.grossRevenueMad,
                        prevKpis.grossRevenueMad
                      );
                      return d ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums",
                            d.positive
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-rose-500/15 text-rose-600"
                          )}
                        >
                          {d.positive ? (
                            <ArrowUpRight size={11} />
                          ) : (
                            <ArrowDownRight size={11} />
                          )}
                          {d.label}
                        </span>
                      ) : null;
                    })()}
                </div>
                <p className="admin-kpi-value font-display text-2xl font-black tabular-nums sm:text-3xl text-foreground">
                  {kpis.grossRevenueMad.toLocaleString("fr-FR")} MAD
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {kpis.totalOrders - kpis.cancelledCount} commandes actives
                </p>
              </div>

              {/* Card 2: Revenu Encaissé Réel */}
              <div className="rounded-2xl border border-[#2A7B7B]/30 bg-gradient-to-br from-[#2A7B7B]/8 via-card to-card min-w-0 p-3 sm:p-4 shadow-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="admin-kpi-label text-[11px] font-bold uppercase tracking-wider text-[#2A7B7B]">
                    CA encaissé
                  </span>
                  {prevKpis &&
                    (() => {
                      const d = formatDelta(
                        kpis.deliveredRevenueMad,
                        prevKpis.deliveredRevenueMad
                      );
                      return d ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums",
                            d.positive
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-rose-500/15 text-rose-600"
                          )}
                        >
                          {d.positive ? (
                            <ArrowUpRight size={11} />
                          ) : (
                            <ArrowDownRight size={11} />
                          )}
                          {d.label}
                        </span>
                      ) : null;
                    })()}
                </div>
                <p className="admin-kpi-value font-display text-2xl font-black tabular-nums sm:text-3xl text-[#2A7B7B]">
                  {kpis.deliveredRevenueMad.toLocaleString("fr-FR")} MAD
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {" "}
                  {kpis.deliveredCount} colis livrés
                </p>
              </div>

              {/* Card 3: COD en transit */}
              <div className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="admin-kpi-label text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Cash en Transit (Pending COD)
                  </span>
                  <Coins size={16} className="text-amber-500" />
                </div>
                <p className="admin-kpi-value font-display text-2xl font-black tabular-nums sm:text-3xl text-amber-600 dark:text-amber-400">
                  {kpis.pendingCodMad.toLocaleString("fr-FR")} MAD
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {kpis.confirmedCount + kpis.shippedCount} en cours ·{" "}
                  {kpis.pendingCount} à appeler
                </p>
              </div>

              {/* Card 4: Coût des Produits Vendus (COGS) */}
              <div className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="admin-kpi-label text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    COGS
                  </span>
                  <Package size={16} className="text-slate-500" />
                </div>
                <p className="admin-kpi-value font-display text-2xl font-black tabular-nums sm:text-3xl text-foreground">
                  {kpis.cogsMad.toLocaleString("fr-FR")} MAD
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Coût des articles livrés
                </p>
              </div>

              {/* Card 5: Frais Livraison & Pertes RTO */}
              <div className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="admin-kpi-label text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Livraison &amp; RTO
                  </span>
                  <Truck size={16} className="text-[#F47B56]" />
                </div>
                <p className="admin-kpi-value font-display text-2xl font-black tabular-nums sm:text-3xl text-[#F47B56]">
                  {kpis.totalShippingAndRtoMad.toLocaleString("fr-FR")} MAD
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Livraison : {kpis.shippingFeesMad.toLocaleString("fr-FR")} MAD · Retours RTO ({kpis.returnedCount}) :{" "}
                  {kpis.rtoLossMad.toLocaleString("fr-FR")} MAD
                </p>
              </div>

              {/* Card 6: Bénéfice Net Final & Marge Nette (%) */}
              <div
                className={cn(
                  "rounded-2xl border min-w-0 p-3 sm:p-4 shadow-xs space-y-1",
                  effectiveMetrics.finalNetProfitMad >= 0
                    ? "border-emerald-500/35 bg-gradient-to-br from-emerald-500/10 via-card to-card"
                    : "border-rose-500/35 bg-gradient-to-br from-rose-500/10 via-card to-card"
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="admin-kpi-label text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    Bénéfice net
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-extrabold tabular-nums",
                      effectiveMetrics.finalNetProfitMad >= 0
                        ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                        : "bg-rose-500/20 text-rose-600"
                    )}
                  >
                    Marge : {effectiveMetrics.finalNetMarginPct}%
                  </span>
                </div>
                <p
                  className={cn(
                    "admin-kpi-value font-display text-2xl font-black tabular-nums sm:text-3xl",
                    effectiveMetrics.finalNetProfitMad >= 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-rose-600"
                  )}
                >
                  {effectiveMetrics.finalNetProfitMad.toLocaleString("fr-FR")} MAD
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Encaissé − COGS − Livraison/RTO − Pub ({effectiveMetrics.totalAdSpendMad} MAD) − Autres ({kpis.otherExpensesMad} MAD)
                </p>
              </div>
            </div>

            {/* 2. COD Operational Health Ratios (Green / Orange / Red indicators) */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
              {(() => {
                const confBadge = getRatioBadge(kpis.confirmationRatePct, {
                  good: 70,
                  warn: 50,
                });
                const delivBadge = getRatioBadge(kpis.deliveryRatePct, {
                  good: 75,
                  warn: 55,
                });
                const rtoBadge = getRatioBadge(kpis.rtoRatePct, {
                  good: 12,
                  warn: 24,
                  lowerIsBetter: true,
                });
                const aovBadge = getRatioBadge(kpis.aovMad, {
                  good: 220,
                  warn: 140,
                });

                const ratios = [
                  {
                    title: "Confirmation",
                    value: `${kpis.confirmationRatePct}%`,
                    pctWidth: Math.min(100, kpis.confirmationRatePct),
                    formula: `${kpis.confirmedCount + kpis.shippedCount + kpis.deliveredCount} confirmées+ sur ${kpis.totalOrders} cmd`,
                    badge: confBadge,
                  },
                  {
                    title: "Livraison",
                    value: `${kpis.deliveryRatePct}%`,
                    pctWidth: Math.min(100, kpis.deliveryRatePct),
                    formula: `${kpis.deliveredCount} livrées / ${kpis.shippedCount + kpis.deliveredCount + kpis.returnedCount} expédiées+`,
                    badge: delivBadge,
                  },
                  {
                    title: "Retours (RTO)",
                    value: `${kpis.rtoRatePct}%`,
                    pctWidth: Math.min(100, kpis.rtoRatePct),
                    formula: `${kpis.returnedCount} retours / ${kpis.shippedCount + kpis.deliveredCount + kpis.returnedCount} expédiées+`,
                    badge: rtoBadge,
                  },
                  {
                    title: "Panier moyen",
                    value: `${kpis.aovMad.toLocaleString("fr-FR")} MAD`,
                    pctWidth: Math.min(100, Math.round((kpis.aovMad / 400) * 100)),
                    formula: "Revenu encaissé / commandes livrées",
                    badge: aovBadge,
                  },
                ];

                return ratios.map((r) => (
                  <div
                    key={r.title}
                    className="rounded-2xl border border-border bg-card min-w-0 p-3 sm:p-4 shadow-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                      <span className="admin-kpi-label text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                        {r.title}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-extrabold",
                          r.badge.cls
                        )}
                      >
                        {r.badge.label}
                      </span>
                    </div>
                    <p className="admin-kpi-value font-display text-2xl font-black text-foreground tabular-nums">
                      {r.value}
                    </p>
                    <div className="h-1.5 w-full rounded-full bg-muted/60 overflow-hidden">
                      <div
                        className={cn("h-full rounded-full transition-all", r.badge.barCls)}
                        style={{ width: `${Math.max(4, r.pctWidth)}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground">{r.formula}</p>
                  </div>
                ));
              })()}
            </div>
          </>
        )
      )}

      <div className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-1.5">
            <Truck size={14} className="text-[#2A7B7B]" />
            <span className="text-muted-foreground font-medium">
              Livraison moy. :
            </span>
            <input
              type="number"
              min="0"
              value={shippingPerOrder}
              onChange={(e) => setShippingPerOrder(e.target.value)}
              className="w-16 h-8 rounded-lg border border-border bg-background px-2 text-xs font-bold text-center"
            />
            <span className="text-muted-foreground font-bold">MAD</span>
          </label>

          <label className="flex items-center gap-1.5">
            <RotateCcw size={13} className="text-[#F47B56]" />
            <span className="text-muted-foreground font-medium">
              Coût RTO moy. :
            </span>
            <input
              type="number"
              min="0"
              value={rtoFeePerOrder}
              onChange={(e) => setRtoFeePerOrder(e.target.value)}
              className="w-16 h-8 rounded-lg border border-border bg-background px-2 text-xs font-bold text-center"
            />
            <span className="text-muted-foreground font-bold">MAD</span>
          </label>
        </div>

        {/* Live Ad Spend / ROAS Strip */}
        <div className="pt-3 border-t border-border/70 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
              <Megaphone size={14} className="text-[#F47B56]" />
              Dépenses Pubs (Meta / TikTok) :
            </span>
            <span className="rounded-lg bg-muted/60 px-2.5 py-1 font-bold text-foreground">
              Journal : {kpis ? kpis.adSpendMad.toLocaleString("fr-FR") : 0} MAD
            </span>
            <span className="text-muted-foreground">+</span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="0"
                placeholder="Ajouter budget pub (MAD)..."
                value={extraAdSpendInput}
                onChange={(e) => setExtraAdSpendInput(e.target.value)}
                className="w-44 h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold outline-none focus:border-[#2A7B7B]"
              />
              {simulatedExtraAds > 0 && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleSaveQuickAdSpend()}
                  disabled={savingQuickAdSpend}
                  className="h-8 rounded-lg bg-[#2A7B7B] hover:bg-[#226666] text-white text-[11px] font-bold cursor-pointer"
                >
                  {savingQuickAdSpend ? (
                    <LoaderCircle size={12} className="animate-spin mr-1" />
                  ) : (
                    <Save size={12} className="mr-1" />
                  )}
                  Enregistrer
                </Button>
              )}
            </div>
          </div>

          {effectiveMetrics && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-full bg-[#2A7B7B]/12 text-[#2A7B7B] px-3 py-1 font-extrabold">
                ROAS Réel (Encaissé) : {effectiveMetrics.realRoas}x
              </span>
              <span className="rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 px-3 py-1 font-bold">
                ROAS Brut : {effectiveMetrics.blendedRoas}x
              </span>
            </div>
          )}
        </div>
      </div>

      {!loading &&
        kpis &&
        effectiveMetrics && (
          <>
            {/* 3. Charts Row 1: Curve 1 (Line/Area Chart) + Curve 2 (Donut Chart) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs">
                <RevenueProfitAreaChart data={dailySeries} />
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs">
                <CodStatusDonutChart
                  breakdown={statusBreakdown}
                  totalOrders={kpis.totalOrders}
                />
              </div>
            </div>

            {/* 4. Charts Row 2: Curve 3 (Top Products Bar Chart) + Expense Logger */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs">
                <TopProductsProfitBarChart products={productProfitability} />
              </div>

              <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs flex flex-col">
                <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Megaphone size={16} className="text-[#F47B56]" />
                    <h2 className="font-display text-base font-bold">
                      Dépenses ({expenses.length})
                    </h2>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={openNewExpense}
                    className="h-8 rounded-xl bg-[#2A7B7B] hover:bg-[#226666] text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus size={13} className="mr-1" />
                    Dépense
                  </Button>
                </div>
                <div className="overflow-x-auto flex-1">
                  <table role="table" className="admin-responsive-table w-full text-left text-xs">
                    <thead role="rowgroup">
                      <tr role="row" className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase text-muted-foreground">
                        <th role="columnheader" className="px-4 py-2.5">Date</th>
                        <th role="columnheader" className="px-3 py-2.5">Libellé &amp; Catégorie</th>
                        <th role="columnheader" className="px-3 py-2.5 text-right">Montant</th>
                        <th role="columnheader" className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup" className="divide-y divide-border">
                      {expenses.length === 0 ? (
                        <tr role="row">
                          <td role="cell"
                            colSpan={4}
                            className="py-10 text-center text-muted-foreground"
                          >
                            Aucune dépense enregistrée sur cette période.
                          </td>
                        </tr>
                      ) : (
                        expenses.map((exp) => (
                          <tr role="row" key={exp.id} className="hover:bg-muted/20">
                            <td role="cell" data-label="Date" className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                              {exp.expense_date}
                            </td>
                            <td role="cell" data-label="Dépense" className="px-3 py-3">
                              <p className="font-bold text-foreground">
                                {exp.title}
                              </p>
                              <span className="text-[10px] font-semibold text-[#2A7B7B]">
                                {CATEGORY_LABELS[exp.category]}
                              </span>
                            </td>
                            <td role="cell" data-label="Montant" className="px-3 py-3 text-right font-bold text-[#F47B56] whitespace-nowrap">
                              {Number(exp.amount).toLocaleString("fr-FR")} MAD
                            </td>
                            <td role="cell" data-label="Actions" className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditExpense(exp)}
                                  className="size-7 rounded-lg border border-border grid place-items-center hover:border-[#2A7B7B] cursor-pointer"
                                  title="Modifier"
                                >
                                  <Edit2 size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteExpense(exp.id)}
                                  className="size-7 rounded-lg border border-rose-500/30 text-rose-600 grid place-items-center hover:bg-rose-500/10 cursor-pointer"
                                  title="Supprimer"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* 5. Financial Ledger Table (Delivered & Returned Orders) + CSV Export */}
            <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet size={18} className="text-[#2A7B7B]" />
                  <div>
                    <h2 className="font-display text-base font-bold text-foreground">
                      Grand livre ({filteredLedger.length} commandes finalisées)
                    </h2>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      ["all", "Toutes"],
                      ["delivered", "Livrées"],
                      ["returned", "Retours / RTO"],
                    ] as [LedgerFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setLedgerFilter(key)}
                      className={cn(
                        "px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer",
                        ledgerFilter === key
                          ? "bg-[#2A7B7B] text-white"
                          : "border border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {label}
                    </button>
                  ))}

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleExportCsv}
                    className="h-8 rounded-xl text-xs font-bold cursor-pointer border-[#2A7B7B]/40 text-[#2A7B7B] hover:bg-[#2A7B7B]/10"
                  >
                    <Download size={13} className="mr-1.5" />
                    Exporter Rapport Financier (CSV)
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table role="table" className="admin-responsive-table w-full text-left text-xs">
                  <thead role="rowgroup">
                    <tr role="row" className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th role="columnheader" className="px-4 py-3">Commande &amp; Date</th>
                      <th role="columnheader" className="px-3 py-3">Client / Ville</th>
                      <th role="columnheader" className="px-3 py-3">Articles</th>
                      <th role="columnheader" className="px-3 py-3">Statut</th>
                      <th role="columnheader" className="px-3 py-3 text-right">Revenu Encaissé</th>
                      <th role="columnheader" className="px-3 py-3 text-right">COGS</th>
                      <th role="columnheader" className="px-3 py-3 text-right">Livraison / RTO</th>
                      <th role="columnheader" className="px-4 py-3 text-right">Marge Nette</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="divide-y divide-border">
                    {filteredLedger.length === 0 ? (
                      <tr role="row">
                        <td role="cell"
                          colSpan={8}
                          className="py-10 text-center text-muted-foreground"
                        >
                          Aucune commande livrée ou retournée sur cette période.
                        </td>
                      </tr>
                    ) : (
                      filteredLedger.map((row) => (
                        <tr role="row" key={row.id} className="hover:bg-muted/20">
                          <td role="cell" data-label="Commande" className="px-4 py-3 whitespace-nowrap">
                            <p className="font-mono font-bold text-foreground">
                              #{row.id.slice(-8)}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {row.createdAt ? row.createdAt.slice(0, 10) : "—"}
                            </p>
                          </td>
                          <td role="cell" data-label="Client / Ville" className="px-3 py-3">
                            <p className="font-bold text-foreground">
                              {row.customerName}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {row.customerCity}
                            </p>
                          </td>
                          <td role="cell" data-label="Articles" className="px-3 py-3 max-w-[220px]">
                            <p className="truncate font-medium text-foreground">
                              {row.itemsSummary}
                            </p>
                          </td>
                          <td role="cell" data-label="Statut" className="px-3 py-3 whitespace-nowrap">
                            {row.status === "delivered" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 size={10} /> Livrée
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#F47B56]/15 px-2.5 py-0.5 text-[10px] font-extrabold text-[#C8532F]">
                                <RotateCcw size={10} /> Retour / RTO
                              </span>
                            )}
                          </td>
                          <td role="cell" data-label="Revenu encaissé" className="px-3 py-3 text-right font-bold tabular-nums whitespace-nowrap">
                            {row.collectedRevenueMad.toLocaleString("fr-FR")} MAD
                          </td>
                          <td role="cell" data-label="COGS" className="px-3 py-3 text-right text-muted-foreground tabular-nums whitespace-nowrap">
                            {row.cogsMad.toLocaleString("fr-FR")} MAD
                          </td>
                          <td role="cell" data-label="Livraison / RTO" className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-amber-700 dark:text-amber-400">
                            {row.status === "delivered"
                              ? `${row.shippingCostMad} MAD`
                              : `-${row.rtoLossMad} MAD`}
                          </td>
                          <td role="cell" data-label="Marge nette"
                            className={cn(
                              "px-4 py-3 text-right font-extrabold tabular-nums whitespace-nowrap",
                              row.netMarginMad >= 0
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-rose-600"
                            )}
                          >
                            {row.netMarginMad >= 0 ? "+" : ""}
                            {row.netMarginMad.toLocaleString("fr-FR")} MAD{" "}
                            {row.status === "delivered" && (
                              <span className="text-[10px] font-semibold opacity-80">
                                ({row.marginPct}%)
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

      {/* Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                {editingExpense ? "Modifier la dépense" : "Nouvelle dépense"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1">Libellé *</label>
                <input
                  required
                  type="text"
                  placeholder="Ex: Campagne Meta Ads, Cartons d'emballage..."
                  value={expenseForm.title}
                  onChange={(e) =>
                    setExpenseForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Catégorie *
                  </label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) =>
                      setExpenseForm((prev) => ({
                        ...prev,
                        category: e.target.value as ExpenseCategory,
                      }))
                    }
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-semibold"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    Montant (MAD) *
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={expenseForm.amount}
                    onChange={(e) =>
                      setExpenseForm((prev) => ({
                        ...prev,
                        amount: e.target.value,
                      }))
                    }
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Date *</label>
                <input
                  required
                  type="date"
                  value={expenseForm.expense_date}
                  onChange={(e) =>
                    setExpenseForm((prev) => ({
                      ...prev,
                      expense_date: e.target.value,
                    }))
                  }
                  className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={expenseForm.notes}
                  onChange={(e) =>
                    setExpenseForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs"
                />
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
                  disabled={savingExpense}
                  className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  {savingExpense ? (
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
