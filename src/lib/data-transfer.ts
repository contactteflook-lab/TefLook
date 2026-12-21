export const RESTORE_MAX_ROWS = 50;
export const RESTORE_MAX_BYTES = 2 * 1024 * 1024;

import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";

export type TransferEntity =
  | "orders"
  | "products"
  | "reviews"
  | "faqs"
  | "newsletter";

export type ImportMode = "insert_only" | "upsert";

export interface CsvColumnDef<T = Record<string, any>> {
  key: string;
  header: string;
  accessor: (row: T) => unknown;
}

export interface ParsedValidationRow {
  index: number;
  raw: Record<string, any>;
  normalized: Record<string, any>;
  valid: boolean;
  error?: string;
}

export interface TransferValidationResult {
  entity: TransferEntity;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  rows: ParsedValidationRow[];
  previewColumns: { key: string; label: string }[];
}

export const ENTITY_LABELS: Record<TransferEntity, string> = {
  orders: "Commandes COD",
  products: "Catalogue Produits",
  reviews: "Avis & Témoignages",
  faqs: "FAQs Dynamiques",
  newsletter: "Abonnés Newsletter",
};

/**
 * Escapes any cell safely for RFC-4180 CSV export.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  const str = Array.isArray(value)
    ? value.join("; ")
    : typeof value === "object"
    ? JSON.stringify(value)
    : String(value);
  const cleaned = str.replace(/\r?\n/g, " ");
  return `"${cleaned.replace(/"/g, '""')}"`;
}

/**
 * Exports rows as UTF-8 CSV with BOM (\uFEFF) for flawless French & Arabic display in Excel/Sheets.
 */
export function exportRowsToCsv<T>(
  filename: string,
  columns: CsvColumnDef<T>[],
  rows: T[]
): void {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(",");
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(c.accessor(row))).join(",")
  );
  const csvContent = `\uFEFF${headerLine}\r\n${dataLines.join("\r\n")}`;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  triggerBrowserDownload(blob, filename.endsWith(".csv") ? filename : `${filename}.csv`);
}

export function exportPayloadToJson(filename: string, payload: unknown): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
  triggerBrowserDownload(blob, filename.endsWith(".json") ? filename : `${filename}.json`);
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  if (typeof window === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * RFC-4180 compliant CSV parser (handles BOM, quoted commas, escaped quotes, CRLF/LF, and semicolon fallback).
 */
export function parseCsvText(rawText: string): Record<string, string>[] {
  const text = rawText.replace(/^\uFEFF/, "").trim();
  if (!text) return [];

  // Detect delimiter from first line header (; vs ,)
  const firstLineEnd = text.search(/\r?\n/);
  const headerSample = firstLineEnd >= 0 ? text.slice(0, firstLineEnd) : text;
  const commaCount = (headerSample.match(/,/g) || []).length;
  const semiCount = (headerSample.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ";" : ",";

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentCell.trim());
        currentCell = "";
      } else if (ch === "\r" && next === "\n") {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
        i += 1;
      } else if (ch === "\n" || ch === "\r") {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const rowCells = rows[r];
    if (rowCells.every((cell) => !cell || !cell.trim())) continue;
    const rec: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const colName = headers[c];
      if (!colName) continue;
      rec[colName] = rowCells[c] ?? "";
    }
    records.push(rec);
  }

  return records;
}

export async function parseUploadedTransferFile(
  file: File,
  entityHint?: TransferEntity
): Promise<Record<string, any>[]> {
  const content = await file.text();
  const trimmed = content.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return [];

  if (
    file.name.toLowerCase().endsWith(".json") ||
    trimmed.startsWith("[") ||
    trimmed.startsWith("{")
  ) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object") {
      if (entityHint && parsed.tables && typeof parsed.tables === "object") {
        const keyMap: Record<TransferEntity, string[]> = {
          orders: ["orders"],
          products: ["products"],
          reviews: ["reviews", "product_reviews"],
          faqs: ["faqs"],
          newsletter: ["newsletter", "newsletter_subscribers"],
        };
        for (const k of keyMap[entityHint]) {
          if (Array.isArray(parsed.tables[k])) {
            return parsed.tables[k];
          }
        }
      }
      if (Array.isArray(parsed.items)) return parsed.items;
      if (Array.isArray(parsed.rows)) return parsed.rows;
      if (Array.isArray(parsed.data)) return parsed.data;
    }
    throw new Error("Format JSON non reconnu (tableau attendu).");
  }

  return parseCsvText(trimmed);
}

function normalizeHeaderKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function buildNormalizedLookup(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    out[normalizeHeaderKey(k)] = v;
  }
  return out;
}

function pickField(lookup: Record<string, any>, aliases: string[]): unknown {
  for (const a of aliases) {
    const val = lookup[normalizeHeaderKey(a)];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val;
    }
  }
  return undefined;
}

function parseBoolField(val: unknown, fallback: boolean): boolean {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  if (typeof val === "string") {
    const clean = val.trim().toLowerCase();
    if (["true", "1", "oui", "yes", "actif", "active", "visible", "verifie", "vérifié"].includes(clean)) {
      return true;
    }
    if (["false", "0", "non", "no", "inactif", "masque", "masqué", "rupture"].includes(clean)) {
      return false;
    }
  }
  return fallback;
}

export function mapCourierStatusToInternal(raw: unknown) {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!s) return null;

  if (["delivered", "livree", "livre", "encaisse", "delivre"].includes(s)) {
    return "delivered";
  }
  if (["returned", "retour", "retourne", "retournee", "rto", "refuse", "refusee"].includes(s)) {
    return "returned";
  }
  if (["shipped", "expediee", "expedie", "en_livraison", "ramasse", "en_transit"].includes(s)) {
    return "shipped";
  }
  if (["confirmed", "confirmee", "confirme"].includes(s)) {
    return "confirmed";
  }
  if (["preparing", "en_preparation", "preparation"].includes(s)) {
    return "preparing";
  }
  if (["cancelled", "annulee", "annule", "canceled"].includes(s)) {
    return "cancelled";
  }
  if (["pending", "en_attente", "nouveau", "nouvelle"].includes(s)) {
    return "pending";
  }
  return null;
}

export function validateImportDataset(
  entity: TransferEntity,
  rawRows: Record<string, any>[]
): TransferValidationResult {
  const validated: ParsedValidationRow[] = rawRows.map((raw, idx) => {
    const lk = buildNormalizedLookup(raw);

    if (entity === "orders") {
      const orderId = String(
        pickField(lk, ["id", "order_id", "id_commande", "reference", "code_commande"]) || ""
      )
        .replace(/^#/, "")
        .trim();
      const rawStatus = pickField(lk, ["status", "statut", "etat", "statut_livraison"]);
      const status = mapCourierStatusToInternal(rawStatus);
      const customerName = String(
        pickField(lk, ["customer_name", "customername", "nom_client", "client", "nom"]) || ""
      ).trim();
      const customerPhone = String(
        pickField(lk, ["customer_phone", "customerphone", "telephone", "phone", "tel"]) || ""
      ).trim();
      const customerCity = String(
        pickField(lk, ["customer_city", "customercity", "ville", "city"]) || ""
      ).trim();
      const customerAddress = String(
        pickField(lk, ["customer_address", "customeraddress", "adresse", "address"]) || ""
      ).trim();
      const totalMad = Number(
        pickField(lk, ["total_mad", "totalmad", "total_cod_mad", "total", "montant"]) ?? NaN
      );
      const notes = String(pickField(lk, ["notes", "remarque", "commentaire"]) || "").trim();

      if (!orderId && (!customerName || !customerPhone)) {
        return {
          index: idx + 1,
          raw,
          normalized: {},
          valid: false,
          error: "ID Commande ou (Nom Client + Téléphone) requis.",
        };
      }
      if (rawStatus && !status) {
        return {
          index: idx + 1,
          raw,
          normalized: {},
          valid: false,
          error: `Statut inconnu : "${String(rawStatus)}".`,
        };
      }

      return {
        index: idx + 1,
        raw,
        normalized: {
          id: orderId,
          ...(status ? { status } : {}),
          ...(customerName ? { customer_name: customerName } : {}),
          ...(customerPhone ? { customer_phone: customerPhone } : {}),
          ...(customerCity ? { customer_city: customerCity } : {}),
          ...(customerAddress ? { customer_address: customerAddress } : {}),
          ...(Number.isFinite(totalMad) && totalMad >= 0 ? { total_mad: totalMad } : {}),
          ...(notes ? { notes } : {}),
          ...(Array.isArray(raw.items) ? { items: raw.items } : {}),
        },
        valid: true,
      };
    }

    if (entity === "products") {
      const id = String(pickField(lk, ["id", "product_id", "handle"]) || "").trim();
      const title = String(
        pickField(lk, ["title", "name", "nom", "titre", "nom_fr", "titre_fr"]) || ""
      ).trim();
      const titleAr = String(pickField(lk, ["title_ar", "name_ar", "titre_ar", "nom_ar"]) || "").trim();
      const priceMad = Number(
        pickField(lk, ["price_mad", "pricemad", "price", "prix", "prix_mad"]) ?? NaN
      );
      const oldPriceMadRaw = pickField(lk, ["old_price_mad", "oldpricemad", "old_price", "ancien_prix"]);
      const oldPriceMad =
        oldPriceMadRaw !== undefined ? Number(oldPriceMadRaw) : undefined;
      const costPriceRaw = pickField(lk, ["cost_price", "costprice", "cogs", "cout_achat"]);
      const costPrice = costPriceRaw !== undefined ? Math.max(0, Number(costPriceRaw) || 0) : 0;
      const stockQtyRaw = pickField(lk, ["stock_quantity", "stockquantity", "stock", "qte", "quantite"]);
      const stockQuantity =
        stockQtyRaw !== undefined ? Math.max(0, Math.round(Number(stockQtyRaw) || 0)) : 25;
      const sku = String(pickField(lk, ["sku", "reference", "ref"]) || "").trim();
      const catRaw = pickField(lk, [
        "category_slugs",
        "categoryslugs",
        "categories",
        "category_slug",
        "categoryslug",
        "categorie",
      ]);
      const categorySlugs = Array.isArray(catRaw)
        ? catRaw.map((s) => String(s).trim()).filter(Boolean)
        : typeof catRaw === "string" && catRaw.trim()
        ? catRaw
            .split(/[;,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : ["discipline-gestion-de-soi"];
      const ageRaw = pickField(lk, ["age_ranges", "ageranges", "age_bracket", "ages", "tranches_age"]);
      const ageRanges = Array.isArray(ageRaw)
        ? ageRaw.map((s) => String(s).trim()).filter(Boolean)
        : typeof ageRaw === "string" && ageRaw.trim()
        ? ageRaw
            .split(/[;,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [TEFLOOK_TARGET_AGE.fr];
      const description = String(pickField(lk, ["description", "desc"]) || "").trim();
      const inStock = parseBoolField(pickField(lk, ["in_stock", "instock", "en_stock"]), stockQuantity > 0);
      const isActive = parseBoolField(pickField(lk, ["is_active", "isactive", "actif"]), true);

      if (!title) {
        return {
          index: idx + 1,
          raw,
          normalized: {},
          valid: false,
          error: "Titre du produit manquant.",
        };
      }
      if (!Number.isFinite(priceMad) || priceMad < 0) {
        return {
          index: idx + 1,
          raw,
          normalized: {},
          valid: false,
          error: "Prix de vente (MAD) invalide.",
        };
      }

      return {
        index: idx + 1,
        raw,
        normalized: {
          ...(id ? { id } : {}),
          title,
          ...(titleAr ? { title_ar: titleAr } : {}),
          priceMad,
          ...(oldPriceMad !== undefined && Number.isFinite(oldPriceMad) && oldPriceMad > 0
            ? { oldPriceMad }
            : {}),
          costPrice,
          stockQuantity,
          sku,
          categorySlug: categorySlugs[0],
          categorySlugs,
          ageRanges,
          description,
          inStock,
          isActive,
        },
        valid: true,
      };
    }

    if (entity === "reviews") {
      const id = String(pickField(lk, ["id"]) || "").trim();
      const productId = String(
        pickField(lk, ["product_id", "productid", "produit_id", "produit"]) || ""
      ).trim();
      const productHandle = String(
        pickField(lk, ["product_handle", "producthandle", "handle"]) || productId
      ).trim();
      const authorName = String(
        pickField(lk, ["author_name", "authorname", "auteur", "client", "nom"]) || ""
      ).trim();
      const authorRole = String(
        pickField(lk, ["author_role", "authorrole", "role", "ville"]) || "Parent"
      ).trim();
      const ratingRaw = Number(pickField(lk, ["rating", "note", "etoiles"]) ?? 5);
      const rating = Math.max(1, Math.min(5, Math.round(Number.isFinite(ratingRaw) ? ratingRaw : 5)));
      const comment = String(
        pickField(lk, ["comment", "commentaire", "avis", "comment_fr"]) || ""
      ).trim();
      const isVerified = parseBoolField(
        pickField(lk, ["is_verified", "isverified", "verified", "verifie"]),
        true
      );
      const isActive = parseBoolField(
        pickField(lk, ["is_active", "isactive", "visible", "actif"]),
        true
      );

      if (!authorName || !comment || !productId) {
        return {
          index: idx + 1,
          raw,
          normalized: {},
          valid: false,
          error: "product_id, author_name et comment sont obligatoires.",
        };
      }

      return {
        index: idx + 1,
        raw,
        normalized: {
          ...(id ? { id } : {}),
          product_id: productId,
          product_handle: productHandle || productId,
          author_name: authorName,
          author_role: authorRole,
          rating,
          comment,
          is_verified: isVerified,
          is_active: isActive,
        },
        valid: true,
      };
    }

    if (entity === "faqs") {
      const id = String(pickField(lk, ["id"]) || "").trim();
      const rawScope = String(pickField(lk, ["scope", "emplacement"]) || "home")
        .trim()
        .toLowerCase();
      const scope = rawScope === "product" || rawScope === "produit" ? "product" : "home";
      const productId = String(pickField(lk, ["product_id", "productid", "produit_id"]) || "").trim();
      const questionFr = String(
        pickField(lk, ["question_fr", "questionfr", "question", "question_francais"]) || ""
      ).trim();
      const questionAr = String(
        pickField(lk, ["question_ar", "questionar", "question_arabe"]) || ""
      ).trim();
      const answerFr = String(
        pickField(lk, ["answer_fr", "answerfr", "reponse", "answer", "reponse_francais"]) || ""
      ).trim();
      const answerAr = String(
        pickField(lk, ["answer_ar", "answerar", "reponse_arabe"]) || ""
      ).trim();
      const displayOrder = Math.max(
        0,
        Math.round(Number(pickField(lk, ["display_order", "ordre", "order"]) || 0))
      );
      const showWhatsapp = parseBoolField(
        pickField(lk, ["show_whatsapp_cta", "whatsapp"]),
        false
      );
      const isActive = parseBoolField(pickField(lk, ["is_active", "actif", "visible"]), true);

      if (!questionFr || !answerFr) {
        return {
          index: idx + 1,
          raw,
          normalized: {},
          valid: false,
          error: "question_fr et answer_fr sont obligatoires.",
        };
      }

      return {
        index: idx + 1,
        raw,
        normalized: {
          ...(id ? { id } : {}),
          scope,
          product_id: scope === "product" && productId ? productId : null,
          question_fr: questionFr,
          question_ar: questionAr,
          answer_fr: answerFr,
          answer_ar: answerAr,
          display_order: displayOrder,
          show_whatsapp_cta: showWhatsapp,
          is_active: isActive,
        },
        valid: true,
      };
    }

    // newsletter
    const email = String(pickField(lk, ["email", "e_mail", "mail", "adresse_email"]) || "")
      .trim()
      .toLowerCase();
    const sourceRaw = String(pickField(lk, ["source", "origine"]) || "footer")
      .trim()
      .toLowerCase();
    const source = ["footer", "guide", "checkout", "contact", "import"].includes(sourceRaw)
      ? sourceRaw
      : "footer";
    const statusRaw = String(pickField(lk, ["status", "statut"]) || "active")
      .trim()
      .toLowerCase();
    const status = statusRaw === "unsubscribed" ? "unsubscribed" : "active";

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        index: idx + 1,
        raw,
        normalized: {},
        valid: false,
        error: "Adresse e-mail invalide.",
      };
    }

    return {
      index: idx + 1,
      raw,
      normalized: { email, source, status },
      valid: true,
    };
  });

  const previewColumnsMap: Record<TransferEntity, { key: string; label: string }[]> = {
    orders: [
      { key: "id", label: "ID Commande" },
      { key: "customer_name", label: "Client" },
      { key: "customer_city", label: "Ville" },
      { key: "total_mad", label: "Total (MAD)" },
      { key: "status", label: "Statut cible" },
    ],
    products: [
      { key: "title", label: "Produit" },
      { key: "priceMad", label: "Prix (MAD)" },
      { key: "costPrice", label: "COGS" },
      { key: "stockQuantity", label: "Stock" },
      { key: "sku", label: "SKU" },
    ],
    reviews: [
      { key: "product_id", label: "Produit ID" },
      { key: "author_name", label: "Auteur" },
      { key: "rating", label: "Note" },
      { key: "comment", label: "Avis" },
    ],
    faqs: [
      { key: "scope", label: "Scope" },
      { key: "question_fr", label: "Question (FR)" },
      { key: "answer_fr", label: "Réponse (FR)" },
    ],
    newsletter: [
      { key: "email", label: "E-mail" },
      { key: "source", label: "Source" },
      { key: "status", label: "Statut" },
    ],
  };

  return {
    entity,
    totalRows: validated.length,
    validCount: validated.filter((r) => r.valid).length,
    invalidCount: validated.filter((r) => !r.valid).length,
    rows: validated,
    previewColumns: previewColumnsMap[entity],
  };
}

/**
 * Generates downloadable ready-to-fill CSV templates with Moroccan TefLook examples.
 */
export function downloadCsvTemplate(entity: TransferEntity): void {
  const templates: Record<
    TransferEntity,
    { filename: string; columns: CsvColumnDef<Record<string, any>>[]; sample: Record<string, any>[] }
  > = {
    orders: {
      filename: "teflook-modele-commandes-transporteur.csv",
      columns: [
        { key: "id", header: "ID Commande", accessor: (r) => r.id },
        { key: "status", header: "Statut", accessor: (r) => r.status },
        { key: "customer_name", header: "Nom Client", accessor: (r) => r.customer_name },
        { key: "customer_phone", header: "Telephone", accessor: (r) => r.customer_phone },
        { key: "customer_city", header: "Ville", accessor: (r) => r.customer_city },
        { key: "total_mad", header: "Total COD (MAD)", accessor: (r) => r.total_mad },
        { key: "notes", header: "Notes", accessor: (r) => r.notes },
      ],
      sample: [
        {
          id: "cod-exemple-1001",
          status: "Livrée",
          customer_name: "Salma Benali",
          customer_phone: "0661234567",
          customer_city: "Casablanca",
          total_mad: 249,
          notes: "Colis livré et encaissé par Ozone",
        },
      ],
    },
    products: {
      filename: "teflook-modele-produits.csv",
      columns: [
        { key: "id", header: "id", accessor: (r) => r.id },
        { key: "title", header: "title", accessor: (r) => r.title },
        { key: "title_ar", header: "title_ar", accessor: (r) => r.title_ar },
        { key: "price_mad", header: "price_mad", accessor: (r) => r.price_mad },
        { key: "old_price_mad", header: "old_price_mad", accessor: (r) => r.old_price_mad },
        { key: "cost_price", header: "cost_price", accessor: (r) => r.cost_price },
        { key: "stock_quantity", header: "stock_quantity", accessor: (r) => r.stock_quantity },
        { key: "category_slugs", header: "category_slugs", accessor: (r) => r.category_slugs },
        { key: "age_ranges", header: "age_ranges", accessor: (r) => r.age_ranges },
        { key: "sku", header: "sku", accessor: (r) => r.sku },
        { key: "description", header: "description", accessor: (r) => r.description },
        { key: "is_active", header: "is_active", accessor: (r) => r.is_active },
      ],
      sample: [
        {
          id: "prod-exemple-1",
          title: "Coffret Routine & Discipline",
          title_ar: "صندوق الروتين والانضباط",
          price_mad: 199,
          old_price_mad: 249,
          cost_price: 65,
          stock_quantity: 40,
          category_slugs: "discipline-gestion-de-soi; autonomie-competences-de-vie",
          age_ranges: "3–5 ans; 6–8 ans",
          sku: "TFL-101",
          description: "Coffret éducatif sans écran pour la maison.",
          is_active: "true",
        },
      ],
    },
    reviews: {
      filename: "teflook-modele-avis.csv",
      columns: [
        { key: "product_id", header: "product_id", accessor: (r) => r.product_id },
        { key: "product_handle", header: "product_handle", accessor: (r) => r.product_handle },
        { key: "author_name", header: "author_name", accessor: (r) => r.author_name },
        { key: "author_role", header: "author_role", accessor: (r) => r.author_role },
        { key: "rating", header: "rating", accessor: (r) => r.rating },
        { key: "comment", header: "comment", accessor: (r) => r.comment },
        { key: "is_verified", header: "is_verified", accessor: (r) => r.is_verified },
        { key: "is_active", header: "is_active", accessor: (r) => r.is_active },
      ],
      sample: [
        {
          product_id: "prod-disc-1",
          product_handle: "prod-disc-1",
          author_name: "Khadija E. (Rabat)",
          author_role: "Maman vérifiée",
          rating: 5,
          comment: "Très belle qualité, mon fils adore les cartes du matin !",
          is_verified: "true",
          is_active: "true",
        },
      ],
    },
    faqs: {
      filename: "teflook-modele-faqs.csv",
      columns: [
        { key: "scope", header: "scope", accessor: (r) => r.scope },
        { key: "product_id", header: "product_id", accessor: (r) => r.product_id },
        { key: "question_fr", header: "question_fr", accessor: (r) => r.question_fr },
        { key: "question_ar", header: "question_ar", accessor: (r) => r.question_ar },
        { key: "answer_fr", header: "answer_fr", accessor: (r) => r.answer_fr },
        { key: "answer_ar", header: "answer_ar", accessor: (r) => r.answer_ar },
        { key: "display_order", header: "display_order", accessor: (r) => r.display_order },
        { key: "is_active", header: "is_active", accessor: (r) => r.is_active },
      ],
      sample: [
        {
          scope: "home",
          product_id: "",
          question_fr: "Combien de temps prend la livraison au Maroc ?",
          question_ar: "كم يستغرق التوصيل في المغرب؟",
          answer_fr: "Entre 24h et 48h partout au Maroc avec paiement à la livraison.",
          answer_ar: "بين 24 و48 ساعة في جميع أنحاء المغرب مع الدفع عند الاستلام.",
          display_order: 1,
          is_active: "true",
        },
      ],
    },
    newsletter: {
      filename: "teflook-modele-newsletter.csv",
      columns: [
        { key: "email", header: "email", accessor: (r) => r.email },
        { key: "source", header: "source", accessor: (r) => r.source },
        { key: "status", header: "status", accessor: (r) => r.status },
      ],
      sample: [
        {
          email: "famille.exemple@gmail.com",
          source: "footer",
          status: "active",
        },
      ],
    },
  };

  const cfg = templates[entity];
  exportRowsToCsv(cfg.filename, cfg.columns, cfg.sample);
}
