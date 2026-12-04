"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Download,
  Edit2,
  LoaderCircle,
  Megaphone,
  Package,
  Plus,
  Save,
  Trash2,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type RangeKey = "today" | "7d" | "30d" | "month" | "custom";
type ExpenseCategory = "ads" | "shipping" | "packaging" | "software" | "other";

interface FinanceKpis {
  totalOrders: number;
  pendingCount: number;
  confirmedCount: number;
  shippedCount: number;
  deliveredCount: number;
  cancelledCount: number;
  grossRevenueMad: number;
  deliveredRevenueMad: number;
  deliveryRatePct: number;
  rtoRatePct: number;
  aovMad: number;
  cogsMad: number;
  shippingFeesMad: number;
  loggedShippingMad: number;
  adSpendMad: number;
  otherExpensesMad: number;
  totalExpensesMad: number;
  grossProfitMad: number;
  netProfitMad: number;
  netMarginPct: number;
  mer: number;
  blendedRoas: number;
}

interface DailySeriesPoint {
  date: string;
  grossRevenue: number;
  deliveredRevenue: number;
  expenses: number;
  netProfit: number;
}

interface ProductProfitRow {
  id: string;
  title: string;
  unitsSold: number;
  revenueMad: number;
  cogsMad: number;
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

function formatDelta(current: number, previous: number): { label: string; positive: boolean } | null {
  if (previous === 0 && current === 0) return null;
  if (previous === 0) return { label: "+100%", positive: current >= 0 };
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(pct * 10) / 10;
  return {
    label: `${rounded >= 0 ? "+" : ""}${rounded}%`,
    positive: rounded >= 0,
  };
}

export default function AdminFinancePage() {
  const [range, setRange] = useState<RangeKey>("30d");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shippingPerOrder, setShippingPerOrder] = useState("35");

  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [kpis, setKpis] = useState<FinanceKpis | null>(null);
  const [prevKpis, setPrevKpis] = useState<FinanceKpis | null>(null);
  const [dailySeries, setDailySeries] = useState<DailySeriesPoint[]>([]);
  const [productProfitability, setProductProfitability] = useState<ProductProfitRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);

  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [expenseForm, setExpenseForm] = useState({
    title: "",
    category: "ads" as ExpenseCategory,
    amount: "",
    expense_date: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        range,
        shippingPerOrder: shippingPerOrder || "35",
      });
      if (range === "custom") {
        params.set("startDate", startDate);
        params.set("endDate", endDate);
      }
      const res = await fetch(`/api/admin/finance?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setNeedsMigration(Boolean(json.needsMigration));
        setKpis(json.kpis || null);
        setPrevKpis(json.previousKpis || null);
        setDailySeries(Array.isArray(json.dailySeries) ? json.dailySeries : []);
        setProductProfitability(
          Array.isArray(json.productProfitability) ? json.productProfitability : []
        );
        setExpenses(Array.isArray(json.expenses) ? json.expenses : []);
      }
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate, shippingPerOrder]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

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
    if (savingExpense) return;
    setSavingExpense(true);
    try {
      const res = await fetch("/api/admin/finance", {
        method: editingExpense ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingExpense ? { id: editingExpense.id } : {}),
          title: expenseForm.title,
          category: expenseForm.category,
          amount: Number(expenseForm.amount),
          expense_date: expenseForm.expense_date,
          notes: expenseForm.notes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(json?.error || "Erreur lors de l'enregistrement.", "error");
        return;
      }
      setModalOpen(false);
      showToast(editingExpense ? "Dépense mise à jour !" : "Dépense enregistrée !");
      await loadFinance();
    } finally {
      setSavingExpense(false);
    }
  }

  async function handleDeleteExpense(id: string) {
    const res = await fetch(`/api/admin/finance?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showToast("Dépense supprimée.");
      await loadFinance();
    } else {
      showToast("Impossible de supprimer la dépense.", "error");
    }
  }

  function handleExportCsv() {
    if (!kpis) return;
    const lines: string[] = [
      "Section,Metrique,Valeur",
      `KPI,CA Brut (MAD),${kpis.grossRevenueMad}`,
      `KPI,CA Encaisse / Livre (MAD),${kpis.deliveredRevenueMad}`,
      `KPI,Taux Livraison COD (%),${kpis.deliveryRatePct}`,
      `KPI,Taux RTO / Retour (%),${kpis.rtoRatePct}`,
      `KPI,Panier Moyen AOV (MAD),${kpis.aovMad}`,
      `KPI,COGS (MAD),${kpis.cogsMad}`,
      `KPI,Frais Livraison (MAD),${kpis.shippingFeesMad}`,
      `KPI,Depenses Pub (MAD),${kpis.adSpendMad}`,
      `KPI,Autres Depenses (MAD),${kpis.otherExpensesMad}`,
      `KPI,MER,${kpis.mer}`,
      `KPI,ROAS Blended,${kpis.blendedRoas}`,
      `KPI,Benefice Net Reel (MAD),${kpis.netProfitMad}`,
      `KPI,Marge Nette (%),${kpis.netMarginPct}`,
      "",
      "Depenses,Date,Categorie,Libelle,Montant (MAD),Notes",
      ...expenses.map(
        (e) =>
          `Depense,${e.expense_date},${e.category},"${e.title.replace(/"/g, '""')}",${e.amount},"${(e.notes || "").replace(/"/g, '""')}"`
      ),
      "",
      "Rentabilite Produit,Produit,Unites Livrees,CA (MAD),COGS (MAD),Marge Nette (MAD),Marge (%)",
      ...productProfitability.map(
        (p) =>
          `Produit,"${p.title.replace(/"/g, '""')}",${p.unitsSold},${p.revenueMad},${p.cogsMad},${p.netMarginMad},${p.marginPct}`
      ),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teflook-finance-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const maxChartVal = Math.max(
    1,
    ...dailySeries.map((d) => Math.max(d.deliveredRevenue, d.expenses, Math.abs(d.netProfit)))
  );

  const kpiCards = kpis
    ? [
        {
          label: "CA Brut (Commandes)",
          value: `${kpis.grossRevenueMad.toLocaleString("fr-FR")} MAD`,
          sub: `${kpis.totalOrders} commandes placées`,
          delta: prevKpis ? formatDelta(kpis.grossRevenueMad, prevKpis.grossRevenueMad) : null,
          accent: "text-foreground",
        },
        {
          label: "CA Encaissé (Livré COD)",
          value: `${kpis.deliveredRevenueMad.toLocaleString("fr-FR")} MAD`,
          sub: `${kpis.deliveredCount} commandes livrées`,
          delta: prevKpis
            ? formatDelta(kpis.deliveredRevenueMad, prevKpis.deliveredRevenueMad)
            : null,
          accent: "text-[#2E7D70] dark:text-[#63C7B6]",
        },
        {
          label: "Livraison COD vs RTO",
          value: `${kpis.deliveryRatePct}%`,
          sub: `Retour / Annulé (RTO) : ${kpis.rtoRatePct}%`,
          delta: prevKpis ? formatDelta(kpis.deliveryRatePct, prevKpis.deliveryRatePct) : null,
          accent: "text-[#3D998A]",
        },
        {
          label: "Panier Moyen (AOV)",
          value: `${kpis.aovMad.toLocaleString("fr-FR")} MAD`,
          sub: "Moyenne par colis livré",
          delta: prevKpis ? formatDelta(kpis.aovMad, prevKpis.aovMad) : null,
          accent: "text-foreground",
        },
        {
          label: "COGS (Coût Produits)",
          value: `${kpis.cogsMad.toLocaleString("fr-FR")} MAD`,
          sub: "Basé sur cost_price des kits livrés",
          delta: null,
          accent: "text-amber-700 dark:text-amber-400",
        },
        {
          label: "Frais Livraison & COD",
          value: `${kpis.shippingFeesMad.toLocaleString("fr-FR")} MAD`,
          sub:
            kpis.loggedShippingMad > 0
              ? "Dépenses livraison enregistrées"
              : `${shippingPerOrder} MAD × ${kpis.deliveredCount + kpis.shippedCount} colis`,
          delta: null,
          accent: "text-amber-700 dark:text-amber-400",
        },
        {
          label: "Pub & MER / ROAS",
          value: `${kpis.adSpendMad.toLocaleString("fr-FR")} MAD`,
          sub: `MER: ${kpis.mer}x · ROAS: ${kpis.blendedRoas}x`,
          delta: prevKpis ? formatDelta(kpis.mer, prevKpis.mer) : null,
          accent: "text-[#F47B56]",
        },
        {
          label: "Bénéfice Net Réel",
          value: `${kpis.netProfitMad.toLocaleString("fr-FR")} MAD`,
          sub: `Marge nette : ${kpis.netMarginPct}%`,
          delta: prevKpis ? formatDelta(kpis.netProfitMad, prevKpis.netProfitMad) : null,
          accent:
            kpis.netProfitMad >= 0
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-rose-600",
        },
      ]
    : [];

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

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
            <Wallet size={26} className="text-[#3D998A]" />
            <span>Finance &amp; KPIs COD Maroc</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Suivi du chiffre d&apos;affaires encaissé, COGS, dépenses publicitaires, MER et bénéfice net réel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportCsv}
            disabled={!kpis}
            className="rounded-xl text-xs font-bold cursor-pointer"
          >
            <Download size={14} className="mr-1.5" />
            Exporter CSV
          </Button>
          <Button
            type="button"
            onClick={openNewExpense}
            className="bg-[#3D998A] hover:bg-[#2E7D70] text-white font-bold rounded-xl text-xs cursor-pointer"
          >
            <Plus size={15} className="mr-1.5" />
            Ajouter une dépense
          </Button>
        </div>
      </div>

      {needsMigration && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
          Exécutez la migration{" "}
          <code className="font-mono font-bold">20261205000000_finance_cogs_and_expenses.sql</code>{" "}
          dans Supabase pour activer <code className="font-mono">cost_price</code> et{" "}
          <code className="font-mono">business_expenses</code>.
        </div>
      )}

      {/* Date Range Filters & Shipping Fee Setting */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["today", "Aujourd'hui"],
              ["7d", "7 jours"],
              ["30d", "30 jours"],
              ["month", "Ce mois"],
              ["custom", "Personnalisé"],
            ] as [RangeKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer",
                range === key
                  ? "bg-[#3D998A] text-white"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}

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

        <div className="flex items-center gap-2 text-xs">
          <Truck size={14} className="text-[#3D998A]" />
          <span className="text-muted-foreground font-medium">Coût livraison estimé/colis :</span>
          <input
            type="number"
            min="0"
            value={shippingPerOrder}
            onChange={(e) => setShippingPerOrder(e.target.value)}
            className="w-16 h-8 rounded-lg border border-border bg-background px-2 text-xs font-bold text-center"
          />
          <span className="text-muted-foreground font-bold">MAD</span>
        </div>
      </div>

      {loading ? (
        <div className="py-16 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-[#3D998A]" />
        </div>
      ) : (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {kpiCards.map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                    {card.label}
                  </span>
                  {card.delta && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold",
                        card.delta.positive
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-rose-500/15 text-rose-600"
                      )}
                    >
                      {card.delta.positive ? (
                        <ArrowUpRight size={11} />
                      ) : (
                        <ArrowDownRight size={11} />
                      )}
                      {card.delta.label}
                    </span>
                  )}
                </div>
                <p className={cn("font-display text-2xl font-black", card.accent)}>
                  {card.value}
                </p>
                <p className="text-[11px] text-muted-foreground">{card.sub}</p>
              </div>
            ))}
          </div>

          {/* Revenue vs Expenses & Net Profit Breakdown Chart */}
          <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  CA Encaissé vs. Dépenses &amp; Bénéfice Net
                </h2>
                <p className="text-xs text-muted-foreground">
                  Évolution journalière sur la période sélectionnée
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[#3D998A]" /> CA Livré
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[#F47B56]" /> Dépenses
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-emerald-600" /> Bénéfice Net
                </span>
              </div>
            </div>

            {dailySeries.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                Aucune donnée pour cette période.
              </p>
            ) : (
              <div className="overflow-x-auto pb-2">
                <div className="min-w-[540px] h-48 flex items-end gap-1.5 pt-4 border-b border-border">
                  {dailySeries.map((pt) => {
                    const revH = Math.round((pt.deliveredRevenue / maxChartVal) * 100);
                    const expH = Math.round((pt.expenses / maxChartVal) * 100);
                    const netH = Math.round((Math.max(0, pt.netProfit) / maxChartVal) * 100);
                    return (
                      <div
                        key={pt.date}
                        className="flex-1 flex flex-col items-center gap-1 group"
                        title={`${pt.date}\nCA Livré: ${pt.deliveredRevenue} MAD\nDépenses: ${pt.expenses} MAD\nNet: ${pt.netProfit} MAD`}
                      >
                        <div className="w-full h-36 flex items-end justify-center gap-0.5">
                          <div
                            className="w-2 rounded-t bg-[#3D998A]/85 transition-all"
                            style={{ height: `${Math.max(2, revH)}%` }}
                          />
                          <div
                            className="w-2 rounded-t bg-[#F47B56]/85 transition-all"
                            style={{ height: `${Math.max(2, expH)}%` }}
                          />
                          <div
                            className="w-2 rounded-t bg-emerald-600/85 transition-all"
                            style={{ height: `${Math.max(2, netH)}%` }}
                          />
                        </div>
                        <span className="text-[9px] text-muted-foreground rotate-0 truncate max-w-full">
                          {pt.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Per-Product Profitability & Expense Logger */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Per-Product Profitability Table */}
            <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Package size={16} className="text-[#3D998A]" />
                  <h2 className="font-display text-base font-bold">
                    Rentabilité par Produit (Commandes Livrées)
                  </h2>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase text-muted-foreground">
                      <th className="px-4 py-2.5">Kit / Produit</th>
                      <th className="px-3 py-2.5 text-center">Qté</th>
                      <th className="px-3 py-2.5 text-right">CA</th>
                      <th className="px-3 py-2.5 text-right">COGS</th>
                      <th className="px-4 py-2.5 text-right">Marge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {productProfitability.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-muted-foreground">
                          Aucune commande livrée sur cette période.
                        </td>
                      </tr>
                    ) : (
                      productProfitability.map((row) => (
                        <tr key={row.id} className="hover:bg-muted/20">
                          <td className="px-4 py-3 font-semibold text-foreground line-clamp-1 max-w-[180px]">
                            {row.title}
                          </td>
                          <td className="px-3 py-3 text-center font-bold">{row.unitsSold}</td>
                          <td className="px-3 py-3 text-right font-bold">
                            {row.revenueMad} MAD
                          </td>
                          <td className="px-3 py-3 text-right text-muted-foreground">
                            {row.cogsMad} MAD
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-emerald-700 dark:text-emerald-400">
                            {row.netMarginMad} MAD ({row.marginPct}%)
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Expense Logger Table */}
            <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Megaphone size={16} className="text-[#F47B56]" />
                  <h2 className="font-display text-base font-bold">
                    Journal des Dépenses ({expenses.length})
                  </h2>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={openNewExpense}
                  className="h-8 rounded-xl bg-[#3D998A] hover:bg-[#2E7D70] text-white text-xs font-bold cursor-pointer"
                >
                  <Plus size={13} className="mr-1" />
                  Dépense
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase text-muted-foreground">
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Libellé &amp; Catégorie</th>
                      <th className="px-3 py-2.5 text-right">Montant</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {expenses.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-muted-foreground">
                          Aucune dépense enregistrée sur cette période.
                        </td>
                      </tr>
                    ) : (
                      expenses.map((exp) => (
                        <tr key={exp.id} className="hover:bg-muted/20">
                          <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                            {exp.expense_date}
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-bold text-foreground">{exp.title}</p>
                            <span className="text-[10px] font-semibold text-[#3D998A]">
                              {CATEGORY_LABELS[exp.category]}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-bold text-[#F47B56] whitespace-nowrap">
                            {Number(exp.amount).toLocaleString("fr-FR")} MAD
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditExpense(exp)}
                                className="size-7 rounded-lg border border-border grid place-items-center hover:border-[#3D998A] cursor-pointer"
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Catégorie *</label>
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
                  <label className="block text-xs font-bold mb-1">Montant (MAD) *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={expenseForm.amount}
                    onChange={(e) =>
                      setExpenseForm((prev) => ({ ...prev, amount: e.target.value }))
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
                    setExpenseForm((prev) => ({ ...prev, expense_date: e.target.value }))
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
                  className="bg-[#3D998A] hover:bg-[#2E7D70] text-white font-bold rounded-xl text-xs cursor-pointer"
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
