import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { escapeResearchHtml, safeResearchUrl, sanitizeGuideHtml } from "./research-html";

export const GUIDE_HTML_PREFIX = "<!--teflook-guide-html-->";

const heading = /^(#{1,6})\s+(.+)$/;
const bullet = /^\s*[-+*]\s+(.+)$/;
const numbered = /^\s*\d+[.)]\s+(.+)$/;
const quote = /^>\s?(.*)$/;
const fence = /^```[\w-]*\s*$/;
const inlineTokens = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^\s()]+\))/g;

export function guideLink(value: string) {
  const url = safeResearchUrl(value);
  return url && /^(?:\/|#|https:\/\/)/i.test(url) ? url : null;
}

function inline(text: string) {
  return text.split(inlineTokens).map((part, index) => {
    const escape = escapeResearchHtml;
    if (index % 2 === 0) return escape(part);
    if (part.startsWith("`")) return "<code>" + escape(part.slice(1, -1)) + "</code>";
    if (part.startsWith("**")) return "<strong>" + escape(part.slice(2, -2)) + "</strong>";
    if (part.startsWith("*")) return "<em>" + escape(part.slice(1, -1)) + "</em>";
    const end = part.lastIndexOf("](");
    const label = escape(part.slice(1, end));
    const href = safeResearchUrl(part.slice(end + 2, -1));
    if (!href || !/^(?:\/|#|https?:\/\/)/i.test(href)) return label;
    const external = /^https?:\/\//i.test(href);
    return '<a href="' + escape(href) + '"' + (external ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" + label + "</a>";
  }).join("");
}

function beginsBlock(line: string) {
  return !line.trim() || heading.test(line) || bullet.test(line) || numbered.test(line) || quote.test(line) || fence.test(line);
}

function markdownHtml(source: string) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let cursor = 0;
  const wrap = (tag: string, value: string) => "<" + tag + ">" + value + "</" + tag + ">";

  while (cursor < lines.length) {
    const line = lines[cursor++];
    if (!line.trim()) continue;
    const title = heading.exec(line);
    if (title) {
      blocks.push(wrap("h" + Math.min(6, title[1].length + 1), inline(title[2])));
      continue;
    }

    if (fence.test(line)) {
      const code: string[] = [];
      while (cursor < lines.length && !/^```\s*$/.test(lines[cursor])) code.push(lines[cursor++]);
      if (cursor < lines.length) cursor++;
      blocks.push(wrap("pre", wrap("code", escapeResearchHtml(code.join("\n")))));
      continue;
    }

    const marker = [bullet, numbered, quote].find((pattern) => pattern.test(line));
    if (marker) {
      const items = [marker.exec(line)![1]];
      while (cursor < lines.length) {
        const match = marker.exec(lines[cursor]);
        if (!match) break;
        items.push(match[1]);
        cursor++;
      }
      blocks.push(marker === quote
        ? wrap("blockquote", items.map(inline).join("<br>"))
        : wrap(marker === bullet ? "ul" : "ol", items.map((item) => wrap("li", inline(item))).join("")));
      continue;
    }

    const paragraph = [line];
    while (cursor < lines.length && !beginsBlock(lines[cursor])) paragraph.push(lines[cursor++]);
    blocks.push(wrap("p", paragraph.map(inline).join("<br>")));
  }
  return blocks.join("");
}

export function guideBodyHtml(source: string) {
  return source.startsWith(GUIDE_HTML_PREFIX)
    ? sanitizeGuideHtml(source.slice(GUIDE_HTML_PREFIX.length))
    : markdownHtml(source);
}

export function guideBodyText(source: string) {
  function read(node: DefaultTreeAdapterTypes.ChildNode): string {
    if ("value" in node) return node.value;
    if (!("childNodes" in node)) return "";
    const text = node.childNodes.map(read).join("");
    return /^(?:br|p|div|h[1-6]|li|pre|blockquote)$/.test(node.tagName) ? ` ${text} ` : text;
  }
  return parseFragment(guideBodyHtml(source)).childNodes.map(read).join("");
}

export function cleanGuideBody(source: string) {
  if (!source.startsWith(GUIDE_HTML_PREFIX)) return source;
  const html = guideBodyHtml(source);
  return html.replace(/<[^>]*>|&nbsp;/g, "").trim() || html.includes("<img ")
    ? GUIDE_HTML_PREFIX + html
    : "";
}

export function guideReadingMinutes(source: string) {
  const text = guideBodyText(source).replace(/\s+/gu, " ").trim();
  // 1,728 visible characters in the French screen-time guide set the pace at 13.89 s per 100 characters.
  const charactersPerMinute = 1728 / 4;
  return Math.max(1, Math.ceil(Array.from(text).length / charactersPerMinute));
}
