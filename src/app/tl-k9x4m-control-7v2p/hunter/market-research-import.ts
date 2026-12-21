import { z } from "zod";
import { webUrl } from "./market-ad-model";
import {
  activeTrends, keyOf, mergeResearchSection, researchColumns, researchImageUrl, researchMultiValues, researchRowSchemas, researchSectionKeys, unique,
  type Market, type MarketScope, type ResearchDetails, type ResearchField, type ResearchRow, type ResearchSection, type ResearchSectionKey,
} from "./market-model";

export const researchImportKeywords = z.array(z.string().trim().min(1).max(250)).max(100);
const tables = z.object({
  tiktokTopProduct: researchRowSchemas.tiktokTopProduct.max(100),
  tiktokKeyword: researchRowSchemas.tiktokKeyword.max(100),
  winCountriesTracking: researchRowSchemas.winCountriesTracking.max(100),
  competitor: researchRowSchemas.competitor.max(100),
  finaly: researchRowSchemas.finaly.max(100),
  systemFiltering: researchRowSchemas.systemFiltering.max(100),
}).partial().strict();

function validateTables(requireImgBB: boolean) {
  return tables.superRefine((sections, context) => {
    if (!researchSectionKeys.some((key) => sections[key]?.length)) {
      context.addIssue({ code: "custom", message: "Ajoutez au moins une ligne de recherche." });
    }
    for (const section of researchSectionKeys) {
      sections[section]?.forEach((row, index) => {
        if (!rowIdentity(section, row)) {
          context.addIssue({ code: "custom", path: [section, index], message: "Renseignez au moins une cellule." });
        }
        const column = requireImgBB && invalidResearchImage(section, row);
        if (column) {
          context.addIssue({ code: "custom", path: [section, index, column], message: "URL HTTPS ImgBB attendue." });
        }
      });
    }
  });
}

export const researchImportTables = validateTables(true);

function normalizeExtensionRow(section: ResearchSectionKey, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const row = { ...value } as Record<string, unknown>;
  // Capture metadata is supplied by the client. The import assigns its own provenance.
  for (const key of ["id", "source", "sourceUrl", "status"]) delete row[key];
  if (section === "finaly" || section === "systemFiltering") {
    delete row.region;
    delete row.track;
  }
  if (section === "finaly" && Object.hasOwn(row, "productName")) {
    row.notedProduct ??= row.productName;
    delete row.productName;
  }
  for (const [key, { kind, options }] of sectionColumns(section)) {
    const cell = row[key];
    if (typeof cell !== "string") continue;
    if (kind === "multi" && options) {
      const observed = researchMultiValues(cell).map(keyOf);
      row[key] = options.filter((option) => observed.includes(keyOf(option)));
    }
    // A valid external preview is optional in an ImgBB-only column.
    if (kind === "imgbb" && researchImageUrl(cell, false) && !researchImageUrl(cell, true)) delete row[key];
  }
  return row;
}

export const extensionResearchImportTables = z.preprocess((value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const sections = { ...value } as Record<string, unknown>;
  for (const section of researchSectionKeys) {
    const rows = sections[section];
    if (Array.isArray(rows) && rows.length <= 100) {
      sections[section] = rows.map((row) => normalizeExtensionRow(section, row));
    }
  }
  return sections;
}, validateTables(false));

export const researchImportFile = z.object({
  keywords: researchImportKeywords.optional(),
  research_details: researchImportTables,
}).strict();

export function researchContextKeywords(market: Market) {
  return unique([
    ...market.curated.map(({ keyword }) => keyword),
    ...market.semrush.map(({ keyword }) => keyword),
    ...activeTrends(market).map(({ keyword }) => keyword),
  ]).slice(0, 100);
}

function sectionColumns(section: ResearchSectionKey): [string, ResearchField][] {
  return Object.entries(researchColumns[section]);
}

export function invalidResearchImage(section: ResearchSectionKey, row: ResearchRow, previous: ResearchRow[] = []) {
  return sectionColumns(section).find(([key, { kind }]) => {
    if (kind !== "image" && kind !== "imgbb") return false;
    const value = row[key];
    return typeof value === "string" && Boolean(value) && !researchImageUrl(value, true) &&
      !previous.some((old) => old[key] === value);
  })?.[0];
}

function rowIdentity(section: ResearchSectionKey, row: ResearchRow) {
  const cells = sectionColumns(section).flatMap<[string, string | string[]]>(([key, { kind }]) => {
    const value = row[key];
    if (Array.isArray(value)) return value.length ? [[key, unique(value).map(keyOf).sort()]] : [];
    if (!value?.trim()) return [];
    const url = kind === "link" || kind === "image" || kind === "imgbb" ? webUrl(value) : undefined;
    if (!url) return [[key, keyOf(value)]];
    url.hash = "";
    for (const name of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$)/i.test(name)) url.searchParams.delete(name);
    }
    url.searchParams.sort();
    return [[key, url.href]];
  });
  return cells.length ? JSON.stringify(cells) : "";
}

export function appendResearchRows(section: ResearchSectionKey, previous: ResearchRow[], incoming: ResearchRow[]) {
  const seen = new Set(previous.map((row) => rowIdentity(section, row)));
  const added = incoming.filter((row) => {
    const identity = rowIdentity(section, row);
    if (!identity || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
  return added.length ? [...previous, ...added] : previous;
}

export function mapResearchRows(section: ResearchSectionKey, rows: ResearchRow[], scope: MarketScope,
  keywords: string[], source: "extension" | "manual") {
  return rows.map((row): ResearchRow => ({
    ...row,
    ...(section === "tiktokTopProduct" || section === "tiktokKeyword" ? { region: row.region || scope.country } : {}),
    source,
    researchCountry: scope.country,
    researchTrack: scope.track,
    researchKeywords: unique(row.researchKeywords?.length ? row.researchKeywords : keywords),
  }));
}

export function appendResearchImport(previous: ResearchDetails | null | undefined, section: ResearchSectionKey, incoming: ResearchRow[]) {
  const stored = previous?.[section];
  const rows = Array.isArray(stored) ? stored : [];
  const next = appendResearchRows(section, rows, incoming);
  return { added: next.length - rows.length, details: mergeResearchSection(previous, { [section]: next }), rows: next };
}

export function normalizeResearchSection(patch: ResearchSection, previous: ResearchDetails | null | undefined) {
  const section = researchSectionKeys.find((key) => patch[key] !== undefined);
  const rows = section && patch[section];
  if (!section || !Array.isArray(rows)) return patch;
  const stored = previous?.[section];
  const old = Array.isArray(stored) ? stored : [];
  const invalid = rows.map((row) => invalidResearchImage(section, row, old)).find(Boolean);
  if (invalid) throw new Error(`${invalid} : URL HTTPS ImgBB attendue.`);
  return { [section]: appendResearchRows(section, [], rows) };
}
