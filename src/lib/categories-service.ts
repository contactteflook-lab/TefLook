import { DEFAULT_PILLAR_CATEGORIES, type AdminCategory } from "@/lib/cod-service";
import { resolveChildStoreCategory, type ChildStoreCategory } from "@/lib/teflook-categories";

export const CATEGORIES_STORAGE_KEY = "teflook_admin_categories_v2";

export const CATEGORY_COVER_URL_ERROR = "Saisissez une URL HTTPS valide vers une image au format autre que SVG.";

export function parseCategoryCoverUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!/^https:\/\/[^/\\?#]/i.test(trimmed) || /[\s\\\x00-\x1f\x7f]/.test(trimmed)) return null;

  try {
    const url = new URL(trimmed);
    const path = decodeURIComponent(url.pathname);
    const query = decodeURIComponent(url.search);
    if (url.protocol !== "https:" || url.username || url.password ||
        /\.svgz?(?:$|[^\w.-])/i.test(path) ||
        /(?:\.svgz?(?:$|[^\w.-])|image\/svg\+xml|[?&][^=&#]+=svgz?(?:[&#]|$))/i.test(query)) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function defaultMetaForCategory(row: Record<string, unknown>): AdminCategory | undefined {
  const key = resolveChildStoreCategory(
    String(row.pillar_key || row.pillarKey || row.slug || row.name || "")
  );
  if (!key) return undefined;
  return DEFAULT_PILLAR_CATEGORIES.find(
    (d) => resolveChildStoreCategory(d.pillarKey || d.slug) === key
  );
}

export function mapDbRowToAdminCategory(
  row: Record<string, unknown>,
  computedCounts?: Map<string, number>
): AdminCategory {
  const fallback = defaultMetaForCategory(row);
  const id = String(row.id || fallback?.id || `cat-${Date.now()}`);
  const slug = String(row.slug || fallback?.slug || id);
  const pillarKey =
    (row.pillar_key as string | undefined) ||
    (row.pillarKey as string | undefined) ||
    resolveChildStoreCategory(slug) ||
    fallback?.pillarKey;

  const resolvedPillar = resolveChildStoreCategory(pillarKey || slug);
  const liveCount =
    (resolvedPillar && computedCounts?.get(resolvedPillar)) ??
    computedCounts?.get(slug) ??
    undefined;

  return {
    id,
    pillarKey: pillarKey || undefined,
    slug,
    name: String(row.name || fallback?.name || "Catégorie TefLook"),
    nameAr:
      typeof row.name_ar === "string" && row.name_ar.trim()
        ? row.name_ar
        : typeof row.nameAr === "string" && row.nameAr.trim()
        ? row.nameAr
        : fallback?.nameAr,
    description:
      typeof row.description === "string"
        ? row.description
        : fallback?.description || "",
    descriptionAr:
      typeof row.description_ar === "string"
        ? row.description_ar
        : typeof row.descriptionAr === "string" ? row.descriptionAr : undefined,
    iconName:
      typeof row.icon_name === "string" && row.icon_name.trim()
        ? row.icon_name
        : typeof row.iconName === "string" && row.iconName.trim()
        ? row.iconName
        : fallback?.iconName || "Target",
    iconUrl:
      typeof row.icon_url === "string"
        ? row.icon_url
        : typeof row.iconUrl === "string"
        ? row.iconUrl
        : fallback?.iconUrl || "",
    badgeColor:
      typeof row.badge_color === "string" && row.badge_color.trim()
        ? row.badge_color
        : typeof row.badgeColor === "string" && row.badgeColor.trim()
        ? row.badgeColor
        : fallback?.badgeColor || "#4B9393",
    imageUrl:
      typeof row.image_url === "string"
        ? row.image_url.trim()
        : typeof row.imageUrl === "string"
        ? row.imageUrl.trim()
        : "",
    itemCount:
      liveCount !== undefined
        ? liveCount
        : typeof row.item_count === "number"
        ? row.item_count
        : typeof row.itemCount === "number"
        ? row.itemCount
        : fallback?.itemCount || 0,
    sortOrder:
      typeof row.sort_order === "number"
        ? row.sort_order
        : typeof row.sortOrder === "number"
        ? row.sortOrder
        : fallback?.sortOrder || 99,
    isActive: (row.is_active ?? row.isActive) !== false,
  };
}

/**
 * Fetches dynamic categories from `/api/categories` (client-side) with localStorage sync
 * and safe fallback to the 6 official default pillars.
 */
export async function fetchStorefrontCategories(
  options?: { fresh?: boolean }
): Promise<AdminCategory[]> {
  if (typeof window === "undefined") {
    return DEFAULT_PILLAR_CATEGORIES;
  }
  try {
    const url = options?.fresh ? "/api/categories?fresh=true" : "/api/categories";
    const res = await fetch(url, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        if (!options?.fresh) {
          try {
            localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(data));
          } catch {}
        }
        return data;
      }
    }
  } catch {
    // fallback below
  }

  try {
    const cached = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) {
        return parsed.filter((category: AdminCategory) => category.isActive !== false);
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_PILLAR_CATEGORIES;
}

export function findCategoryBySlugOrKey(
  categories: AdminCategory[],
  slugOrKey: string
): AdminCategory | undefined {
  const normalized = normalizeSlug(slugOrKey);
  const direct = categories.find(
    (c) =>
      normalizeSlug(c.slug) === normalized ||
      normalizeSlug(c.pillarKey || "") === normalized
  );
  if (direct) return direct;

  const resolved: ChildStoreCategory | null = resolveChildStoreCategory(slugOrKey);
  if (!resolved) return undefined;
  return categories.find(
    (c) => resolveChildStoreCategory(c.pillarKey || c.slug || c.name) === resolved
  );
}
