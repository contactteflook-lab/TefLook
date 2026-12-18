import { TEFLOOK_AGE_STAGES, TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import type {
  ProductResearchEntry,
  ResearchEntryStatus,
  ResearchTargetMarket,
} from "@/lib/supabase-research";
import { exportRowsToCsv, type CsvColumnDef } from "@/lib/data-transfer";
import { safeResearchUrl, sanitizeResearchHtml } from "@/lib/research-html";

export const TEFLOOK_PILLAR_OPTIONS = [
  "Discipline & Gestion de soi",
  "Intelligence Émotionnelle",
  "Autonomie & Confiance",
  "Socialisation & Famille",
  "Identité & Spiritualité",
  "Esprit Logique & Créatif",
] as const;

export const RESEARCH_AGE_GROUPS = [
  ...TEFLOOK_AGE_STAGES.map(({ fr }) => fr),
  TEFLOOK_TARGET_AGE.fr,
  "Tous âges",
];

export const RESEARCH_STATUSES: ResearchEntryStatus[] = [
  "Idée",
  "En analyse",
  "Validé",
  "Rejeté",
];

export const RESEARCH_MARKETS: ResearchTargetMarket[] = [
  "MA",
  "FR",
  "MA & FR",
];

export const STATUS_BADGE_MAP: Record<ResearchEntryStatus, string> = {
  Idée: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  "En analyse":
    "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  Validé:
    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  Rejeté:
    "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
};

export const MARKET_BADGE_MAP: Record<ResearchTargetMarket, string> = {
  MA: "bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25",
  FR: "bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25",
  "MA & FR":
    "bg-teal-500/12 text-[#2A7B7B] dark:text-teal-300 border-teal-500/25",
};

export function stripHtmlToPlainExcerpt(html: string | undefined | null): string {
  if (!html) return "";
  return html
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

export function extractHtmlImgUrls(html: string | undefined | null): string[] {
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

export function getEntryThumbnail(entry: ProductResearchEntry): string {
  if (entry.thumbnail_url && !entry.thumbnail_url.startsWith("data:image/")) {
    return entry.thumbnail_url.trim();
  }
  if (Array.isArray(entry.image_urls) && entry.image_urls[0]) {
    return entry.image_urls[0];
  }
  const fromHtml = extractHtmlImgUrls(entry.rich_notes_html);
  return fromHtml[0] || "";
}

export function computeEntryMargin(entry: {
  estimated_cogs_mad?: number;
  target_selling_price_mad?: number;
}) {
  const cogs = Math.max(0, Number(entry.estimated_cogs_mad) || 0);
  const price = Math.max(0, Number(entry.target_selling_price_mad) || 0);
  const marginMad = Math.round((price - cogs) * 100) / 100;
  const marginPct = price > 0 ? Math.round(((price - cogs) / price) * 100) : 0;
  return { cogs, price, marginMad, marginPct };
}

export const RESEARCH_CSV_COLUMNS: CsvColumnDef<ProductResearchEntry>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "product_name", header: "Produit", accessor: (r) => r.product_name },
  {
    key: "target_market",
    header: "Marché",
    accessor: (r) => r.target_market,
  },
  {
    key: "pillar_category",
    header: "Pilier TefLook",
    accessor: (r) => r.pillar_category || "",
  },
  { key: "age_group", header: "Âge", accessor: (r) => r.age_group || "" },
  { key: "status", header: "Statut", accessor: (r) => r.status },
  {
    key: "opportunity_score",
    header: "Score /10",
    accessor: (r) => r.opportunity_score,
  },
  {
    key: "estimated_cogs_mad",
    header: "COGS (MAD)",
    accessor: (r) => r.estimated_cogs_mad ?? 0,
  },
  {
    key: "target_selling_price_mad",
    header: "Prix Vente (MAD)",
    accessor: (r) => r.target_selling_price_mad ?? 0,
  },
  {
    key: "margin_pct",
    header: "Marge Nette (%)",
    accessor: (r) => `${computeEntryMargin(r).marginPct}%`,
  },
  {
    key: "supplier_links",
    header: "Liens Fournisseurs",
    accessor: (r) =>
      (r.supplier_links || []).map((l) => l.url).filter(Boolean).join(" | "),
  },
  {
    key: "competitor_links",
    header: "Liens Concurrents",
    accessor: (r) =>
      (r.competitor_links || []).map((l) => l.url).filter(Boolean).join(" | "),
  },
  {
    key: "ad_library_links",
    header: "Ad Library",
    accessor: (r) =>
      (r.ad_library_links || []).map((l) => l.url).filter(Boolean).join(" | "),
  },
  {
    key: "winning_hooks",
    header: "Winning Hooks",
    accessor: (r) => r.winning_hooks || "",
  },
  {
    key: "customer_pain_points",
    header: "Pain Points Parents",
    accessor: (r) => r.customer_pain_points || "",
  },
  {
    key: "notes",
    header: "Notes",
    accessor: (r) => stripHtmlToPlainExcerpt(r.rich_notes_html),
  },
];

export function exportResearchEntriesCsv(entries: ProductResearchEntry[]) {
  const stamp = new Date().toISOString().slice(0, 10);
  exportRowsToCsv(`teflook-market-research-${stamp}.csv`, RESEARCH_CSV_COLUMNS, entries);
}

export function downloadResearchCsvTemplate() {
  exportRowsToCsv("modele-import-research-teflook.csv", RESEARCH_CSV_COLUMNS, [
    {
      id: "",
      product_name: "Tableau Routine Magnétique Enfant",
      target_market: "MA & FR",
      pillar_category: "Autonomie & Confiance",
      age_group: TEFLOOK_AGE_STAGES[0].fr,
      status: "Idée",
      opportunity_score: 8,
      thumbnail_url: "",
      image_urls: [],
      rich_notes_html: "<p>Forte demande des parents sur TikTok Maroc et France.</p>",
      supplier_links: [{ label: "Atelier Bois", url: "https://alibaba.com" }],
      estimated_cogs_mad: 45,
      target_selling_price_mad: 199,
      competitor_links: [{ label: "Concurrent FR", url: "https://example.com" }],
      ad_library_links: [
        {
          label: "Meta Ad Library",
          url: "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=MA&q=routine%20enfant",
        },
      ],
      winning_hooks: "Fini les cris du matin : votre enfant s'organise seul !",
      customer_pain_points: "Refus de ranger et conflits autour des devoirs / écrans.",
      google_trends_data: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ]);
}

function esc(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "dossier-research-teflook"
  );
}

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

async function inlineDossierImages(html: string): Promise<string> {
  html = sanitizeResearchHtml(html);
  const urls = extractHtmlImgUrls(html);
  if (urls.length === 0) return html;
  const pairs = await Promise.all(
    urls.map(async (u) => ({ orig: u, dataUri: await fetchImageAsDataUri(u) }))
  );
  let out = html;
  for (const p of pairs) {
    if (p.dataUri && p.dataUri !== p.orig) {
      out = out.split(p.orig).join(p.dataUri);
    }
  }
  return out;
}

function buildDossierHtmlDocument(params: {
  entry: ProductResearchEntry;
  bodyHtml: string;
  forWord?: boolean;
}): string {
  const { entry, bodyHtml, forWord } = params;
  const { cogs, price, marginMad, marginPct } = computeEntryMargin(entry);

  const renderLinksList = (
    title: string,
    links: Array<{ label?: string; url: string }>
  ) => {
    const clean = (links || []).filter((l) => l && typeof l.url === "string" && safeResearchUrl(l.url));
    if (clean.length === 0) return "";
    return `<div class="links-card">
      <h4>${esc(title)}</h4>
      <ul>
        ${clean
          .map(
            (l) =>
              `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label || l.url)}</a> <span class="muted">(${esc(l.url)})</span></li>`
          )
          .join("")}
      </ul>
    </div>`;
  };

  const xmlns = forWord
    ? `xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"`
    : "";

  return `<!DOCTYPE html>
<html lang="fr" ${xmlns}>
<head>
  <meta charset="UTF-8" />
  <title>${esc(entry.product_name)} — Dossier TefLook Research Lab</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=Inter:wght@400;500;600;700&family=Playfair+Display:wght@600;700&family=Roboto+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <style>
    body { font-family: 'Inter', sans-serif; color: #111827; background: #fff; margin: 0; padding: 36px 24px; line-height: 1.7; }
    .sheet { max-width: 840px; margin: 0 auto; }
    .brand { display: flex; justify-content: space-between; border-bottom: 2px solid #2A7B7B; padding-bottom: 10px; margin-bottom: 18px; font-size: 12px; font-weight: 700; color: #2A7B7B; text-transform: uppercase; }
    h1.title { font-size: 28px; font-weight: 800; color: #1A3C34; margin: 0 0 14px; }
    .meta { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 16px; background: #F4F7F7; border: 1px solid #D9E5E5; border-radius: 10px; padding: 14px 16px; font-size: 13px; margin-bottom: 20px; }
    .insights { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 22px; }
    .insight-box { background: #FFF8F5; border: 1px solid #FAD3C4; border-radius: 10px; padding: 12px 14px; font-size: 13px; }
    .insight-box h4 { margin: 0 0 6px; color: #D65A32; }
    .doc-body h1 { font-size: 24px; color: #1A3C34; }
    .doc-body h2 { font-size: 20px; color: #2A7B7B; }
    .doc-body img { max-width: 100%; height: auto; border-radius: 10px; margin: 12px 0; display: block; }
    .doc-body a { color: #2A7B7B; text-decoration: underline; }
    .doc-body blockquote { border-left: 4px solid #2A7B7B; background: #F3F8F8; padding: 10px 16px; margin: 12px 0; }
    .links-grid { display: grid; grid-template-columns: 1fr; gap: 12px; margin-top: 26px; border-top: 2px solid #E5E7EB; padding-top: 16px; }
    .links-card h4 { margin: 0 0 6px; color: #1A3C34; }
    .links-card a { color: #2A7B7B; text-decoration: underline; font-weight: 600; }
    .muted { color: #6B7280; font-size: 11px; }
    @media print { body { padding: 0; } .sheet { max-width: 100%; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="brand">
      <span>TefLook Research Lab (Project 2)</span>
      <span>Marché ${esc(entry.target_market)} · Score ${Number(entry.opportunity_score) || 0}/10</span>
    </div>
    <h1 class="title">${esc(entry.product_name)}</h1>
    <div class="meta">
      <div><strong>Pilier :</strong> ${esc(entry.pillar_category || "—")}</div>
      <div><strong>Âge :</strong> ${esc(entry.age_group || "—")}</div>
      <div><strong>Statut :</strong> ${esc(entry.status)}</div>
      <div><strong>COGS estimé :</strong> ${cogs} MAD</div>
      <div><strong>Prix cible :</strong> ${price} MAD</div>
      <div><strong>Marge Nette :</strong> +${marginMad} MAD (${marginPct}%)</div>
    </div>
    ${
      entry.winning_hooks || entry.customer_pain_points
        ? `<div class="insights">
            ${entry.winning_hooks ? `<div class="insight-box"><h4>Winning Hooks</h4><p>${esc(entry.winning_hooks)}</p></div>` : ""}
            ${entry.customer_pain_points ? `<div class="insight-box"><h4>Customer Pain Points</h4><p>${esc(entry.customer_pain_points)}</p></div>` : ""}
          </div>`
        : ""
    }
    <div class="doc-body">${sanitizeResearchHtml(bodyHtml, true) || "<p>Aucune note détaillée.</p>"}</div>
    <div class="links-grid">
      ${renderLinksList("Liens Fournisseurs", entry.supplier_links)}
      ${renderLinksList("Liens Concurrents", entry.competitor_links)}
      ${renderLinksList("Meta & TikTok Ad Library", entry.ad_library_links)}
    </div>
  </div>
</body>
</html>`;
}

export async function exportDossierAsHtml(entry: ProductResearchEntry) {
  const embedded = await inlineDossierImages(entry.rich_notes_html || "");
  const html = buildDossierHtmlDocument({ entry, bodyHtml: embedded });
  const blob = new Blob([html], { type: "text/html;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slugifyName(entry.product_name)}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportDossierAsWord(entry: ProductResearchEntry) {
  const embedded = await inlineDossierImages(entry.rich_notes_html || "");
  const html = buildDossierHtmlDocument({ entry, bodyHtml: embedded, forWord: true });
  const blob = new Blob(["\uFEFF" + html], {
    type: "application/msword;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slugifyName(entry.product_name)}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function printDossierAsPdf(entry: ProductResearchEntry) {
  const embedded = await inlineDossierImages(entry.rich_notes_html || "");
  const html = buildDossierHtmlDocument({ entry, bodyHtml: embedded });
  const win = window.open("", "_blank", "width=980,height=800");
  if (!win) {
    window.print();
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();

  setTimeout(() => {
    const imgs = Array.from(win.document.images || []);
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
      win.focus();
      win.print();
    });
  }, 300);
}
