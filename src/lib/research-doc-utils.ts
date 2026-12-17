import { safeResearchUrl, sanitizeResearchHtml } from "@/lib/research-html";

export type ResearchTab = "market_research" | "product_development";
export type PipelineStage = "idee" | "prototype" | "packaging" | "pret_lancement";
export type PriorityLevel = "high" | "medium" | "low";

export interface ResearchReferenceLink {
  id: string;
  label: string;
  url: string;
}

export interface BrandResearchItem {
  id: string;
  tab_type: ResearchTab;
  title: string;
  category_tag: string;
  pipeline_stage: PipelineStage;
  priority: PriorityLevel;
  target_cogs_mad: number;
  target_price_mad: number;
  supplier_notes: string;
  content_notes: string;
  content_html?: string;
  image_urls?: string[];
  cover_image_url?: string;
  references_json?: ResearchReferenceLink[];
  source_url: string;
  created_at: string;
  updated_at?: string;
}

export const PIPELINE_STAGES: {
  key: PipelineStage;
  label: string;
  badgeCls: string;
}[] = [
  {
    key: "idee",
    label: "1. Idée",
    badgeCls:
      "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  },
  {
    key: "prototype",
    label: "2. Prototype",
    badgeCls:
      "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  {
    key: "packaging",
    label: "3. Packaging",
    badgeCls:
      "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  {
    key: "pret_lancement",
    label: "4. Prêt au lancement",
    badgeCls:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
];

export const MARKET_TAGS = [
  "Concurrent",
  "Insight Parents",
  "Idée Demande",
  "Tendances Maroc",
];

export const PRIORITY_BADGES: Record<PriorityLevel, { label: string; cls: string }> = {
  high: {
    label: "Priorité Haute",
    cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  medium: {
    label: "Priorité Moyenne",
    cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  low: {
    label: "Veille / Basse",
    cls: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  },
};

export const RESEARCH_MIGRATION_SQL = `-- Run in Supabase Dashboard > SQL Editor
ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS content_html TEXT NOT NULL DEFAULT '';
ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS image_urls TEXT[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS cover_image_url TEXT NOT NULL DEFAULT '';
ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS references_json JSONB NOT NULL DEFAULT '[]'::jsonb;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('research-assets', 'research-assets', true, 5242880)
ON CONFLICT (id) DO UPDATE SET public = true;`;

/**
 * Strips raw HTML tags & decodes common entities into readable plain text for 3-line excerpts.
 */
export function stripHtmlToText(input: string | undefined | null): string {
  if (!input) return "";
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function extractHtmlImgUrlsClient(html: string | undefined | null): string[] {
  if (!html) return [];
  const urls: string[] = [];
  const seen = new Set<string>();
  const regex = /<img[^>]+src\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const src = (match[1] || "").trim();
    if (!src || src.toLowerCase().startsWith("data:image/")) continue;
    if (!seen.has(src)) {
      seen.add(src);
      urls.push(src);
    }
  }
  return urls;
}

export function getDocumentCoverImage(item: BrandResearchItem): string {
  if (item.cover_image_url && item.cover_image_url.trim()) {
    return item.cover_image_url.trim();
  }
  if (Array.isArray(item.image_urls) && item.image_urls.length > 0 && item.image_urls[0]) {
    return item.image_urls[0];
  }
  const fromHtml = extractHtmlImgUrlsClient(item.content_html || item.content_notes);
  return fromHtml[0] || "";
}

export function getDocumentHtmlContent(item: BrandResearchItem): string {
  const html = (item.content_html || "").trim();
  if (html) return html;
  const rawNotes = (item.content_notes || "").trim();
  if (!rawNotes) return "";
  if (/<[a-z][\s\S]*>/i.test(rawNotes)) return rawNotes;
  return rawNotes
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br />")}</p>`)
    .join("");
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugifyFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "teflook-research-doc"
  );
}

/**
 * Fetches an external image URL and encodes it as a base64 Data URI ONLY for offline HTML / Word exports.
 */
async function fetchImageAsDataUri(url: string): Promise<string> {
  if (!url || url.startsWith("data:")) return url;
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return url;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === "string" ? reader.result : url);
      reader.onerror = () => resolve(url);
      reader.readAsDataURL(blob);
    });
  } catch {
    return url;
  }
}

export async function inlineDocumentImagesForExport(html: string): Promise<string> {
  html = sanitizeResearchHtml(html);
  const urls = extractHtmlImgUrlsClient(html);
  if (urls.length === 0) return html;
  const resolved = await Promise.all(
    urls.map(async (u) => ({ original: u, dataUri: await fetchImageAsDataUri(u) }))
  );
  let output = html;
  for (const pair of resolved) {
    if (pair.dataUri && pair.dataUri !== pair.original) {
      output = output.split(pair.original).join(pair.dataUri);
    }
  }
  return sanitizeResearchHtml(output, true);
}

function buildStandaloneExportDocument(params: {
  item: BrandResearchItem;
  bodyHtml: string;
  references: ResearchReferenceLink[];
  forWord?: boolean;
}): string {
  const { item, bodyHtml, references, forWord } = params;
  const stageCfg = PIPELINE_STAGES.find((s) => s.key === item.pipeline_stage);
  const marginMad = Math.max(
    0,
    (Number(item.target_price_mad) || 0) - (Number(item.target_cogs_mad) || 0)
  );
  const allRefs: ResearchReferenceLink[] = [...references];
  if (item.source_url && !allRefs.some((r) => r.url === item.source_url)) {
    allRefs.unshift({
      id: "primary",
      label: "Source principale",
      url: item.source_url,
    });
  }

  const metaLine =
    item.tab_type === "product_development"
      ? `<div class="meta-grid">
          <div><strong>Pipeline :</strong> ${escapeHtml(stageCfg?.label || item.pipeline_stage)}</div>
          <div><strong>Pilier :</strong> ${escapeHtml(item.category_tag || "—")}</div>
          <div><strong>COGS cible :</strong> ${Number(item.target_cogs_mad || 0)} MAD</div>
          <div><strong>Prix cible :</strong> ${Number(item.target_price_mad || 0)} MAD (+${marginMad} MAD marge)</div>
          ${item.supplier_notes ? `<div style="grid-column: 1 / -1;"><strong>Fournisseur / Matériaux :</strong> ${escapeHtml(item.supplier_notes)}</div>` : ""}
        </div>`
      : `<div class="meta-grid">
          <div><strong>Catégorie :</strong> ${escapeHtml(item.category_tag || "Market Research")}</div>
          <div><strong>Priorité :</strong> ${escapeHtml(PRIORITY_BADGES[item.priority]?.label || item.priority)}</div>
          <div><strong>Dernière maj :</strong> ${escapeHtml((item.updated_at || item.created_at || "").slice(0, 10))}</div>
        </div>`;

  const refsHtml =
    allRefs.length > 0
      ? `<section class="refs-box">
          <h3>Références &amp; Sources</h3>
          <ul>
            ${allRefs.filter((ref) => safeResearchUrl(ref.url))
              .map(
                (ref) =>
                  `<li><a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ref.label || ref.url)}</a> <span class="ref-url">(${escapeHtml(ref.url)})</span></li>`
              )
              .join("")}
          </ul>
        </section>`
      : "";

  const xmlns = forWord
    ? `xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"`
    : "";

  return `<!DOCTYPE html>
<html lang="fr" ${xmlns}>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(item.title)} — TefLook Brand Lab</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=Inter:wght@400;500;600;700&family=Playfair+Display:wght@600;700&family=Roboto+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <style>
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      color: #111827;
      background: #ffffff;
      margin: 0;
      padding: 36px 24px;
      line-height: 1.7;
    }
    .page-sheet {
      max-width: 820px;
      margin: 0 auto;
    }
    .brand-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #2A7B7B;
      padding-bottom: 10px;
      margin-bottom: 20px;
      font-size: 12px;
      color: #2A7B7B;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    h1.doc-title {
      font-size: 28px;
      font-weight: 800;
      margin: 0 0 12px 0;
      color: #1A3C34;
    }
    .meta-grid {
      background: #F4F7F7;
      border: 1px solid #D9E5E5;
      border-radius: 10px;
      padding: 12px 16px;
      font-size: 13px;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 16px;
      margin-bottom: 24px;
    }
    .doc-body h1 { font-size: 24px; color: #1A3C34; margin: 18px 0 8px; }
    .doc-body h2 { font-size: 20px; color: #2A7B7B; margin: 16px 0 8px; }
    .doc-body h3 { font-size: 16px; color: #1F2937; margin: 14px 0 6px; }
    .doc-body p { margin: 8px 0; }
    .doc-body ul, .doc-body ol { padding-left: 24px; margin: 8px 0; }
    .doc-body blockquote {
      border-left: 4px solid #2A7B7B;
      background: #F3F8F8;
      padding: 10px 16px;
      margin: 12px 0;
      color: #374151;
      font-style: italic;
    }
    .doc-body .teflook-callout {
      border: 1px solid #F47B56;
      background: #FFF7F4;
      border-radius: 10px;
      padding: 12px 16px;
      margin: 14px 0;
    }
    .doc-body a {
      color: #2A7B7B;
      text-decoration: underline;
    }
    .doc-body img {
      max-width: 100%;
      height: auto;
      border-radius: 10px;
      margin: 12px 0;
      display: block;
    }
    .doc-body hr {
      border: none;
      border-top: 1px solid #E5E7EB;
      margin: 18px 0;
    }
    .refs-box {
      margin-top: 32px;
      border-top: 2px solid #E5E7EB;
      padding-top: 16px;
      font-size: 13px;
    }
    .refs-box h3 {
      margin: 0 0 8px 0;
      color: #1A3C34;
    }
    .refs-box a {
      color: #2A7B7B;
      text-decoration: underline;
      font-weight: 600;
    }
    .ref-url { color: #6B7280; font-size: 11px; }
    @media print {
      body { padding: 0; }
      .page-sheet { max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="page-sheet">
    <div class="brand-bar">
      <span>TefLook Brand Lab &amp; R&amp;D</span>
      <span>${item.tab_type === "product_development" ? "Product Development" : "Market Research"}</span>
    </div>
    <h1 class="doc-title">${escapeHtml(item.title)}</h1>
    ${metaLine}
    <div class="doc-body">${sanitizeResearchHtml(bodyHtml, true)}</div>
    ${refsHtml}
  </div>
</body>
</html>`;
}

export async function exportResearchDocAsHtml(params: {
  item: BrandResearchItem;
  html: string;
  references: ResearchReferenceLink[];
}): Promise<void> {
  const embeddedHtml = await inlineDocumentImagesForExport(params.html);
  const fullHtml = buildStandaloneExportDocument({
    item: params.item,
    bodyHtml: embeddedHtml,
    references: params.references,
  });
  const blob = new Blob([fullHtml], { type: "text/html;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slugifyFilename(params.item.title)}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportResearchDocAsWord(params: {
  item: BrandResearchItem;
  html: string;
  references: ResearchReferenceLink[];
}): Promise<void> {
  const embeddedHtml = await inlineDocumentImagesForExport(params.html);
  const fullWordHtml = buildStandaloneExportDocument({
    item: params.item,
    bodyHtml: embeddedHtml,
    references: params.references,
    forWord: true,
  });
  const blob = new Blob(["\uFEFF" + fullWordHtml], {
    type: "application/msword;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slugifyFilename(params.item.title)}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function printResearchDocAsPdf(params: {
  item: BrandResearchItem;
  html: string;
  references: ResearchReferenceLink[];
}): Promise<void> {
  const embeddedHtml = await inlineDocumentImagesForExport(params.html);
  const fullHtml = buildStandaloneExportDocument({
    item: params.item,
    bodyHtml: embeddedHtml,
    references: params.references,
  });

  const printWin = window.open("", "_blank", "width=960,height=800");
  if (!printWin) {
    window.print();
    return;
  }

  printWin.document.open();
  printWin.document.write(fullHtml);
  printWin.document.close();

  const waitForImages = () => {
    const imgs = Array.from(printWin.document.images || []);
    if (imgs.length === 0) {
      printWin.focus();
      printWin.print();
      return;
    }
    Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) return resolve();
            img.onload = () => resolve();
            img.onerror = () => resolve();
            setTimeout(resolve, 4000);
          })
      )
    ).then(() => {
      printWin.focus();
      printWin.print();
    });
  };

  setTimeout(waitForImages, 300);
}
