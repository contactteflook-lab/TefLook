import { ADMIN_FINANCE_PATH } from "@/lib/admin-config";
import { casablancaDay, type Expense } from "../model";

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

export const CHARGE_GROUPS = [
  ["marketing", "Marketing", "التسويق", "#E7B84B"],
  ["platform", "Plateforme / hébergement", "المنصة والاستضافة", "#4C8F8B"],
  ["product", "Produits / COGS", "المنتجات وتكلفتها", "#2E6F65"],
  ["cod", "Livraison COD", "التوصيل والدفع عند الاستلام", "#8C6E58"],
  ["other", "Autres charges", "مصاريف أخرى", "#758581"],
] as const;
export type ChargeGroup = (typeof CHARGE_GROUPS)[number][0];

export const EXPENSE_CATEGORIES = [
  ["ads", "Marketing", "التسويق"],
  ["software", "Plateforme / hébergement", "المنصة والاستضافة"],
  ["packaging", "Emballages", "التغليف"],
  ["shipping", "Livraison COD", "التوصيل والدفع عند الاستلام"],
  ["other", "Autres charges", "مصاريف أخرى"],
] as const satisfies readonly (readonly [Expense["category"], string, string])[];

export interface OrderTransaction {
  id: string;
  day: string;
  status: string;
  amount: number;
}

export interface FinanceCenterReport {
  range: DateRange;
  revenue: number;
  charges: number;
  net: number;
  margin: number | null;
  aov: number | null;
  breakdown: Record<ChargeGroup, number>;
  series: { from: string; to: string; revenue: number; charges: number; net: number }[];
  orders: OrderTransaction[];
  expenses: Expense[];
  missingCosts: number;
  estimatedDelivery: boolean;
}
