"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowDownLeft, ArrowUpRight, Calculator, Download, Layers, MessageCircle, Package,
  Pencil, Plus, Receipt, Settings2, Trash2, Wallet, X,
} from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { adminFetch } from "@/lib/admin-offline";
import { cn } from "@/lib/utils";
import {
  casablancaDay, DEFAULT_COURIER, EXPENSE_TYPES, FINANCE_DATA_PATH, FINANCE_PRICING_PATH,
  mad, nonNegative, percent, PERIODS, profit, ratio,
  type Expense, type FinanceReport, type FinanceRow, type Period,
} from "./model";
import {
  fieldGrid, inputStyle, MetricCard, Metrics, NumericField, panel, primaryButton,
  secondaryButton, SectionTitle,
} from "./ui";

const COURIER_KEY = "teflook-finance-courier-v1";
const EXPENSE_ENDPOINT = "/api/admin/finance";

function Breakdown({ rows }: { rows: FinanceRow[] }) {
  if (rows.length === 0) return <p className="py-4 text-sm text-muted-foreground">Aucun colis livré ou retourné sur cette période.</p>;

  return <ul className="divide-y divide-border">
    {rows.map((row) => (
      <li key={row.id} className="grid min-w-0 gap-2 py-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,2fr)] sm:items-center">
        <div>
          <h3 className="text-sm font-medium">{row.title}</h3>
          <p className="text-xs text-muted-foreground">{row.units} unités livrées</p>
        </div>
        <dl className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <dt className="text-muted-foreground">CA encaissé</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{mad(row.revenue)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Profit net estimé</dt>
            <dd className={cn("mt-0.5 font-semibold tabular-nums", profit(row) < 0 && "text-destructive")}>
              {mad(profit(row))}
            </dd>
          </div>
        </dl>
      </li>
    ))}
  </ul>;
}

function ExpenseDialog({ expense, onClose, onSaved }: {
  expense: Expense | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(expense?.title ?? "");
  const [category, setCategory] = useState<Expense["category"]>(expense?.category ?? "ads");
  const [typeIndex, setTypeIndex] = useState("0");
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [date, setDate] = useState(expense?.expense_date ?? casablancaDay());
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const expenseType = EXPENSE_TYPES[Number(typeIndex)];

  useEffect(() => {
    const element = dialog.current;
    if (!element?.open) element?.showModal();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const detail = title.trim();
    if (expense && !detail) {
      setError("Renseignez un libellé.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await adminFetch(EXPENSE_ENDPOINT, {
        method: expense ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: expense?.id,
          title: expense ? detail : [expenseType.label, detail].filter(Boolean).join(" · "),
          category: expense ? category : expenseType.category,
          amount: Number(amount),
          expense_date: date,
          notes: notes.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Impossible d’enregistrer la dépense.");
      onSaved(expense ? "Dépense mise à jour." : "Dépense ajoutée.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Impossible d’enregistrer la dépense.");
    } finally {
      setPending(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="expense-dialog-title"
    onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}
    className="fixed inset-x-0 bottom-0 m-0 mt-auto max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-border bg-card p-4 text-card-foreground shadow-xl backdrop:bg-black/50 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-2xl sm:p-6">
    <header className="mb-4 flex items-center justify-between gap-3">
      <h2 id="expense-dialog-title" className="font-semibold">{expense ? "Modifier la dépense" : "Ajouter une dépense"}</h2>
      <button type="button" aria-label="Fermer" onClick={onClose} disabled={pending} className={secondaryButton}><X size={16} /></button>
    </header>
    <form onSubmit={(event) => void save(event)} className="space-y-4">
      {expense
        ? <label className="block text-xs font-medium text-muted-foreground">Catégorie
          <select value={category} onChange={(event) => setCategory(event.target.value as Expense["category"])} className={inputStyle}>
            <option value="ads">Publicité</option><option value="packaging">Packaging / Inserts TefLook</option>
            <option value="shipping">Livraison (facture transporteur)</option><option value="software">Logiciels & SaaS</option><option value="other">Autres frais</option>
          </select>
        </label>
        : <label className="block text-xs font-medium text-muted-foreground">Type de dépense
          <select value={typeIndex} onChange={(event) => setTypeIndex(event.target.value)} className={inputStyle}>
            {EXPENSE_TYPES.map((type, index) => <option value={index} key={type.label}>{type.label}</option>)}
          </select>
        </label>}
      <label className="block text-xs font-medium text-muted-foreground">{expense ? "Libellé" : "Détail (facultatif)"}
        <input className={inputStyle} value={title} onChange={(event) => setTitle(event.target.value)} required={Boolean(expense)} maxLength={160} />
      </label>
      <div className={fieldGrid}>
        <label className="block min-w-0 text-xs font-medium text-muted-foreground">Montant (MAD)
          <input className={inputStyle} type="number" inputMode="decimal" min="0.01" max="99999999.99" step="0.01"
            value={amount} onChange={(event) => setAmount(event.target.value)} required />
        </label>
        <label className="block min-w-0 text-xs font-medium text-muted-foreground">Date
          <input className={inputStyle} type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
        </label>
      </div>
      <label className="block text-xs font-medium text-muted-foreground">Notes
        <textarea className={inputStyle} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} />
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <button type="submit" disabled={pending} className={primaryButton}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
    </form>
  </dialog>;
}

function exportReport(report: FinanceReport, period: Period) {
  const charges = report.cogs + report.deliveryFees + report.returnFees + report.manual;
  const net = report.collected - charges;
  const csvRows = [
    ["Période", PERIODS.find(([key]) => key === period)?.[1] ?? period],
    ["Indicateur", "Valeur"],
    ["CA brut", report.gross], ["CA encaissé", report.collected],
    ["COGS", report.cogs], ["Frais livraison", report.deliveryFees], ["Frais retours", report.returnFees],
    ["Dépenses manuelles hors livraison", report.manual], ["Confirmation WhatsApp", 0],
    ["Profit net", net], ["Marge nette %", ratio(net, report.collected)], ["ROI %", ratio(net, charges)],
    [],
    ["Type", "Libellé", "Unités livrées", "CA encaissé", "COGS", "Transport", "Frais répartis", "Profit net"],
    ...[["Produit", report.products], ["Pilier", report.pillars]].flatMap(([type, rows]) =>
      (rows as FinanceRow[]).map((row) => [type, row.title, row.units, row.revenue, row.cogs, row.courier, row.overhead, profit(row)])
    ),
    [],
    ["Date", "Dépense", "Catégorie", "Montant"],
    ...report.expenses.map((expense) => [expense.expense_date, expense.title, expense.category, expense.amount]),
  ];
  const csv = csvRows.map((row) => row.map((value) => {
    const text = typeof value === "string" && /^[\s]*[=+\-@]/.test(value) ? "'" + value : String(value ?? "");
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `teflook-cod-${period}-${casablancaDay()}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function FinancePage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canManage = isSuperAdmin || permissions.orders.edit || permissions.funnel_analytics.edit;
  const [period, setPeriod] = useState<Period>("month");
  const [courier, setCourier] = useState(DEFAULT_COURIER);
  const [courierDraft, setCourierDraft] = useState({ delivery: "35", returned: "15" });
  const [settingsReady, setSettingsReady] = useState(false);
  const [result, setResult] = useState<{ key: string; report: FinanceReport } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{ expense: Expense | null } | null>(null);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const stored = JSON.parse(localStorage.getItem(COURIER_KEY) ?? "null");
        if (typeof stored?.delivery === "number" && typeof stored?.returned === "number") {
          const settings = { delivery: nonNegative(stored.delivery), returned: nonNegative(stored.returned) };
          setCourier(settings);
          setCourierDraft({ delivery: String(settings.delivery), returned: String(settings.returned) });
        }
      } catch { /* Default carrier assumptions are available without browser storage. */ }
      setSettingsReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const query = new URLSearchParams({
    period, delivery: String(courier.delivery), returned: String(courier.returned),
  }).toString();
  const key = `${query}&revision=${revision}`;
  const report = result?.key === key ? result.report : null;
  const error = failure?.key === key ? failure.message : null;

  useEffect(() => {
    if (!settingsReady) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await adminFetch(`${FINANCE_DATA_PATH}?${query}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Impossible de charger le rapport.");
        if (!controller.signal.aborted) {
          setFailure(null);
          setResult({ key, report: data });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult(null);
          setFailure({ key, message: error instanceof Error ? error.message : "Impossible de charger le rapport." });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [key, query, settingsReady]);

  function applyCourier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const updated = { delivery: nonNegative(courierDraft.delivery), returned: nonNegative(courierDraft.returned) };
    setCourier(updated);
    try { localStorage.setItem(COURIER_KEY, JSON.stringify(updated)); } catch { /* Apply for this session. */ }
  }

  function refresh(message: string) {
    setEditor(null);
    setRemoveId(null);
    setNotice({ message });
    setRevision((value) => value + 1);
  }

  async function deleteExpense(id: string) {
    if (removing) return;
    setRemoving(true);
    try {
      const response = await adminFetch(`${EXPENSE_ENDPOINT}?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Impossible de supprimer la dépense.");
      }
      refresh("Dépense supprimée.");
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "Échec de la suppression.", error: true });
    } finally {
      setRemoving(false);
    }
  }

  const charges = report ? report.cogs + report.deliveryFees + report.returnFees + report.manual : 0;
  const net = report ? report.collected - charges : 0;

  return <div data-cod-finance className="space-y-4 md:space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1.5">
        <h1>Trésorerie & Revenus COD</h1>
        <p className="text-sm text-muted-foreground">Entrées et sorties des commandes TefLook au Maroc, en dirhams (MAD).</p>
      </div>
      <Link href={FINANCE_PRICING_PATH} className={secondaryButton}><Calculator size={16} aria-hidden="true" /> Simulateur COD</Link>
    </header>

    <div role="group" aria-label="Période du rapport" className="flex min-w-0 max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-muted p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-fit">
      {PERIODS.map(([value, label]) => (
        <button type="button" key={value} aria-pressed={period === value}
          onClick={() => { setPeriod(value); setRemoveId(null); }}
          className={cn("min-h-10 shrink-0 rounded-lg px-2.5 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring sm:px-4 sm:text-sm",
            period === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
          {label}
        </button>
      ))}
    </div>

    {notice && <p role={notice.error ? "alert" : "status"} className={cn("text-sm", notice.error ? "text-destructive" : "text-muted-foreground")}>{notice.message}</p>}
    {error && <div className={cn(panel, "flex flex-wrap items-center gap-3")} role="alert">
      <p className="text-sm text-destructive">{error}</p>
      <button type="button" className={secondaryButton} onClick={() => setRevision((value) => value + 1)}>Réessayer</button>
    </div>}
    {!report && !error && <p role="status" className="text-sm text-muted-foreground">Chargement des données COD…</p>}
    {report && <>
      <section className={cn(panel, "space-y-3")}>
        <SectionTitle icon={Wallet}>Résultat net</SectionTitle>
        <dl className={fieldGrid + " md:grid-cols-3"}>
          <MetricCard label="Profit net réel" value={mad(net)} className={cn("col-span-2 md:col-span-1", net < 0 && "text-destructive")}>
            CA encaissé − {mad(charges)} de charges
          </MetricCard>
          <MetricCard label="Marge nette" value={percent(ratio(net, report.collected))} />
          <MetricCard label="ROI" value={percent(ratio(net, charges))} />
        </dl>
        <p className="text-xs text-muted-foreground">Marge = profit ÷ CA encaissé. ROI = profit ÷ charges. Période selon la date de commande et le fuseau du Maroc.</p>
        {report.missingCosts.length > 0 && <p role="status" className="text-sm text-muted-foreground">
          COGS manquant pour {report.missingCosts.length} produit(s) livré(s) · {report.missingCosts.slice(0, 4).join(", ")}{report.missingCosts.length > 4 && "…"}. Le profit peut être surestimé.
        </p>}
        {!report.expensesAvailable && <p role="status" className="text-sm text-muted-foreground">
          Le journal Supabase des dépenses est indisponible. Le profit affiché exclut ces dépenses.
        </p>}
      </section>

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2 lg:gap-6">
        <section className={cn(panel, "space-y-3")}>
          <SectionTitle icon={ArrowDownLeft}>Entrées (Revenus)</SectionTitle>
          <dl className={fieldGrid}>
            <MetricCard label="CA encaissé" value={mad(report.collected)} className="col-span-2">{report.delivered} colis livrés</MetricCard>
            <MetricCard label="CA brut" value={mad(report.gross)}>{report.orders} commandes, tous statuts</MetricCard>
            <MetricCard label="Panier moyen (AOV)" value={mad(report.delivered > 0 ? report.collected / report.delivered : null)}>Sur les colis livrés</MetricCard>
          </dl>
        </section>
        <section className={cn(panel, "space-y-3")}>
          <SectionTitle icon={ArrowUpRight}>Sorties (Dépenses)</SectionTitle>
          <Metrics rows={[
            { label: "Coût produits livrés (COGS)", value: mad(report.cogs) },
            { label: "Frais de livraison", value: mad(report.deliveryFees) },
            { label: `Frais de retour (${report.returned})`, value: mad(report.returnFees) },
            { label: "Dépenses manuelles hors livraison", value: mad(report.manual) },
            { label: "Total charges", value: mad(charges), emphasis: true },
          ]} />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2 text-xs">
            <span className="flex min-w-0 items-center gap-2"><MessageCircle size={16} className="shrink-0" aria-hidden="true" /> Confirmation WhatsApp TefLook en 1 clic</span>
            <span className="rounded-full border border-border bg-card px-2 py-1 font-semibold">0 MAD</span>
          </div>
          <details className="rounded-xl border border-border bg-background p-3">
            <summary className="cursor-pointer text-sm font-medium"><Settings2 size={15} className="mr-1 inline" aria-hidden="true" /> Tarifs transporteur Maroc</summary>
            <p className="mt-2 text-xs text-muted-foreground">
              {report.recordedDeliveryFees ? "Une facture de livraison est enregistrée sur cette période et remplace le tarif par colis livré. " : ""}
              Ces tarifs sont enregistrés dans ce navigateur. Le forfait retour correspond au coût total d’un colis retourné.
            </p>
            <form onSubmit={applyCourier} className="mt-3 space-y-3">
              <div className={fieldGrid}>
                <NumericField label="Par colis livré (MAD)" value={courierDraft.delivery}
                  onChange={(value) => setCourierDraft((current) => ({ ...current, delivery: value }))} />
                <NumericField label="Par retour (MAD)" value={courierDraft.returned}
                  onChange={(value) => setCourierDraft((current) => ({ ...current, returned: value }))} />
              </div>
              <button type="submit" className={secondaryButton} disabled={courierDraft.delivery === "" || courierDraft.returned === ""}>Appliquer les tarifs</button>
            </form>
          </details>
        </section>
      </div>

      <section className={cn(panel, "space-y-4")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle icon={Receipt}>Journal des dépenses</SectionTitle>
          {canManage && <button type="button" className={primaryButton} disabled={!report.expensesAvailable}
            onClick={() => setEditor({ expense: null })}><Plus size={16} aria-hidden="true" /> Ajouter une dépense</button>}
        </div>
        <p className="text-xs text-muted-foreground">Inscrivez ici les frais de stock, sourcing ou packaging qui ne figurent pas déjà dans le COGS.</p>
        {report.expensesAvailable && (report.expenses.length === 0
          ? <p className="text-sm text-muted-foreground">Aucune dépense saisie sur cette période.</p>
          : <ul className="divide-y divide-border">
            {report.expenses.map((expense) => (
              <li key={expense.id} className="grid min-w-0 grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-2 py-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <p className="font-medium">{expense.title}</p>
                  <p className="text-xs text-muted-foreground">{expense.expense_date}</p>
                  {expense.notes && <p className="mt-0.5 text-xs text-muted-foreground">{expense.notes}</p>}
                </div>
                <span className="text-right font-semibold tabular-nums">{mad(Number(expense.amount))}</span>
                {canManage && <div className="col-span-2 flex flex-wrap justify-end gap-2 sm:col-span-1">
                  {removeId === expense.id
                    ? <>
                      <button type="button" className={secondaryButton} disabled={removing} onClick={() => setRemoveId(null)}>Annuler</button>
                      <button type="button" className={secondaryButton + " text-destructive"} disabled={removing}
                        onClick={() => void deleteExpense(expense.id)}>{removing ? "Suppression…" : "Confirmer"}</button>
                    </>
                    : <>
                      <button type="button" aria-label={`Modifier ${expense.title}`} className={secondaryButton}
                        onClick={() => setEditor({ expense })}><Pencil size={15} aria-hidden="true" /></button>
                      <button type="button" aria-label={`Supprimer ${expense.title}`} className={secondaryButton}
                        onClick={() => setRemoveId(expense.id)} disabled={removing}><Trash2 size={15} aria-hidden="true" /></button>
                    </>}
                </div>}
              </li>
            ))}
          </ul>)}
      </section>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-2xl text-xs text-muted-foreground">Les frais transporteur sont répartis par valeur des articles, les dépenses communes par CA encaissé. Chaque produit est compté dans son pilier principal.</p>
          <button type="button" className={secondaryButton} onClick={() => exportReport(report, period)}><Download size={16} aria-hidden="true" /> Exporter CSV</button>
        </div>
        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2 xl:gap-6">
          <section className={cn(panel, "space-y-2")}>
            <SectionTitle icon={Package}>Rentabilité par produit</SectionTitle>
            <Breakdown rows={report.products} />
          </section>
          <section className={cn(panel, "space-y-2")}>
            <SectionTitle icon={Layers}>Rentabilité par pilier</SectionTitle>
            <Breakdown rows={report.pillars} />
          </section>
        </div>
      </div>
    </>}
    {editor && <ExpenseDialog expense={editor.expense} onClose={() => setEditor(null)} onSaved={refresh} />}
  </div>;
}
