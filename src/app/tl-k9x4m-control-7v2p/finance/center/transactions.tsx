"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  categoryLabel, FREQUENCY_UNITS, type ChargeType, type FinanceCenterData, type FinanceCenterReport,
  type Transaction, type TransactionType,
} from "./model";
import { mutateLedger, type LedgerMutation } from "./ledger";
import { parseTransaction } from "./validation";
import styles from "./center.module.css";

type Locale = "fr" | "ar";
export type TransactionAction = { kind: "add" } | { kind: "edit" | "delete"; entry: Transaction };
type JournalRow = {
  key: string;
  date: string;
  type: string;
  label: string;
  category: string;
  amount: number;
  entry: Transaction;
};
const PAGE_SIZE = 25;

function journal(report: FinanceCenterReport, locale: Locale): JournalRow[] {
  const ar = locale === "ar";
  const labels = new Map(report.categories.map((category) => [category.id, categoryLabel(category, locale)]));
  const rows = report.transactions.map((entry) => ({
    key: entry.order_id ? "order:" + entry.order_id : "entry:" + entry.id,
    date: entry.day,
    type: entry.type === "expense"
      ? ar ? "مصروف" : "Charge"
      : ar ? "إيراد" : "Revenu",
    label: entry.title || (ar ? "طلب #" : "Commande #") + entry.order_id,
    category: labels.get(entry.category) ?? entry.category,
    amount: entry.type === "expense" ? -entry.amount : entry.amount,
    entry,
  }));
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

export function downloadCsv(report: FinanceCenterReport, locale: Locale) {
  function escape(value: string) {
    // Prevent spreadsheet applications from evaluating user-entered fields as formulas.
    const safe = /^[\s\uFEFF]*[=+\-@]/u.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const headers = locale === "ar"
    ? ["التاريخ", "النوع", "البيان", "الفئة", "المبلغ (MAD)", "الملاحظات"]
    : ["Date", "Type", "Libellé", "Catégorie", "Montant (MAD)", "Notes"];
  const lines = [headers.map(escape).join(";"), ...journal(report, locale).map((row) => [
    ...[row.date, row.type, row.label, row.category].map(escape),
    row.amount.toFixed(2).replace(".", ","),
    escape(row.entry.notes ?? ""),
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
  onAction: (kind: "edit" | "delete", entry: Transaction) => void;
}) {
  const [page, setPage] = useState(0);
  const rows = journal(report, locale);
  const count = Math.ceil(rows.length / PAGE_SIZE);
  const ar = locale === "ar";
  const labels = ar
    ? ["التاريخ", "النوع", "البيان", "الفئة", "المبلغ", "الإجراءات"]
    : ["Date", "Type", "Libellé", "Catégorie", "Montant", "Actions"];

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
                  <td><span className={row.entry.type === "expense" ? styles.expenseTag : styles.revenueTag}>{row.type}</span></td>
                  <td><bdi>{row.label}</bdi>{row.entry.notes && <p className={styles.subtle} dir="auto">{row.entry.notes}</p>}</td>
                  <td>{row.category}</td>
                  <td><bdi>{formatMoney(row.amount)}</bdi></td>
                  {canEdit && <td>
                    <div className={styles.controls}>
                      <button type="button" className={styles.icon} aria-label={(ar ? "تعديل " : "Modifier ") + row.label}
                        onClick={() => onAction("edit", row.entry)}><Pencil size={16} aria-hidden="true" /></button>
                      {!row.entry.order_id && <button type="button" className={styles.icon} aria-label={(ar ? "حذف " : "Supprimer ") + row.label}
                        onClick={() => onAction("delete", row.entry)}><Trash2 size={16} aria-hidden="true" /></button>}
                    </div>
                  </td>}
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

export function TransactionDialog({ action, ledger, locale, date, onClose, onSaved, onCategoryChanged }: {
  action: TransactionAction;
  ledger: FinanceCenterData;
  locale: Locale;
  date: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onCategoryChanged: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const entry = action.kind === "add" ? null : action.entry;
  const removing = action.kind === "delete";
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const [type, setType] = useState<TransactionType>(entry?.type ?? "expense");
  const [chargeType, setChargeType] = useState<ChargeType>(entry?.charge_type ?? "variable");
  const [categories, setCategories] = useState(ledger.categories);
  const [category, setCategory] = useState(() => {
    if (entry?.title) return entry.category;
    const preferred = entry?.category ?? "ads";
    return ledger.categories.some((item) => item.id === preferred && !item.archived) ? preferred : "uncategorized";
  });
  const [categoryAction, setCategoryAction] = useState<"add" | "edit" | "archive" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const selected = categories.find(({ id }) => id === category);
  const title = removing ? t("Supprimer la transaction", "حذف المعاملة")
    : entry ? t("Modifier la transaction", "تعديل المعاملة") : t("Ajouter une transaction", "إضافة معاملة");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function save(mutation: LedgerMutation, complete: () => void) {
    setPending(true);
    setError("");
    try {
      await mutateLedger({ ...ledger, categories }, mutation);
      complete();
    } catch {
      setError(t("Impossible d’enregistrer la modification. Rechargez les données et réessayez.",
        "تعذر حفظ التعديل. أعد تحميل البيانات وحاول مجددًا."));
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || categoryAction) return;
    if (removing && entry) {
      void save({ action: "delete", id: entry.id, type: entry.type },
        () => onSaved(t("Transaction supprimée.", "تم حذف المعاملة.")));
      return;
    }
    const data = new FormData(event.currentTarget);
    const transaction = parseTransaction({
      id: entry?.title ? entry.id : crypto.randomUUID(), type, charge_type: chargeType,
      title: data.get("title"), amount: Number(data.get("amount")), day: data.get("day"),
      notes: data.get("notes"), category, order_id: entry?.order_id,
      frequency: { value: Number(data.get("frequency_value")), unit: data.get("frequency_unit"), description: data.get("frequency_description") },
    });
    if (!transaction) {
      setError(t("Vérifiez le libellé, le montant, la date et la fréquence.", "تحقق من البيان والمبلغ والتاريخ والتكرار."));
      return;
    }
    void save({ action: "save", entry: transaction, editing: action.kind === "edit" },
      () => onSaved(t("Transaction enregistrée.", "تم حفظ المعاملة.")));
  }

  function submitCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (categoryAction === "archive" && selected) {
      void save({ action: "archive-category", id: selected.id }, () => {
        setCategories((current) => current.map((item) => item.id === selected.id ? { ...item, archived: true } : item));
        setCategory("uncategorized");
        setCategoryAction(null);
        onCategoryChanged();
      });
      return;
    }
    const form = new FormData(event.currentTarget);
    const id = categoryAction === "edit" ? category : crypto.randomUUID();
    const name = String(form.get("name") ?? "").trim();
    const name_ar = String(form.get("name_ar") ?? "").trim() || null;
    if (!name) {
      setError(t("Renseignez le nom de la catégorie.", "أدخل اسم الفئة."));
      return;
    }
    void save({ action: "save-category", id, name, name_ar, editing: categoryAction === "edit" }, () => {
      setCategories((current) => [...current.filter((item) => item.id !== id), { id, name, name_ar, archived: false }]);
      setCategory(id);
      setCategoryAction(null);
      onCategoryChanged();
    });
  }

  function openCategory(next: typeof categoryAction) {
    setError("");
    setCategoryAction(next);
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="finance-transaction-title"
      onCancel={(event) => {
        event.preventDefault();
        if (pending) return;
        if (categoryAction) openCategory(null);
        else onClose();
      }}>
      <h2 id="finance-transaction-title">{title}</h2>
      <form onSubmit={submit}>
        <fieldset disabled={pending || categoryAction !== null} className={styles.fields}>
          {removing ? <p>{t("Confirmer la suppression définitive de cette transaction ?", "هل تؤكد حذف هذه المعاملة نهائيًا؟")} <strong dir="auto">{entry?.title}</strong></p> : (
            <>
              <label>{t("Type de transaction", "نوع المعاملة")}
                <select value={type} disabled={!!entry?.order_id} onChange={(event) => {
                  const next = event.target.value as TransactionType;
                  setType(next);
                  if (!entry && ["ads", "sales", "uncategorized"].includes(category)) {
                    const preferred = next === "revenue" ? "sales" : "ads";
                    setCategory(categories.some((item) => item.id === preferred && !item.archived) ? preferred : "uncategorized");
                  }
                }}>
                  <option value="revenue">{t("Revenu", "إيراد")}</option>
                  <option value="expense">{t("Charge", "مصروف")}</option>
                </select>
              </label>
              {entry?.order_id && <p className={styles.subtle}>{t("Ajustement de la commande livrée", "تعديل إيراد الطلب المسلّم")} <bdi>#{entry.order_id}</bdi></p>}
              <label>{t("Libellé", "البيان")}<input required name="title" dir="auto" maxLength={180}
                defaultValue={entry?.title || (entry?.order_id ? t("Commande #", "طلب #") + entry.order_id : "")} /></label>
              <div className={styles.categoryField}>
                <label>{t("Catégorie", "الفئة")}
                  <select value={category} onChange={(event) => setCategory(event.target.value)}>
                    {categories.filter((item) => !item.archived || item.id === entry?.category || item.id === category).map((item) => (
                      <option key={item.id} value={item.id}>
                        {categoryLabel(item, locale)}{item.archived ? t(" (archivée)", " (مؤرشفة)") : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className={styles.icon} aria-label={t("Ajouter une catégorie", "إضافة فئة")}
                  onClick={() => openCategory("add")}><Plus size={16} aria-hidden="true" /></button>
                <button type="button" className={styles.icon} aria-label={t("Renommer la catégorie", "إعادة تسمية الفئة")}
                  disabled={!selected || selected.archived} onClick={() => openCategory("edit")}><Pencil size={16} aria-hidden="true" /></button>
                <button type="button" className={styles.icon} aria-label={t("Supprimer la catégorie", "حذف الفئة")}
                  disabled={!selected || selected.archived || category === "uncategorized"}
                  onClick={() => openCategory("archive")}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
              {type === "expense" && (
                <label>{t("Type de charge", "نوع المصروف")}
                  <select value={chargeType} onChange={(event) => setChargeType(event.target.value as ChargeType)}>
                    <option value="fixed">{t("Charge fixe", "مصروف ثابت")}</option>
                    <option value="variable">{t("Charge variable", "مصروف متغير")}</option>
                  </select>
                </label>
              )}
              {type === "expense" && chargeType === "fixed" && (
                <fieldset className={styles.frequency}>
                  <legend>{t("Fréquence", "التكرار")}</legend>
                  <div className={styles.formGrid}>
                    <label>{t("Intervalle", "الفاصل")}
                      <input required type="number" name="frequency_value" min="1" max="9999" step="1" defaultValue={entry?.frequency?.value ?? 1} />
                    </label>
                    <label>{t("Unité", "الوحدة")}
                      <select name="frequency_unit" defaultValue={entry?.frequency?.unit ?? "month"}>
                        {FREQUENCY_UNITS.map(([key, fr, ar]) => <option key={key} value={key}>{t(fr, ar)}</option>)}
                      </select>
                    </label>
                  </div>
                  <label>{t("Description de la période couverte", "وصف الفترة المشمولة")}
                    <textarea required name="frequency_description" dir="auto" maxLength={500} rows={2} defaultValue={entry?.frequency?.description} />
                  </label>
                </fieldset>
              )}
              <div className={styles.formGrid}>
                <label>{t("Montant (MAD)", "المبلغ (MAD)")}
                  <input required type="number" min="0" max="99999999.99" step="0.01" name="amount" defaultValue={entry?.amount} />
                </label>
                <label>{t("Date", "التاريخ")}<input required type="date" name="day" defaultValue={entry?.day ?? date} /></label>
              </div>
              <label>{t("Notes", "ملاحظات")}<textarea name="notes" dir="auto" maxLength={2000} rows={3} defaultValue={entry?.notes} /></label>
            </>
          )}
        </fieldset>
        {!categoryAction && error && <p role="alert" className={styles.error}>{error}</p>}
        {!categoryAction && <div className={styles.controls}>
          <button type="button" className={styles.control} disabled={pending} onClick={onClose}>{t("Annuler", "إلغاء")}</button>
          <button type="submit" className={removing ? styles.danger : styles.primary} disabled={pending}>
            {pending ? t("En cours…", "جارٍ التنفيذ…") : removing ? t("Confirmer la suppression", "تأكيد الحذف") : t("Enregistrer", "حفظ")}
          </button>
        </div>}
      </form>
      {categoryAction && <form className={styles.categoryEditor} onSubmit={submitCategory}>
        {categoryAction === "archive" ? (
          <p>{t("Retirer cette catégorie des choix ? Les transactions liées la conserveront dans l’historique.",
            "هل تريد إزالة هذه الفئة من الخيارات؟ ستحتفظ بها المعاملات المرتبطة في السجل.")}</p>
        ) : (
          <>
            <label>{t("Nom de la catégorie", "اسم الفئة")}<input autoFocus required dir="auto" name="name" maxLength={80}
              defaultValue={categoryAction === "edit" ? selected?.name : ""} /></label>
            <label>{t("Nom en arabe (facultatif)", "الاسم بالعربية (اختياري)")}<input dir="rtl" name="name_ar" maxLength={80}
              defaultValue={categoryAction === "edit" ? selected?.name_ar ?? "" : ""} /></label>
          </>
        )}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.controls}>
          <button type="button" className={styles.control} disabled={pending} onClick={() => openCategory(null)}>{t("Annuler", "إلغاء")}</button>
          <button autoFocus={categoryAction === "archive"} type="submit" disabled={pending} className={categoryAction === "archive" ? styles.danger : styles.primary}>
            {categoryAction === "archive" ? t("Confirmer", "تأكيد") : t("Enregistrer la catégorie", "حفظ الفئة")}
          </button>
        </div>
      </form>}
    </dialog>
  );
}
