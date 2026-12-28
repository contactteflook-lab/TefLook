import { FINANCE_DATA_PATH } from "../model";
import { FINANCE_CENTER_PATH, type DateRange, type FinanceCategory, type FinanceCenterData, type Transaction } from "./model";

export type LedgerMutation =
  | { action: "save"; entry: Transaction; editing: boolean }
  | { action: "delete"; id: string; type: Transaction["type"] }
  | { action: "save-category"; id: string; name: string; name_ar: string | null; editing: boolean }
  | { action: "archive-category"; id: string };

type LocalLedger = {
  entries: Transaction[];
  deleted: string[];
  categories: FinanceCategory[];
  orderDays: Record<string, string>;
};

const storageKey = (scope: string) => "teflook.finance-center.v1." + scope;
function readLocal(scope: string): LocalLedger {
  const raw = localStorage.getItem(storageKey(scope));
  return raw ? JSON.parse(raw) as LocalLedger : { entries: [], deleted: [], categories: [], orderDays: {} };
}

async function fetchData(range: DateRange, signal: AbortSignal): Promise<FinanceCenterData> {
  const query = new URLSearchParams({ view: "center", ...range });
  const response = await fetch(FINANCE_DATA_PATH + "?" + query, { signal, cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export async function loadLedger(range: DateRange, signal: AbortSignal) {
  const data = await fetchData(range, signal);
  if (!data.localScope) return data;
  const local = readLocal(data.localScope);
  const expanded = { ...range };
  for (const entry of local.entries) {
    if (!entry.order_id || entry.day < range.date_from || entry.day > range.date_to) continue;
    const original = local.orderDays[entry.id];
    if (!original) continue;
    if (original < expanded.date_from) expanded.date_from = original;
    if (original > expanded.date_to) expanded.date_to = original;
  }
  const base = expanded.date_from !== range.date_from || expanded.date_to !== range.date_to
    ? await fetchData(expanded, signal) : data;
  if (base.localScope !== data.localScope) return base;
  const entries = new Map(base.transactions.map((entry) => [entry.id, entry]));
  for (const id of local.deleted) entries.delete(id);
  for (const entry of local.entries) entries.set(entry.id, entry);
  const categories = new Map(base.categories.map((category) => [category.id, category]));
  for (const category of local.categories) categories.set(category.id, category);
  return { ...base, transactions: [...entries.values()], categories: [...categories.values()] };
}

export async function mutateLedger(data: FinanceCenterData, mutation: LedgerMutation) {
  if (!data.localScope) {
    const response = await fetch(FINANCE_CENTER_PATH + "/ledger", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mutation),
    });
    if (!response.ok) throw new Error((await response.json()).error);
    return;
  }

  const scope = data.localScope;
  const saveLocal = () => {
    const local = readLocal(scope);
    if (mutation.action === "save") {
      const { entry } = mutation;
      local.entries = local.entries.filter((saved) => saved.id !== entry.id && !(entry.order_id && saved.order_id === entry.order_id));
      local.entries.push(entry);
      local.deleted = local.deleted.filter((id) => id !== entry.id);
      const orderDay = data.orders.find((order) => order.id === entry.order_id)?.day;
      if (orderDay) local.orderDays[entry.id] = orderDay;
    } else if (mutation.action === "delete") {
      local.entries = local.entries.filter((entry) => entry.id !== mutation.id);
      if (!local.deleted.includes(mutation.id)) local.deleted.push(mutation.id);
    } else {
      const existing = local.categories.find(({ id }) => id === mutation.id)
        ?? data.categories.find(({ id }) => id === mutation.id);
      if (mutation.action === "archive-category" && !existing) throw new Error("category_not_found");
      const category = mutation.action === "save-category"
        ? { id: mutation.id, name: mutation.name, name_ar: mutation.name_ar, archived: false }
        : { ...existing!, archived: true };
      local.categories = local.categories.filter(({ id }) => id !== mutation.id);
      local.categories.push(category);
    }
    localStorage.setItem(storageKey(scope), JSON.stringify(local));
  };
  if (navigator.locks) await navigator.locks.request(storageKey(scope), saveLocal);
  else saveLocal();
}
