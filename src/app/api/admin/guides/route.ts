import type { NextRequest } from "next/server";
import { ADMIN_HUNTER_PATH } from "@/lib/admin-config";
import { canAccessAdminPath } from "@/lib/admin-rbac";
import { GUIDE_ADMIN_COLUMNS, GUIDE_PAGE_SIZE, guidePageNumber } from "@/lib/guides";
import { getGuideCatalog } from "@/lib/guides-server";
import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { keyOf, type Market } from "@/app/tl-k9x4m-control-7v2p/hunter/market-model";
import { guideAccess, guideDbError, json, publicationError, readGuideInput, refreshGuides } from "./access";

async function hunterKeywords() {
  const { data, error } = await getSupabaseResearchClient().from("hunter_market_workspaces")
    .select("curated:market->curated, semrush:market->semrush, monthly:market->monthly, trends:market->trends")
    .eq("country", "MA").eq("topic", "teflook").in("track", ["24h", "7j"]).limit(2);
  if (error) throw error;

  const rows = (data ?? []) as Pick<Market, "curated" | "semrush" | "monthly" | "trends">[];
  const terms = new Map<string, string>();
  for (const source of ["curated", "semrush", "monthly", "trends"] as const) {
    for (const row of rows) {
      for (const entry of row[source] ?? []) {
        const value = entry?.keyword;
        if (typeof value !== "string" || !value.trim() || value.length > 250) continue;
        const key = keyOf(value);
        if (!terms.has(key)) terms.set(key, value.trim());
        if (terms.size === 250) return [...terms.values()];
      }
    }
  }
  return [...terms.values()];
}

export async function GET(request: NextRequest) {
  const auth = await guideAccess(request, "view");
  if (!auth.authorized) return auth.response;

  const params = request.nextUrl.searchParams;
  if (params.get("options") === "1") {
    const canReadHunter = canAccessAdminPath(ADMIN_HUNTER_PATH, auth.permissions, auth.isSuperAdmin);
    const [catalog, keywords] = await Promise.allSettled([
      getGuideCatalog(),
      canReadHunter ? hunterKeywords() : Promise.resolve([]),
    ]);
    return json({
      products: catalog.status === "fulfilled" ? catalog.value.map(({ handle, title }) => ({ handle, title })) : [],
      keywords: keywords.status === "fulfilled" ? keywords.value : [],
      hunterUnavailable: keywords.status === "rejected",
      catalogUnavailable: catalog.status === "rejected",
    });
  }

  const page = guidePageNumber(params.get("page"));
  const offset = (page - 1) * GUIDE_PAGE_SIZE;
  const { data, error } = await auth.db.from("seo_guides").select(GUIDE_ADMIN_COLUMNS)
    .order("updated_at", { ascending: false }).order("id").range(offset, offset + GUIDE_PAGE_SIZE);
  if (error) return guideDbError(error);
  return json({
    guides: data.slice(0, GUIDE_PAGE_SIZE),
    hasNext: data.length > GUIDE_PAGE_SIZE,
    canEdit: auth.canEdit,
    canDelete: auth.canDelete,
  });
}

export async function POST(request: NextRequest) {
  const auth = await guideAccess(request, "edit");
  if (!auth.authorized) return auth.response;

  const input = await readGuideInput(request, "create");
  if (input.response) return input.response;
  const invalid = publicationError(input.changes);
  if (invalid) return invalid;

  const { data, error } = await auth.db.from("seo_guides").insert(input.changes).select().single();
  if (error) return guideDbError(error);
  refreshGuides(data.slug);
  return json({ guide: data }, 201);
}
