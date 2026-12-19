const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 200;
const NEXT_PAGE_HEADER = "X-Next-Page";

export const MAX_BULK_ORDER_IDS = 100;

export function listPagination(params: URLSearchParams) {
  const positiveInt = (value: string | null, fallback: number, max: number) =>
    value && /^\d+$/.test(value) ? Math.max(1, Math.min(Number(value), max)) : fallback;
  const page = positiveInt(params.get("page"), 1, 1_000_000);
  const limit = positiveInt(params.get("limit"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const from = (page - 1) * limit;
  return { page, limit, from, to: from + limit };
}

export function listPage<T>(data: T[], page: ReturnType<typeof listPagination>, base: HeadersInit) {
  const headers = new Headers(base);
  if (data.length > page.limit) headers.set(NEXT_PAGE_HEADER, String(page.page + 1));
  return { rows: data.slice(0, page.limit), headers };
}

export class ListRequestError extends Error {
  constructor(readonly status: number, message: string, readonly offline = false) {
    super(message);
  }
}

// Keep existing browser filtering and CSV exports working over all pages.
export async function fetchListPages<T, P = T[]>(
  path: string, rowsFrom: (payload: P) => T[], options?: RequestInit,
) {
  const rows: T[] = [];
  let first: { payload: P } | undefined;
  const [pathname, search] = path.split("?", 2);
  const params = new URLSearchParams(search);
  for (let page = 1; ; page++) {
    if (page > 1) params.set("page", String(page));
    const response = await fetch(page === 1 ? path : `${pathname}?${params}`, options);
    const offline = response.headers.has("X-Teflook-Admin-Offline");
    const payload = await response.json().catch(() => null);
    if (!response.ok || offline || payload === null) {
      throw new ListRequestError(response.status, payload?.error || "Chargement impossible.", offline);
    }
    first ??= { payload };
    for (const row of rowsFrom(payload)) rows.push(row);
    if (response.headers.get(NEXT_PAGE_HEADER) !== String(page + 1)) {
      return { rows, payload: first.payload };
    }
  }
}

export function quotePostgrest(value: string) {
  return '"' + value.replace(/[\\"]/g, "\\$&") + '"';
}
