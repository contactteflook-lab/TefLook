import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { kpiWindows } from "@/lib/analytics-kpi-periods";
import { buildKpiReport, type KpiCatalogProduct, type KpiEvent, type KpiOrder } from "@/lib/analytics-kpi-report";
import { KPI_FILTERS, KPI_GROUPS, KPI_PERIODS, parseKpiFilters, type KpiFilters, type KpiReport } from "@/lib/analytics-kpis";
import { createOrderProjection } from "../../order-projection";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const pageSize = 1000;
type Cursor = { id: string; created_at: string };
type Page<T> = { data: T[] | null; error: { code?: string; message: string } | null };
type Database = ReturnType<typeof createServiceRoleSupabaseClient>;

const eventColumns = [
  "id", "created_at", "session_id", "visitor_id", "event_type", "page_path", "duration_seconds",
  "original_event:metadata->>original_event", "device:metadata->>device", "locale:metadata->>locale",
  "first_visit:metadata->>first_visit", "source:metadata->>traffic_source", "utm_source:metadata->>utm_source",
  "utm_medium:metadata->>utm_medium", "product_id:metadata->>product_id", "product_ids:metadata->product_ids",
  "order_id:metadata->>order_id",
].join(",");

// Use a compound cursor so that equal timestamps and a lower Supabase row limit cannot drop rows.
async function readAll<T>(read: (after?: T) => PromiseLike<Page<T>>) {
  const rows: T[] = [];
  let after: T | undefined;
  for (;;) {
    const { data, error } = await read(after);
    if (error) throw error;
    if (!data?.length) return rows;
    for (const row of data) rows.push(row);
    after = data[data.length - 1];
  }
}

const afterTimestamp = (cursor: Cursor) =>
  `created_at.gt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.gt.${cursor.id})`;

async function readMetaSpend(db: Database, startDay: string, lastDay: string, signal: AbortSignal) {
  try {
    const rows = await readAll<{ id: string; title: string; amount: number }>((after) => {
      const query = db.from("business_expenses").select("id,title,amount")
        .gte("expense_date", startDay).lte("expense_date", lastDay)
        .eq("category", "ads").ilike("title", "Meta Ads%")
        .order("id").limit(pageSize).abortSignal(signal);
      return (after ? query.gt("id", after.id) : query)
        .overrideTypes<{ id: string; title: string; amount: number }[], { merge: false }>();
    });
    const entries = rows.filter(({ title }) => /^Meta Ads(?:\s*[·–—:-]\s*.+)?$/i.test(title.trim()));
    return entries.length
      ? entries.reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 100), 0) / 100
      : null;
  } catch (error) {
    if (["42P01", "PGRST205"].includes((error as { code?: string }).code ?? "")) return null;
    throw error;
  }
}

function reportCsv(report: KpiReport, filters: KpiFilters) {
  const rows: (string | number | null | undefined)[][] = [
    ["KPIs & Vue d’ensemble", KPI_PERIODS.find(([id]) => id === filters.period)?.[1]],
    ["Période (UTC)", report.current.start, report.current.end],
    ["Période précédente (UTC)", report.previous.start, report.previous.end],
    ["Langue", "Appareil", "Source / Canal", "Produit", "Ville"],
    KPI_FILTERS.map((key) => {
      const value = filters[key];
      if (!value) return "Tous";
      if (key === "locale" || key === "device") return value.toUpperCase();
      return report.options[key].find((option) => option.value === value)?.label ?? value;
    }),
  ];
  for (const { title, metrics } of KPI_GROUPS) {
    rows.push([], [title], ["Indicateur", "Valeur", "Unité", "Variation (%)"]);
    const units = { count: "", percent: "%", duration: "s", money: "MAD", ratio: "×" };
    for (const [metric, label, unit] of metrics) rows.push([label, report.metrics[metric], units[unit], report.deltas[metric]]);
  }
  rows.push(
    [], ["Top produits"], ["Produit", "Vues", "Ajouts panier", "Commandes", "Conversion (%)", "CA articles (MAD)"],
    ...report.products.map((row) => [row.label, row.views, row.cartAdds, row.orders, row.conversion, row.gross]),
    [], ["Top sources"], ["Source / Canal", "Sessions", "Commandes", "CA brut (MAD)"],
    ...report.sources.map((row) => [row.label, row.sessions, row.orders, row.gross]),
    [], ["Top villes"], ["Ville", "Commandes", "Confirmation (%)", "CA brut (MAD)"],
    ...report.cities.map((row) => [row.label, row.orders, row.confirmationRate, row.gross]),
    [], ["Évolution"], ["Jour (Maroc)", "Sessions", "Commandes", "CA brut (MAD)"],
    ...report.days.map((row) => [row.date, row.sessions, row.orders, row.gross]),
    [], ["Appareils", "Sessions"], ...report.devices.map((row) => [row.label, row.count]),
    [], ["Langues", "Sessions"], ...report.languages.map((row) => [row.label, row.count]),
  );
  const encode = (cell: (typeof rows)[number][number]) => {
    if (typeof cell === "number") return Number(cell.toFixed(2)).toString().replace(".", ",");
    const value = cell === undefined ? "" : cell ?? "N/A";
    const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return `\uFEFF${rows.map((row) => row.map(encode).join(";")).join("\r\n")}\r\n`;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) {
    auth.response.headers.set("Cache-Control", headers["Cache-Control"]);
    return auth.response;
  }
  if (!auth.isSuperAdmin && !auth.permissions.funnel_analytics.view) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403, headers });
  }

  const params = req.nextUrl.searchParams;
  const filters = parseKpiFilters(params);
  const now = new Date();
  const windows = kpiWindows(filters.period, now);
  const { start } = windows.previous;
  const { end } = windows.current;
  // Checkout tracking can arrive just after the day switches.
  const eventEnd = new Date(Math.min(now.getTime(), Date.parse(end) + 5 * 60_000)).toISOString();
  const signal = req.signal;
  try {
    const db = createServiceRoleSupabaseClient();
    const readOrders = createOrderProjection([
      "id", "created_at", "customer_city", "checkout_locale", "items", "status", "confirmation_status", "total_mad", "total_amount",
    ]);
    const [events, orders, catalog, spend] = await Promise.all([
      readAll<KpiEvent & Cursor>((after) => {
        const query = db.from("analytics_events").select(eventColumns)
          .gte("created_at", start).lt("created_at", eventEnd)
          .order("created_at").order("id").limit(pageSize).abortSignal(signal);
        return (after ? query.or(afterTimestamp(after)) : query)
          .overrideTypes<(KpiEvent & Cursor)[], { merge: false }>();
      }),
      readAll<KpiOrder>((after) => readOrders((columns) => {
        const query = db.from("orders").select(columns)
          .gte("created_at", start).lt("created_at", end)
          .order("created_at").order("id").limit(pageSize).abortSignal(signal);
        return (after ? query.or(afterTimestamp(after)) : query).overrideTypes<KpiOrder[], { merge: false }>();
      })),
      readAll<KpiCatalogProduct>((after) => {
        const query = db.from("products").select("id,handle,title")
          .order("id").limit(pageSize).abortSignal(signal);
        return (after ? query.gt("id", after.id) : query).overrideTypes<KpiCatalogProduct[], { merge: false }>();
      }),
      KPI_FILTERS.some((key) => filters[key]) ? null : readMetaSpend(db, windows.startDay, windows.lastDay, signal),
    ]);
    const report = buildKpiReport(windows, filters, catalog, events, orders, spend);
    if (params.get("format") === "csv") {
      return new NextResponse(reportCsv(report, filters), {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="teflook-kpis-${windows.lastDay}.csv"`,
        },
      });
    }
    return NextResponse.json(report, { headers });
  } catch (error) {
    if (!signal.aborted) console.error("Admin analytics KPIs:", error);
    return NextResponse.json({ error: "Impossible de charger les KPIs." }, { status: 500, headers });
  }
}
