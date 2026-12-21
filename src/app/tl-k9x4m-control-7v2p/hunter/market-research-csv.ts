import { researchColumns, researchRowSchemas, type ResearchRow, type ResearchSectionKey } from "./market-model";
import { invalidResearchImage } from "./market-research-import";

function csvRecords(text: string) {
  const firstLine = text.split(/\r\n|\n|\r/, 1)[0];
  const delimiter = firstLine.includes(";") ? ";" : ",";
  const records: string[][] = [];
  let record: string[] = [];
  let value = "";
  let quoted = false;
  let closed = false;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[index + 1] === '"') {
        value += '"';
        index++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === delimiter || char === "\r" || char === "\n") {
      record.push(value);
      value = "";
      closed = false;
      if (char !== delimiter) {
        if (char === "\r" && text[index + 1] === "\n") index++;
        records.push(record);
        record = [];
      }
    } else if (char === '"' && !value && !closed) {
      quoted = true;
    } else if (closed || char === '"') {
      throw new Error("Guillemets invalides dans le fichier CSV.");
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error("Un champ entre guillemets est incomplet.");
  if (closed || value || record.length) records.push([...record, value]);
  return records;
}

const formulaStart = /^[\s']*[=+\-@]/;
const signedNumber = /^[+-]\d+(?:[.,]\d+)?%?$/;

export function parseResearchCsv(section: ResearchSectionKey, content: string): ResearchRow[] {
  const [header, ...records] = csvRecords(content.replace(/^\uFEFF/, ""));
  if (!header) throw new Error("Le fichier CSV est vide.");
  const columns = header.map((name) => name.trim());
  if (new Set(columns).size !== columns.length || columns.some((name) => !Object.hasOwn(researchColumns[section], name))) {
    throw new Error("Les en-têtes doivent correspondre aux colonnes du tableau sélectionné.");
  }
  const rows = records.flatMap((cells, index) => {
    if (cells.every((cell) => !cell.trim())) return [];
    if (cells.length !== columns.length) throw new Error("Nombre de colonnes incorrect à la ligne CSV " + (index + 2) + ".");
    return [Object.fromEntries(columns.map((column, columnIndex) => {
      const cell = cells[columnIndex];
      return [column, cell.startsWith("'") && formulaStart.test(cell) && !signedNumber.test(cell.slice(1)) ? cell.slice(1) : cell];
    }))];
  });
  const result = researchRowSchemas[section].safeParse(rows);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error("Ligne de données " + (Number(issue.path[0]) + 1) + ", colonne « " + issue.path[1] + " » : " + issue.message);
  }
  return result.data.map((row, index) => {
    const invalid = invalidResearchImage(section, row);
    if (invalid) throw new Error(`Ligne de données ${index + 1}, colonne « ${invalid} » : URL HTTPS ImgBB attendue.`);
    return { ...row, source: "csv" };
  });
}

export function researchCsv(section: ResearchSectionKey, rows: ResearchRow[]) {
  function cell(value: ResearchRow[string]) {
    const raw = Array.isArray(value) ? value.join(" + ") : value ?? "";
    // Escape spreadsheet formulas while allowing signed numeric cells.
    const escaped = formulaStart.test(raw) && !signedNumber.test(raw) ? "'" + raw : raw;
    return '"' + escaped.replaceAll('"', '""') + '"';
  }
  const columns = Object.keys(researchColumns[section]);
  return "\uFEFF" + [columns.map(cell).join(","), ...rows.map((row) => columns.map((key) => cell(row[key])).join(","))].join("\r\n");
}
