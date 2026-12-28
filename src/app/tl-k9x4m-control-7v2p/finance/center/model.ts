import { ADMIN_FINANCE_PATH } from "@/lib/admin-config";
import { casablancaDay } from "../model";

export const FINANCE_CENTER_PATH = ADMIN_FINANCE_PATH + "/center";
export const CENTER_PERIODS = [
  ["today", "Aujourd’hui", "اليوم"],
  ["7d", "7 j", "٧ أيام"],
  ["30d", "30 j", "٣٠ يومًا"],
  ["month", "Mois en cours", "الشهر الحالي"],
  ["season", "Saison", "الموسم"],
  ["custom", "Personnalisée", "مخصصة"],
] as const;
export type CenterPeriod = (typeof CENTER_PERIODS)[number][0];

export interface DateRange {
  date_from: string;
  date_to: string;
}

export function offsetDay(day: string, days: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().split("T")[0];
}

export function validDay(day: string) {
  return /^[1-9][0-9]{3}-\d{2}-\d{2}$/.test(day)
    && Number.isFinite(Date.parse(day)) && offsetDay(day, 0) === day;
}

export function centerRange(period: Exclude<CenterPeriod, "custom">, day = casablancaDay()): DateRange {
  const year = day.slice(0, 4);
  const month = Number(day.slice(5, 7));
  const seasonMonth = String(1 + 3 * Math.floor((month - 1) / 3)).padStart(2, "0");
  const start = {
    today: day, "7d": offsetDay(day, -6), "30d": offsetDay(day, -29),
    month: day.slice(0, 7) + "-01", season: year + "-" + seasonMonth + "-01",
  };
  return { date_from: start[period], date_to: day };
}

export const CHARGE_TYPES = [
  ["both", "Toutes les charges", "كل المصاريف"],
  ["fixed", "Charges fixes", "مصاريف ثابتة"],
  ["variable", "Charges variables", "مصاريف متغيرة"],
] as const;
export type ChargeFilter = (typeof CHARGE_TYPES)[number][0];
export type TransactionType = "revenue" | "expense";
export type ChargeType = Exclude<ChargeFilter, "both">;

export const FREQUENCY_UNITS = [
  ["day", "Jour(s)", "يوم / أيام"],
  ["week", "Semaine(s)", "أسبوع / أسابيع"],
  ["month", "Mois", "شهر / أشهر"],
  ["year", "An(s)", "سنة / سنوات"],
  ["custom", "Autre période", "فترة أخرى"],
] as const;
export interface Frequency {
  value: number;
  unit: (typeof FREQUENCY_UNITS)[number][0];
  description: string;
}

export interface FinanceCategory {
  id: string;
  name: string;
  name_ar: string | null;
  archived: boolean;
}

export const DEFAULT_CATEGORIES: FinanceCategory[] = [
  ["ads", "Marketing", "التسويق"],
  ["software", "Plateforme / hébergement", "المنصة والاستضافة"],
  ["packaging", "Emballages", "التغليف"],
  ["shipping", "Livraison COD", "التوصيل والدفع عند الاستلام"],
  ["other", "Autres charges", "مصاريف أخرى"],
  ["sales", "Ventes", "المبيعات"],
  ["uncategorized", "Sans catégorie", "دون فئة"],
].map(([id, name, name_ar]) => ({ id, name, name_ar, archived: false }));

export const CHART_METRICS = [
  ["revenue", "Revenus", "الإيرادات", "#2E6F65"],
  ["net", "Bénéfice net", "صافي الربح", "#4C8F8B"],
  ["charges", "Charges", "المصاريف", "#E7B84B"],
] as const;
export type ChartMetric = (typeof CHART_METRICS)[number][0];

export interface Transaction {
  id: string;
  type: TransactionType;
  title: string;
  category: string;
  amount: number;
  day: string;
  notes: string;
  charge_type: ChargeType | null;
  frequency: Frequency | null;
  order_id: string | null;
}

export interface CenterOrderEntry {
  id: string;
  day: string;
  status: "delivered" | "returned";
  amount: number;
  productCost: number;
  missingCosts: boolean;
}

export interface FinanceCenterData {
  orders: CenterOrderEntry[];
  transactions: Transaction[];
  categories: FinanceCategory[];
  localScope: string | null;
}

export interface FinanceCenterReport {
  range: DateRange;
  revenue: number;
  charges: number;
  net: number;
  margin: number | null;
  aov: number | null;
  breakdown: { id: string; name: string; name_ar: string | null; amount: number }[];
  series: { from: string; to: string; revenue: number; charges: number; net: number }[];
  transactions: Transaction[];
  categories: FinanceCategory[];
  missingCosts: number;
  estimatedDelivery: boolean;
}

export function categoryLabel(category: FinanceCategory | undefined, locale: "fr" | "ar") {
  return (locale === "ar" ? category?.name_ar : null) || category?.name || "";
}

export function orderStatus(status: string) {
  return status.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function isDelivered(status: string) {
  return ["delivered", "livree", "livre"].includes(orderStatus(status));
}
