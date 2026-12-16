import type { MarketScope } from "../../market-model";

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(text: string) {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (_, entity: string) => {
    if (!entity.startsWith("#")) return entities[entity];
    const code = entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\uFFFD";
  });
}

export function parseTrendsRss(xml: string, track: MarketScope["track"], now = Date.now()) {
  const cutoff = now - (track === "24h" ? 1 : 7) * 86_400_000;
  // Tokenize RSS markup so nested news titles and escaped text cannot become trend items.
  const token = /<!--[^]*?-->|<\?[^]*?\?>|<!\[CDATA\[([^]*?)\]\]>|<\/(\w[\w:.-]*)\s*>|<(\w[\w:.-]*)(?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*(\/?)>|([^<]+)/y;
  const elements: string[] = [];
  const keywords: string[] = [];
  let channelFound = false;
  let item = { title: "", pubDate: "" };
  let offset = 0;

  while (offset < xml.length) {
    const match = token.exec(xml);
    if (!match) throw new Error("Flux Google Trends invalide");
    offset = token.lastIndex;
    const [, cdata, close, open, selfClosing, content] = match;
    const path = elements.join("/");

    if (close) {
      if (elements.pop() !== close) throw new Error("Flux Google Trends invalide");
      if (path === "rss/channel/item") {
        const date = Date.parse(item.pubDate.trim());
        const title = item.title.trim();
        if (date >= cutoff && date <= now && title && title.length <= 250) keywords.push(title);
      }
    } else if (open) {
      if (path === "rss" && open === "channel") channelFound = true;
      if (path === "rss/channel" && open === "item") item = { title: "", pubDate: "" };
      if (!selfClosing) elements.push(open);
    } else {
      const value = cdata ?? (content ? decodeXml(content) : "");
      if (path === "rss/channel/item/title") item.title += value;
      if (path === "rss/channel/item/pubDate") item.pubDate += value;
    }
  }
  if (!channelFound || elements.length) throw new Error("Flux Google Trends invalide");
  return keywords;
}

export async function fetchTrendsRss(geo: string, track: MarketScope["track"], signal: AbortSignal) {
  const url = new URL("https://trends.google.com/trending/rss");
  url.searchParams.set("geo", geo);
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(6_000)]) });
  if (!response.ok) throw new Error("Flux Google Trends indisponible");
  return parseTrendsRss(await response.text(), track);
}
