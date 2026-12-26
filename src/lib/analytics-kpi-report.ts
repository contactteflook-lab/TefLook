import { isDeliveredPaidOrder } from "@/lib/cod-service";
import { moroccoDay, shiftDay, type kpiWindows } from "@/lib/analytics-kpi-periods";
import {
  KPI_GROUPS,
  type KpiCity, type KpiDay, type KpiFilters, type KpiOption, type KpiProduct,
  type KpiReport, type KpiSource, type KpiValues, type KpiWindow,
} from "@/lib/analytics-kpis";

export interface KpiEvent {
  created_at: string;
  session_id: string;
  visitor_id: string;
  event_type: string;
  page_path: string;
  duration_seconds: number | null;
  original_event: string | null;
  device: string | null;
  locale: string | null;
  first_visit: string | null;
  source: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  product_id: string | null;
  product_ids: unknown;
  order_id: string | null;
}

export interface KpiCatalogProduct { id: string; handle: string | null; title: string | null }
export type KpiOrder = Record<string, unknown> & { id: string; created_at: string };

interface SessionEvent {
  date: number;
  type: string;
  locale: string;
  device: string;
  visitor: string;
  duration: number | null;
  products: KpiOption[];
}

const unknownLabel = "Non renseigné";
const unknownOption = { label: unknownLabel, value: "" };
const confirmedStatuses = new Set(["confirmed", "preparing", "shipped", "returned", "retournee"]);
const rejectedStatuses = new Set(["returned", "cancelled", "retournee", "annulee"]);
const paidMedia = new Set(["cpc", "ppc", "paid", "paid_social", "paid-social", "ads", "meta", "cpm"]);
const metaSources = new Set(["facebook", "fb", "instagram", "ig", "meta", "meta ads", "facebook ads", "instagram ads"]);
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const key = (value: unknown) => text(value).slice(0, 250).toLocaleLowerCase("fr")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const matches = (filter: string, value: string) => !filter || filter === value;
const percent = (count: number, total: number) => total ? count * 100 / total : null;
const money = (value: unknown) => Math.round((Number(value) || 0) * 100);
const mean = (sum: number, count: number) => count ? sum / count : null;
const inWindow = (date: number, start: number, end: number) => date >= start && date < end;

const languages = { fr: "FR", ar: "AR", "": unknownLabel };
const devices = { mobile: "Mobile", desktop: "Desktop", "": unknownLabel };

function sourceOf(event: KpiEvent) {
  const utm = text(event.utm_source).slice(0, 100);
  const medium = text(event.utm_medium).slice(0, 100);
  const channel = text(event.source).slice(0, 100);
  const name = utm || channel;
  return {
    label: name ? [name, medium].filter(Boolean).join(" / ") : unknownLabel,
    value: name ? key([name, medium].filter(Boolean).join(" / ")) : "",
    explicit: Boolean(utm || medium || (channel && key(channel) !== "direct")),
    meta: key(channel) === "meta ads" || (metaSources.has(key(utm || channel)) && paidMedia.has(key(medium))),
  };
}

const unknownSource = { ...unknownOption, explicit: false, meta: false };

function productRoute(path: string) {
  const match = /^\/product\/([^/]+)(?:\/(ar))?\/?$/.exec(path);
  if (!match) return null;
  let handle = match[1];
  try { handle = decodeURIComponent(handle); } catch {}
  return { handle: key(handle), locale: match[2] || "" };
}

function eventType(event: KpiEvent) {
  if (event.event_type === "checkout_open" && event.original_event === "cart_add") return "cart_add";
  if (event.event_type === "page_exit" && event.original_event === "whatsapp_click") return "whatsapp_click";
  return event.event_type;
}

function optionsOf(rows: Iterable<KpiOption>) {
  return Array.from(new Map(Array.from(rows, ({ value, label }) => [value, { value, label }])).values())
    .filter(({ value }) => value)
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
}

function rank<T extends KpiOption>(rows: Iterable<T>, score: (a: T, b: T) => number) {
  return Array.from(rows).sort((a, b) => score(a, b) || a.label.localeCompare(b.label, "fr")).slice(0, 10);
}

function getRow<T>(rows: Map<string, T>, id: string, create: () => T) {
  const existing = rows.get(id);
  if (existing) return existing;
  const row = create();
  rows.set(id, row);
  return row;
}

function productIndex(catalog: KpiCatalogProduct[]) {
  const index = new Map<string, KpiOption>();
  for (const product of catalog) {
    const option = { value: key(product.id), label: product.title || product.handle || product.id };
    index.set(key(product.id), option);
    if (product.handle) index.set(key(product.handle), option);
    if (product.title) index.set(key(product.title), option);
  }
  return index;
}

function prepareEvents(events: KpiEvent[], catalog: ReturnType<typeof productIndex>) {
  const sessions = new Map<string, {
    events: SessionEvent[];
    source: ReturnType<typeof sourceOf>;
    device: string;
  }>();
  const firstVisit = new Map<string, number>();
  const orderSessions = new Map<string, { id: string; device: string; locale: string }>();
  const productOptions = new Map<string, KpiOption>();
  // The data reader returns rows in timestamp order, with id as the tiebreaker.
  for (const event of events) {
    if (!event.session_id || !event.visitor_id) continue;
    const type = eventType(event);
    const route = productRoute(event.page_path);
    const locale = key(event.locale) || route?.locale || "";
    const device = key(event.device);
    const date = Date.parse(event.created_at);
    const ids = type === "checkout_open" && Array.isArray(event.product_ids)
      ? event.product_ids
      : [type === "cart_add" ? event.product_id || route?.handle : route?.handle];
    const products: KpiOption[] = [];
    for (const id of ids) {
      const value = key(id);
      if (value) {
        const product = catalog.get(value) ?? { value, label: text(id).slice(0, 250) };
        products.push(product);
        productOptions.set(product.value, product);
      }
    }
    const session = getRow(sessions, event.session_id, () => ({
      events: [], source: unknownSource, device: "",
    }));
    const source = sourceOf(event);
    if (!session.source.explicit && source.value) session.source = source;
    if (!session.device && devices[device as keyof typeof devices]) session.device = device;
    session.events.push({ date, type, locale, device, products, visitor: event.visitor_id, duration: event.duration_seconds });
    const recorded = event.first_visit ? Date.parse(event.first_visit) : NaN;
    firstVisit.set(event.visitor_id, Math.min(firstVisit.get(event.visitor_id) ?? date,
      date, Number.isFinite(recorded) ? recorded : date));
    if (type === "order_completed" && event.order_id && !orderSessions.has(event.order_id)) {
      orderSessions.set(event.order_id, { id: event.session_id, device, locale });
    }
  }
  return { sessions, firstVisit, orderSessions, productOptions };
}

function prepareOrders(
  orders: KpiOrder[],
  events: ReturnType<typeof prepareEvents>,
  catalog: ReturnType<typeof productIndex>,
) {
  return orders.map((order) => {
    const link = events.orderSessions.get(order.id);
    const session = link ? events.sessions.get(link.id) : undefined;
    const status = key(order.status);
    const delivered = isDeliveredPaidOrder(order.status);
    const rejected = rejectedStatuses.has(status);
    const confirmed = delivered || confirmedStatuses.has(status) || key(order.confirmation_status) === "confirmed";
    const city = { value: key(order.customer_city), label: text(order.customer_city).slice(0, 250) || unknownLabel };
    const products = new Map<string, KpiOption & { cents: number }>();
    if (Array.isArray(order.items)) {
      for (const item of order.items as (Record<string, unknown> | null)[]) {
        if (!item) continue;
        const id = key(item.productId || item.product_id || item.id);
        const label = text(item.title || item.name).slice(0, 250);
        const product = catalog.get(id) ?? catalog.get(key(label)) ?? { value: id || key(label), label: label || id };
        if (!product.value) continue;
        const row = getRow(products, product.value, () => ({ ...product, cents: 0 }));
        row.cents += money(item.price ?? item.price_mad) * (Number(item.quantity) || 1);
      }
    }
    return {
      day: order.created_at,
      date: Date.parse(order.created_at),
      city,
      sessionId: link?.id ?? "",
      source: session?.source ?? unknownSource,
      device: link?.device || session?.device || "",
      locale: key(order.checkout_locale) || link?.locale || "",
      total: money(order.total_mad ?? order.total_amount ?? order.total_price),
      confirmed,
      rejected,
      delivered,
      products,
    };
  });
}

function aggregate(
  window: KpiWindow,
  filters: KpiFilters,
  prepared: ReturnType<typeof prepareEvents>,
  orders: ReturnType<typeof prepareOrders>,
  adSpend: number | null,
  days?: Map<string, KpiDay>,
) {
  const start = Date.parse(window.start);
  const end = Date.parse(window.end);
  const windowOrders = orders.filter((order) => inWindow(order.date, start, end));
  const citySessions = new Set(windowOrders.filter((order) => order.city.value === filters.city).map((order) => order.sessionId));
  const matchingOrders = windowOrders.filter((order) =>
    matches(filters.city, order.city.value) && matches(filters.source, order.source.value) &&
    matches(filters.locale, order.locale) && matches(filters.device, order.device) &&
    (!filters.product || order.products.has(filters.product)));
  const buyers = new Set(matchingOrders.map((order) => order.sessionId));
  const visitors = new Set<string>();
  const newVisitors = new Set<string>();
  const converted = new Set<string>();
  const languageCounts = new Map<string, number>();
  const deviceCounts = new Map<string, number>();
  const sources = new Map<string, KpiSource>();
  const cities = new Map<string, KpiCity & { confirmedCount: number }>();
  const products = new Map<string, KpiProduct & { viewed: Set<string>; converted: Set<string> }>();
  const productRow = (product: KpiOption) => getRow(products, product.value, () => ({
    ...product, views: 0, cartAdds: 0, orders: 0, conversion: null, gross: 0,
    viewed: new Set<string>(), converted: new Set<string>(),
  }));
  const sourceRow = ({ value, label }: KpiOption) => getRow(sources, value, () => ({
    value, label, sessions: 0, orders: 0, gross: 0,
  }));
  let sessions = 0;
  let productViews = 0;
  let cartAdds = 0;
  let checkouts = 0;
  let whatsappClicks = 0;
  let engaged = 0;
  let duration = 0;
  let timedSessions = 0;

  for (const [id, session] of prepared.sessions) {
    if (!matches(filters.source, session.source.value) || (filters.city && !citySessions.has(id))) continue;
    const events = session.events.filter((entry) => inWindow(entry.date, start, end) &&
      matches(filters.locale, entry.locale) && matches(filters.device, entry.device || session.device));
    const touchesProduct = (entry: SessionEvent) => entry.products.some((product) => product.value === filters.product);
    if (!events.length || (filters.product && !buyers.has(id) && !events.some(touchesProduct))) continue;
    const first = events[0];
    const visitor = first.visitor;
    visitors.add(visitor);
    if ((prepared.firstVisit.get(visitor) ?? 0) >= start) newVisitors.add(visitor);
    if (buyers.has(id)) converted.add(id);
    sessions++;
    sourceRow(session.source).sessions++;
    const device = first.device || session.device;
    const language = first.locale;
    deviceCounts.set(device, (deviceCounts.get(device) ?? 0) + 1);
    languageCounts.set(language, (languageCounts.get(language) ?? 0) + 1);
    const day = days?.get(moroccoDay(new Date(first.date)));
    if (day) day.sessions++;

    let pageViews = 0;
    let sessionDuration = 0;
    let hasDuration = false;
    for (const entry of events) {
      if (entry.type === "page_view") pageViews++;
      if (entry.type === "page_exit" && entry.duration !== null) {
        hasDuration = true;
        sessionDuration += entry.duration;
      }
      if (filters.product && !touchesProduct(entry)) continue;
      if (entry.type === "checkout_open") checkouts++;
      if (entry.type === "whatsapp_click") whatsappClicks++;
      if (entry.type === "page_view" && entry.products.length) productViews++;
      if (entry.type === "cart_add") cartAdds++;
      if (entry.type !== "page_view" && entry.type !== "cart_add") continue;
      for (const product of entry.products) {
        if (!matches(filters.product, product.value)) continue;
        const row = productRow(product);
        if (entry.type === "cart_add") row.cartAdds++;
        if (entry.type === "page_view") {
          row.views++;
          row.viewed.add(id);
        }
      }
    }
    const isEngaged = sessionDuration >= 10 || pageViews >= 2 || buyers.has(id);
    if (isEngaged) engaged++;
    if (hasDuration) {
      timedSessions++;
      duration += sessionDuration;
    }
  }

  let gross = 0;
  let confirmedRevenue = 0;
  let deliveredRevenue = 0;
  let confirmations = 0;
  let rejections = 0;
  let metaGross = 0;
  let metaConfirmed = 0;
  let metaDelivered = 0;
  let metaOrders = 0;
  for (const order of matchingOrders) {
    const confirmedNet = order.confirmed && !order.rejected;
    const day = days?.get(moroccoDay(order.day));
    if (day) {
      day.orders++;
      day.gross += order.total;
    }
    gross += order.total;
    if (order.confirmed) confirmations++;
    if (order.rejected) rejections++;
    if (confirmedNet) confirmedRevenue += order.total;
    if (order.delivered) deliveredRevenue += order.total;
    if (order.source.meta) {
      metaOrders++;
      metaGross += order.total;
      if (confirmedNet) metaConfirmed += order.total;
      if (order.delivered) metaDelivered += order.total;
    }
    const source = sourceRow(order.source);
    source.orders++;
    source.gross += order.total;
    const city = getRow(cities, order.city.value, () => ({
      ...order.city, orders: 0, gross: 0, confirmationRate: null, confirmedCount: 0,
    }));
    city.orders++;
    city.gross += order.total;
    if (order.confirmed) city.confirmedCount++;
    for (const product of order.products.values()) {
      if (!matches(filters.product, product.value)) continue;
      const row = productRow(product);
      row.orders++;
      row.gross += product.cents;
      if (order.sessionId) row.converted.add(order.sessionId);
    }
  }

  const count = matchingOrders.length;
  const roas = (cents: number) => adSpend && metaOrders ? cents / adSpend : null;
  const metrics: KpiValues = {
    visitors: visitors.size, newVisitors: newVisitors.size, returningVisitors: visitors.size - newVisitors.size,
    sessions, engagement: percent(engaged, sessions), averageTime: mean(duration, timedSessions),
    productViews, cartAdds, checkouts, orders: count, conversion: percent(converted.size, sessions), whatsappClicks,
    gross: gross / 100, confirmed: confirmedRevenue / 100, delivered: deliveredRevenue / 100,
    aov: mean(gross / 100, count), confirmationRate: percent(confirmations, count), returnRate: percent(rejections, count),
    adSpend: adSpend === null ? null : adSpend / 100,
    cpa: adSpend === null ? null : mean(adSpend / 100, metaOrders),
    grossRoas: roas(metaGross), confirmedRoas: roas(metaConfirmed), deliveredRoas: roas(metaDelivered),
  };
  const breakdown = (labels: Record<string, string>, counts: Map<string, number>) =>
    Object.entries(labels).map(([value, label]) => ({
      label, count: value ? (counts.get(value) ?? 0) : sessions - Object.keys(labels)
        .filter(Boolean).reduce((sum, id) => sum + (counts.get(id) ?? 0), 0),
    }));

  return {
    metrics,
    devices: breakdown(devices, deviceCounts),
    languages: breakdown(languages, languageCounts),
    products: rank(products.values(), (a, b) => b.orders - a.orders || b.views - a.views)
      .map(({ viewed, converted, ...row }) => ({
        ...row, gross: row.gross / 100,
        conversion: percent(Array.from(converted).filter((id) => viewed.has(id)).length, viewed.size),
      })),
    sources: rank(sources.values(), (a, b) => b.sessions - a.sessions || b.orders - a.orders)
      .map((row) => ({ ...row, gross: row.gross / 100 })),
    cities: rank(cities.values(), (a, b) => b.orders - a.orders || b.gross - a.gross)
      .map(({ confirmedCount, ...row }) => ({ ...row, gross: row.gross / 100, confirmationRate: percent(confirmedCount, row.orders) })),
  };
}

export function buildKpiReport(
  windows: ReturnType<typeof kpiWindows>,
  filters: KpiFilters,
  catalog: KpiCatalogProduct[],
  eventRows: KpiEvent[],
  orderRows: KpiOrder[],
  adSpendMad: number | null,
): KpiReport {
  const index = productIndex(catalog);
  const events = prepareEvents(eventRows, index);
  const orders = prepareOrders(orderRows, events, index);
  const days = new Map<string, KpiDay>();
  for (let day = windows.startDay; day <= windows.lastDay; day = shiftDay(day, 1)) {
    days.set(day, { date: day, sessions: 0, orders: 0, gross: 0 });
  }
  const current = aggregate(windows.current, filters, events, orders, adSpendMad === null ? null : money(adSpendMad), days);
  const previous = aggregate(windows.previous, filters, events, orders, null);
  const deltas: KpiReport["deltas"] = {};
  for (const [metric] of KPI_GROUPS[0].metrics) {
    const value = current.metrics[metric];
    const baseline = previous.metrics[metric];
    deltas[metric] = value !== null && baseline !== null && baseline !== 0 ? (value / baseline - 1) * 100 : null;
  }

  return {
    ...current,
    current: windows.current,
    previous: windows.previous,
    deltas,
    days: Array.from(days.values(), (day) => ({ ...day, gross: day.gross / 100 })),
    options: {
      product: optionsOf([...index.values(), ...events.productOptions.values(), ...orders.flatMap((order) => Array.from(order.products.values()))]),
      source: optionsOf([...Array.from(events.sessions.values(), (session) => session.source), ...orders.map((order) => order.source)]),
      city: optionsOf(orders.map((order) => order.city)),
    },
  };
}
