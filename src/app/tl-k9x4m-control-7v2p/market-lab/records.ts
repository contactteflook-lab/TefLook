import { sectionDefinition, type SectionId } from "./sections";

type Signal = string | number;

// Connectors can normalize their results to this contract before validation.
export interface MarketResearchRecord {
  source: string;
  confidence: number | null;
  fetchedAt: string | null;
  signals: Record<string, Signal>;
  rawRef: string | null;
}

export function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return /^https?:\/\//i.test(value) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function normalizeRecord(section: SectionId, input: unknown): MarketResearchRecord {
  if (!input || typeof input !== "object" || !("signals" in input) || !input.signals ||
      typeof input.signals !== "object" || Array.isArray(input.signals)) {
    throw new Error("Un objet de signaux est requis.");
  }

  const { source, confidence, fetchedAt, rawRef } = input as Partial<MarketResearchRecord>;
  if (typeof source !== "string" || !source.trim() || source.length > 160) throw new Error("Source requise (160 caractères maximum).");
  if (confidence != null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 100)) {
    throw new Error("La confiance doit être comprise entre 0 et 100.");
  }
  if (fetchedAt != null && (typeof fetchedAt !== "string" || !Number.isFinite(Date.parse(fetchedAt)))) {
    throw new Error("La date de collecte doit être valide.");
  }
  if (rawRef != null && (typeof rawRef !== "string" || rawRef.length > 2048)) throw new Error("Référence textuelle limitée à 2 048 caractères.");

  const signals: MarketResearchRecord["signals"] = {};
  const values = input.signals as Record<string, unknown>;
  for (const field of sectionDefinition[section].fields) {
    if (section === "china" && field.key === "customNiche" && signals.niche !== "Custom") continue;
    const value = values[field.key];
    const trimmed = typeof value === "string" ? value.trim() : value;
    if (trimmed == null || trimmed === "") {
      const customNicheRequired = field.key === "customNiche" && signals.niche === "Custom";
      if (field.required || customNicheRequired) throw new Error(`Champ requis « ${field.label} ».`);
      continue;
    }

    if (field.kind === "number") {
      const number = typeof trimmed === "string" ? Number(trimmed.replace(",", ".")) : trimmed;
      if (typeof number !== "number" || !Number.isFinite(number) ||
          number < (field.min ?? 0) || number > (field.max ?? Number.MAX_SAFE_INTEGER) ||
          (field.integer && !Number.isInteger(number))) {
        throw new Error(`Valeur numérique invalide pour « ${field.label} ».`);
      }
      signals[field.key] = number;
      continue;
    }

    if (typeof trimmed !== "string" || trimmed.length > 4000 || (field.options && !field.options.includes(trimmed)) ||
        (field.kind === "url" && !isHttpUrl(trimmed))) {
      throw new Error(`Valeur invalide pour « ${field.label} ».`);
    }
    signals[field.key] = trimmed;
  }

  return {
    source: source.trim(),
    confidence: confidence ?? null,
    fetchedAt: fetchedAt == null ? null : new Date(fetchedAt).toISOString(),
    signals,
    rawRef: section === "verifier" ? String(signals.url) : rawRef?.trim() || null,
  };
}

export function getMargin(record: MarketResearchRecord) {
  const { sale, price, buffer, costs } = record.signals;
  if (typeof sale !== "number" || sale <= 0 || typeof price !== "number" ||
      typeof buffer !== "number" || typeof costs !== "number") return null;
  const net = Math.round((sale - price - buffer - costs) * 100) / 100 || 0;
  return { net, rate: Math.round((net / sale) * 10_000) / 100 };
}
