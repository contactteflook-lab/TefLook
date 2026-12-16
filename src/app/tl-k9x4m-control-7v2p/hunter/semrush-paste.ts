import { lines, unique, type Metrics } from "./market-model";

const count = String.raw`(?:\d{1,3}(?:[ ,.]\d{3})+|\d+)(?:[.,]\d+)?\s*[KMB]?`;
const labels = {
  volume: "Volume(?: de recherche)?",
  global: "Global Volume|Volume (?:global|mondial)",
  difficulty: "Keyword Difficulty(?:\\s*\\(KD\\s*%?\\))?|KD\\s*%|Difficulté(?: du mot[- ]clé)?",
  variations: "Keyword Variations|Variations? de mots[- ]clés",
  keywords: "Keywords|Mots[- ]clés",
  questions: "Questions",
  questionKeywords: "Keyword Questions|Mots[- ]clés (?:de )?questions",
} satisfies Record<keyof Metrics, string>;

const entries = Object.entries(labels) as [keyof Metrics, string][];
const labelPattern = entries.map(([, label]) => `(?:${label})`).sort((a, b) => b.length - a.length).join("|");
const heading = new RegExp(`^(${labelPattern})(?=[:\\s]|$)\\s*:?\\s*(.*)$`, "i");
const inlineSections = new RegExp(`(^|[ \\t]+)(Total[ \\t]+Volume|Volume[ \\t]+Total|${labelPattern})(?=[ \\t]*(?::|\\d))`, "gim");
const numberAtStart = new RegExp(`^(${count})(?![\\w.])`, "i");
const totalValue = new RegExp(`(?:total(?:\\s+volume)?|volume\\s+total)\\s*:?\\s*(${count})`, "i");
const onlyMetric = new RegExp(`^${count}\\s*%?$`, "i");

function metricValue(value: string) {
  return value.match(numberAtStart)?.[1].trim();
}

function listValue(line: string) {
  const value = line.replace(/^\s*(?:[•·-]\s+|\d+\.\s+)/, "").split(/\t| {2,}|\s*\|\s*/)[0].trim();
  if (!value || onlyMetric.test(value) || /^(?:keyword|mot[- ]clé|intent|kd\s?%|trend|volume|cpc|view all|voir (?:tout|les)|show (?:all|more))\b/i.test(value) ||
      /^(?:ad copies|serp analysis|keyword strategy|ads history|related keywords|topical opportunities|pla|results|overview|analyze keywords)$/i.test(value)) return "";
  return value;
}

export function parseSemrushPaste(raw: string): Metrics {
  const text = raw.replace(/[\u00a0\u202f]/g, " ").replace(inlineSections, (match, space: string, label: string) =>
    !space || /^(?:total\s+volume|volume\s+total)$/i.test(label) ? match : `\n${label}`);
  const result: Metrics = {};
  const lists = { keywords: [] as string[], questionKeywords: [] as string[] };
  let section: keyof Metrics | null = null;
  let pendingTotal = false;
  const totals: Partial<Record<"variations" | "questions", string>> = {};

  function consume(value: string) {
    if (!section || !value) return;
    if (section === "volume" || section === "global" || section === "difficulty") {
      const number = metricValue(value);
      if (number && !result[section]) result[section] = section === "difficulty" ? `${number}%` : number;
      if (result[section]) section = null;
      return;
    }
    if (section === "variations" || section === "questions") {
      const total = value.match(totalValue)?.[1] || (pendingTotal ? metricValue(value) : undefined);
      if (total) {
        totals[section] = total.trim();
        pendingTotal = false;
        return;
      }
      if (/^(?:total(?: volume)?|volume total)\s*:?$/i.test(value)) {
        pendingTotal = true;
        return;
      }
      const number = metricValue(value);
      if (number && !result[section]) {
        result[section] = number;
        return;
      }
    }
    const item = listValue(value);
    if (item) lists[section === "variations" || section === "keywords" ? "keywords" : "questionKeywords"].push(item);
  }

  for (const line of lines(text)) {
    if ((section === "variations" || section === "questions") && /^(?:total(?:\s+volume)?|volume\s+total)\b/i.test(line)) {
      consume(line);
      continue;
    }
    const match = line.match(heading);
    const label = match && entries.find(([, pattern]) => new RegExp(`^(?:${pattern})$`, "i").test(match[1]))?.[0];
    const explicitList = label === "keywords" || label === "questionKeywords";
    // A keyword can start with a label word. Only treat it as a list heading when delimited.
    const listHeader = /^(?:keywords|mots[- ]clés|keyword questions|mots[- ]clés (?:de )?questions)\s*(?::|\t|$)/i.test(line);
    if (label && (!explicitList || listHeader)) {
      if (label === "volume" && (section === "variations" || section === "questions") && !match?.[2]) continue;
      section = label;
      pendingTotal = false;
      const remainder = match?.[2] ?? "";
      const initialNumber = metricValue(remainder);
      if ((section === "variations" || section === "questions") && initialNumber) {
        result[section] = initialNumber;
        const total = remainder.match(totalValue)?.[1];
        if (total) totals[section] = total.trim();
      } else {
        consume(remainder);
      }
    } else {
      consume(line);
    }
  }
  for (const label of ["variations", "questions"] as const) {
    if (totals[label]) result[label] = result[label] ? `${result[label]} / Total: ${totals[label]}` : `Total: ${totals[label]}`;
  }
  for (const label of ["keywords", "questionKeywords"] as const) {
    if (lists[label].length) result[label] = unique(lists[label]).join("\n");
  }
  return result;
}
