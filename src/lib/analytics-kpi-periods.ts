import { getOverviewRange } from "@/lib/admin-overview";
import type { KpiPeriod } from "@/lib/analytics-kpis";

const dayFormat = new Intl.DateTimeFormat("fr-CA", {
  timeZone: "Africa/Casablanca",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function moroccoDay(date: Date | string) {
  const parts = dayFormat.formatToParts(new Date(date));
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function shiftDay(day: string, offset: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function midnight(day: string) {
  return getOverviewRange("today", new Date(`${day}T12:00:00Z`)).start;
}

export function kpiWindows(period: KpiPeriod, now = new Date()) {
  const today = moroccoDay(now);
  const days = period === "30d" ? 30 : period === "7d" ? 7 : 1;
  const elapsed = now.getTime() - Date.parse(midnight(today));
  const partialEnd = (day: string) => new Date(Math.min(
    Date.parse(midnight(day)) + elapsed,
    Date.parse(midnight(shiftDay(day, 1))),
  )).toISOString();
  let startDay = shiftDay(today, 1 - days);
  let previousStartDay = shiftDay(startDay, -days);
  const lastPreviousDay = shiftDay(today, -days);
  let end = now.toISOString();
  let previousEnd = partialEnd(lastPreviousDay);
  let lastDay = today;

  if (period === "yesterday") {
    startDay = lastDay = shiftDay(today, -1);
    previousStartDay = shiftDay(today, -2);
    end = midnight(today);
    previousEnd = midnight(startDay);
  }
  if (period === "month") {
    startDay = `${today.slice(0, 7)}-01`;
    const lastOfPreviousMonth = shiftDay(startDay, -1);
    previousStartDay = `${lastOfPreviousMonth.slice(0, 7)}-01`;
    const dayOfMonth = today.slice(-2);
    previousEnd = dayOfMonth > lastOfPreviousMonth.slice(-2)
      ? midnight(startDay)
      : partialEnd(`${lastOfPreviousMonth.slice(0, 7)}-${dayOfMonth}`);
  }

  return {
    startDay,
    lastDay,
    current: { start: midnight(startDay), end },
    previous: { start: midnight(previousStartDay), end: previousEnd },
  };
}
