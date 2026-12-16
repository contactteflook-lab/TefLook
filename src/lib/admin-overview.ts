import type { CODOrder } from "@/lib/cod-service";

export const OVERVIEW_PERIODS = [
  { id: "today", label: "Aujourd'hui" },
  { id: "week", label: "Cette semaine" },
  { id: "month", label: "Ce mois" },
  { id: "year", label: "Cette année" },
] as const;

export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number]["id"];
export const DEFAULT_OVERVIEW_PERIOD: OverviewPeriod = "month";

export interface AdminOverview {
  netProfit: number | null;
  missingProductCosts: boolean;
  collectedRevenue: number;
  orderCount: number;
  pendingCount: number;
  confirmationRate: number;
  deliveryRate: number;
  averageOrderValue: number;
  visits: number | null;
  activeProducts: number;
  recentOrders: CODOrder[];
}

const moroccoClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Casablanca",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZoneName: "longOffset",
});

export function getOverviewRange(period: OverviewPeriod, now = new Date()) {
  const parts = moroccoClock.formatToParts(now);
  const year = Number(parts.find(({ type }) => type === "year")?.value);
  const month = Number(parts.find(({ type }) => type === "month")?.value) - 1;
  const day = Number(parts.find(({ type }) => type === "day")?.value);
  const today = new Date(Date.UTC(year, month, day));
  const start = new Date(today);

  if (period === "week") start.setUTCDate(day - (today.getUTCDay() + 6) % 7);
  if (period === "month") start.setUTCDate(1);
  if (period === "year") start.setUTCMonth(0, 1);

  // Casablanca's clock changes occur after midnight. Read the offset at the
  // start date so Ramadan changes do not shift longer periods by an hour.
  const startDay = start.toISOString().slice(0, 10);
  const offset = moroccoClock.formatToParts(start).find(({ type }) => type === "timeZoneName")?.value;
  return {
    startDay,
    today: today.toISOString().slice(0, 10),
    start: new Date(`${startDay}T00:00:00${offset?.slice(3) || "Z"}`).toISOString(),
    end: now.toISOString(),
  };
}
