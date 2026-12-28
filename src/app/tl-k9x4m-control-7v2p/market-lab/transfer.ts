import { exportPayloadToJson, parseCsvText } from "@/lib/data-transfer";
import { normalizeRecord, type MarketResearchRecord } from "./records";
import { sectionDefinition, type SectionId } from "./sections";

const maxFileBytes = 2 * 1024 * 1024;
const metadata = ["source", "confidence", "fetchedAt", "rawRef"] as const;
const formulaOrQuote = /^(?:'|\s*[=+\-@])/;

export async function importRecords(section: SectionId, file: File) {
  if (file.size > maxFileBytes) throw new Error("Taille maximale du fichier : 2 Mo.");
  const content = (await file.text()).replace(/^\uFEFF/, "");
  let rows: unknown[];
  if (file.name.toLowerCase().endsWith(".json")) {
    const document: unknown = JSON.parse(content);
    if (Array.isArray(document)) {
      rows = document;
    } else if (document && typeof document === "object" && "section" in document &&
      document.section === section && "rows" in document && Array.isArray(document.rows)) {
      rows = document.rows;
    } else {
      throw new Error("Format JSON attendu : tableau de relevés ou export de cet onglet.");
    }
  } else if (file.name.toLowerCase().endsWith(".csv")) {
    rows = parseCsvText(content).map((row) => {
      if (row.section && row.section !== section) throw new Error("Ce CSV appartient à un autre onglet.");
      const decode = (value = "") =>
        row.section && value.startsWith("'") && formulaOrQuote.test(value.slice(1)) ? value.slice(1) : value;
      return {
        source: decode(row.source),
        confidence: row.confidence ? Number(row.confidence.replace(",", ".")) : null,
        fetchedAt: row.fetchedAt || null,
        rawRef: decode(row.rawRef) || null,
        signals: Object.fromEntries(sectionDefinition[section].fields.map(({ key }) => [key, decode(row[key])])),
      };
    });
  } else {
    throw new Error("Sélectionnez un fichier JSON ou CSV.");
  }

  if (!rows.length) throw new Error("Le fichier ne contient aucun relevé.");
  if (rows.length > 2000) throw new Error("Divisez le fichier en lots de 2 000 relevés maximum.");
  return rows.map((row, index) => {
    try {
      return normalizeRecord(section, row);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Relevé invalide.";
      throw new Error(`Relevé ${index + 1} — ${message}`);
    }
  });
}

function csvCell(value: string | number | null | undefined) {
  const literal = typeof value === "string" && formulaOrQuote.test(value) ? `'${value}` : String(value ?? "");
  return `"${literal.replaceAll('"', '""')}"`;
}

export function exportRecords(section: SectionId, rows: MarketResearchRecord[], format: "json" | "csv") {
  const name = `market-lab-${section}`;
  if (format === "json") {
    exportPayloadToJson(name, { section, rows });
    return;
  }

  const keys = sectionDefinition[section].fields.map(({ key }) => key);
  const lines = [
    ["section", ...metadata, ...keys],
    ...rows.map((row) => [section, ...metadata.map((key) => row[key]), ...keys.map((key) => row.signals[key])]),
  ];
  const csv = lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
