"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { Expense } from "../model";
import { EXPENSE_CATEGORIES, type FinanceCenterReport } from "./model";
import styles from "./center.module.css";

type Locale = "fr" | "ar";
export type ExpenseAction = { kind: "add" } | { kind: "edit" | "delete"; expense: Expense };
type JournalRow = {
  key: string;
  date: string;
  type: string;
  label: string;
  category: string;
  amount: number;
  expense?: Expense;
};
const EXPENSE_ENDPOINT = "/api/admin/finance";
const PAGE_SIZE = 25;

function journal(report: FinanceCenterReport, locale: Locale): JournalRow[] {
  const ar = locale === "ar";
  const status: Record<string, string> = ar
    ? { confirmed: "مؤكد", preparing: "قيد التحضير", shipped: "مشحون", delivered: "مسلّم" }
    : { confirmed: "Confirmée", preparing: "En préparation", shipped: "Expédiée", delivered: "Livrée" };
  const rows = [
    ...report.orders.map((order) => ({
      key: "order:" + order.id,
      date: order.day, type: ar ? "إيراد" : "Revenu",
      label: (ar ? "طلب " : "Commande ") + "#" + order.id,
      category: status[order.status] ?? order.status, amount: order.amount,
    })),
    ...report.expenses.map((expense) => ({
      key: "expense:" + expense.id,
      date: expense.expense_date, type: ar ? "مصروف" : "Charge", label: expense.title,
      category: EXPENSE_CATEGORIES.find(([value]) => value === expense.category)?.[ar ? 2 : 1] ?? expense.category,
      amount: -Number(expense.amount), expense,
    })),
  ];
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

export function downloadCsv(report: FinanceCenterReport, locale: Locale) {
  function escape(value: string) {
    // Prevent spreadsheet applications from evaluating user-entered fields as formulas.
    const safe = /^[\s\uFEFF]*[=+\-@]/u.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const headers = locale === "ar"
    ? ["التاريخ", "النوع", "البيان", "الفئة / الحالة", "المبلغ (MAD)", "الملاحظات"]
    : ["Date", "Type", "Libellé", "Catégorie / statut", "Montant (MAD)", "Notes"];
  const lines = [headers.map(escape).join(";"), ...journal(report, locale).map((row) => [
    ...[row.date, row.type, row.label, row.category].map(escape),
    row.amount.toFixed(2).replace(".", ","),
    escape(row.expense?.notes ?? ""),
  ].join(";"))];
  const blob = new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "teflook-finance-" + report.range.date_from + "_" + report.range.date_to + ".csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Transactions({ report, locale, canEdit, formatMoney, formatDate, onAction }: {
  report: FinanceCenterReport;
  locale: Locale;
  canEdit: boolean;
  formatMoney: (amount: number) => string;
  formatDate: (date: string) => string;
  onAction: (kind: "edit" | "delete", expense: Expense) => void;
}) {
  const [page, setPage] = useState(0);
  const rows = journal(report, locale);
  const count = Math.ceil(rows.length / PAGE_SIZE);
  const ar = locale === "ar";
  const labels = ar
    ? ["التاريخ", "النوع", "البيان", "الفئة / الحالة", "المبلغ", "الإجراءات"]
    : ["Date", "Type", "Libellé", "Catégorie / statut", "Montant", "Actions"];

  return (
    <section className={styles.panel} aria-label={ar ? "سجل المعاملات" : "Journal des transactions"}>
      {rows.length === 0 ? <p>{ar ? "لا توجد معاملات في هذه الفترة." : "Aucune transaction sur cette période."}</p> : (
        <>
          <div className={styles.tableScroll + " admin-scroll-region"} role="region" aria-label="Transactions" tabIndex={0}>
            <table className={styles.table}>
              <thead><tr>{labels.slice(0, canEdit ? labels.length : -1).map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody>{rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => (
                <tr key={row.key}>
                  <td>{formatDate(row.date)}</td>
                  <td><span className={row.expense ? styles.expenseTag : styles.revenueTag}>{row.type}</span></td>
                  <td><bdi>{row.label}</bdi>{row.expense?.notes && <p className={styles.subtle} dir="auto">{row.expense.notes}</p>}</td>
                  <td>{row.category}</td>
                  <td><bdi>{formatMoney(row.amount)}</bdi></td>
                  {canEdit && <td>{row.expense && (
                    <div className={styles.controls}>
                      <button type="button" className={styles.icon} aria-label={(ar ? "تعديل " : "Modifier ") + row.label}
                        onClick={() => row.expense && onAction("edit", row.expense)}><Pencil size={16} aria-hidden="true" /></button>
                      <button type="button" className={styles.icon} aria-label={(ar ? "حذف " : "Supprimer ") + row.label}
                        onClick={() => row.expense && onAction("delete", row.expense)}><Trash2 size={16} aria-hidden="true" /></button>
                    </div>
                  )}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
          {count > 1 && <div className={styles.pagination}>
            <button type="button" className={styles.control} disabled={page === 0} onClick={() => setPage(page - 1)}>{ar ? "السابق" : "Précédent"}</button>
            <span aria-live="polite"><bdi>{page + 1} / {count}</bdi></span>
            <button type="button" className={styles.control} disabled={page >= count - 1} onClick={() => setPage(page + 1)}>{ar ? "التالي" : "Suivant"}</button>
          </div>}
        </>
      )}
    </section>
  );
}

export function ExpenseDialog({ action, locale, date, onClose, onSaved }: {
  action: ExpenseAction;
  locale: Locale;
  date: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const expense = action.kind === "add" ? null : action.expense;
  const removing = action.kind === "delete";
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const title = removing ? t("Supprimer la charge", "حذف المصروف") : expense
    ? t("Modifier la charge", "تعديل المصروف") : t("Ajouter une charge", "إضافة مصروف");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError("");
    const data = new FormData(event.currentTarget);
    const label = String(data.get("title") ?? "").trim();
    if (!removing && !label) {
      setError(t("Renseignez un libellé.", "أدخل بيان المصروف."));
      return;
    }
    setPending(true);
    try {
      const response = await fetch(removing ? EXPENSE_ENDPOINT + "?id=" + encodeURIComponent(action.expense.id) : EXPENSE_ENDPOINT, {
        method: removing ? "DELETE" : expense ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: removing ? undefined : JSON.stringify({
          id: expense?.id, title: label, category: data.get("category"), amount: Number(data.get("amount")),
          expense_date: data.get("expense_date"), notes: data.get("notes"),
        }),
      });
      if (!response.ok) throw new Error("Expense mutation failed");
      onSaved(removing ? t("Charge supprimée.", "تم حذف المصروف.") : t("Charge enregistrée.", "تم حفظ المصروف."));
    } catch {
      setError(t("Impossible d’appliquer la modification.", "تعذر تطبيق التعديل."));
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="finance-expense-title"
      onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
      <h2 id="finance-expense-title">{title}</h2>
      <form onSubmit={submit}>
        {removing ? <p>{t("Confirmer la suppression définitive de cette charge ?", "هل تؤكد حذف هذا المصروف نهائيًا؟")} <strong dir="auto">{expense?.title}</strong></p> : (
          <>
            <label>{t("Libellé", "البيان")}<input required name="title" dir="auto" maxLength={180} defaultValue={expense?.title} /></label>
            <label>{t("Catégorie", "الفئة")}
              <select name="category" defaultValue={expense?.category ?? "ads"}>
                {EXPENSE_CATEGORIES.map(([value, fr, ar]) => <option key={value} value={value}>{t(fr, ar)}</option>)}
              </select>
            </label>
            <div className={styles.formGrid}>
              <label>{t("Montant (MAD)", "المبلغ (MAD)")}
                <input required type="number" min="0" max="99999999.99" step="0.01" name="amount" defaultValue={expense?.amount} />
              </label>
              <label>{t("Date", "التاريخ")}<input required type="date" name="expense_date" defaultValue={expense?.expense_date ?? date} /></label>
            </div>
            <label>{t("Notes", "ملاحظات")}<textarea name="notes" dir="auto" maxLength={2000} rows={3} defaultValue={expense?.notes ?? ""} /></label>
          </>
        )}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.controls}>
          <button type="button" className={styles.control} disabled={pending} onClick={onClose}>{t("Annuler", "إلغاء")}</button>
          <button type="submit" className={removing ? styles.danger : styles.primary} disabled={pending}>
            {pending ? t("En cours…", "جارٍ التنفيذ…") : removing ? t("Confirmer la suppression", "تأكيد الحذف") : t("Enregistrer", "حفظ")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
