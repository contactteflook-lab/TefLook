import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

const htmlNamespace = "http://www.w3.org/1999/xhtml";
const allowedTags = new Set([
  "a", "b", "blockquote", "br", "code", "del", "div", "em", "figcaption", "figure",
  "font", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li", "mark",
  "ol", "p", "pre", "s", "span", "strike", "strong", "sub", "sup",
  "table", "tbody", "td", "th", "thead", "tr", "u", "ul",
]);
const voidTags = new Set(["br", "hr", "img"]);
const discardContents = new Set(["script", "style", "template", "iframe", "object", "noscript"]);
const guideTags = new Set([
  "a", "b", "blockquote", "br", "code", "div", "em", "h2", "h3", "h4", "h5", "h6", "i",
  "img", "li", "ol", "p", "pre", "strong", "ul",
]);
const allowedStyles = new Set([
  "background", "background-color", "border", "border-color", "border-radius", "border-style",
  "border-width", "color", "direction", "display", "font-family", "font-size", "font-style",
  "font-weight", "height", "line-height", "margin", "margin-bottom", "margin-left", "margin-right",
  "margin-top", "max-width", "padding", "text-align", "text-decoration", "unicode-bidi",
  "vertical-align", "white-space", "width",
]);
const notePath = "M9 18h6m-5 4h4m-5-8a6 6 0 1 1 6 0c-1 .8-1 1.5-1 2h-4c0-.5 0-1.2-1-2Z";
export const researchNoteIcon = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle"><path d="${notePath}"/></svg>`;

export function escapeResearchHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function safeResearchUrl(value: string, image = false, embeddedImage = false): string | null {
  const trimmed = value.trim();
  if (!trimmed || /[\\\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (image && embeddedImage && /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/]+=*$/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (!image && trimmed.startsWith("#")) return trimmed;
  if (!URL.canParse(trimmed)) return null;
  const url = new URL(trimmed);
  if (url.username || url.password) return null;
  if (url.protocol === "http:" || url.protocol === "https:" || (!image && url.protocol === "mailto:")) return trimmed;
  return null;
}

function cleanStyle(style: string) {
  return style.split(";").flatMap((declaration) => {
    const colon = declaration.indexOf(":");
    if (colon < 0) return [];
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim();
    // Permit formatting tokens and color functions. Network URLs and CSS escapes are excluded.
    const tokens = value.replace(/(?:rgba?|hsla?)\([\d.,% /+-]+\)/gi, "color");
    return allowedStyles.has(property) && value && /^[\w\s#.,%'"-]+$/.test(tokens)
      ? [`${property}:${value}`] : [];
  }).join(";");
}

type Node = DefaultTreeAdapterTypes.ChildNode;

const tagAttributes: Record<string, readonly string[]> = {
  a: ["href", "title"], img: ["src", "alt", "title", "width", "height"],
  font: ["color", "face", "size"], ol: ["start", "type"], li: ["value"],
  td: ["colspan", "rowspan"], th: ["colspan", "rowspan", "scope"],
};

function cleanNode(node: Node, embeddedImages: boolean, depth: number, guide = false): string {
  if (depth > 100) return "";
  if ("value" in node) return escapeResearchHtml(node.value);
  if (!("tagName" in node)) return "";
  if (node.namespaceURI !== htmlNamespace) {
    if (guide) return "";
    // Preserve only the editor’s known icon, using its fixed markup.
    if (node.tagName === "svg" && node.childNodes.some((child) =>
      "tagName" in child && child.tagName === "path" && child.attrs.some(({ name, value }) =>
        name === "d" && value === notePath))) return researchNoteIcon;
    return "";
  }
  const tag = node.tagName;
  if (discardContents.has(tag)) return "";
  const children = () => node.childNodes.map((child) => cleanNode(child, embeddedImages, depth + 1, guide)).join("");
  if (!(guide ? guideTags : allowedTags).has(tag)) return children();
  const attrs = new Map<string, string>();
  for (const { name, value, namespace } of node.attrs) {
    if (namespace) continue;
    let cleaned: string | null = null;
    if (guide) {
      if ((tag === "a" && name === "href") || (tag === "img" && name === "src")) {
        cleaned = safeResearchUrl(value, tag === "img");
        if (cleaned && !/^(?:\/|#|https:\/\/)/i.test(cleaned)) cleaned = null;
        if (tag === "img" && cleaned && !/^https:\/\//i.test(cleaned)) cleaned = null;
      } else if (tag === "img" && name === "alt") cleaned = value;
    } else if (name === "style") cleaned = cleanStyle(value);
    else if (name === "dir" && /^(ltr|rtl|auto)$/.test(value)) cleaned = value;
    else if (name === "align" && /^(left|right|center|justify)$/.test(value)) cleaned = value;
    else if (name === "class" && tag === "div" && value.split(/\s+/).includes("teflook-callout")) cleaned = "teflook-callout";
    else if (tagAttributes[tag]?.includes(name)) {
      cleaned = name === "src" || name === "href" ? safeResearchUrl(value, name === "src", embeddedImages) : value;
    }
    if (cleaned !== null) attrs.set(name, cleaned);
  }
  if (tag === "img" && !attrs.has("src")) return "";
  if (tag === "a" && attrs.has("href") && (!guide || /^https:\/\//i.test(attrs.get("href")!))) {
    attrs.set("target", "_blank");
    attrs.set("rel", "noopener noreferrer");
  }
  if (guide && tag === "img") {
    attrs.set("loading", "lazy");
    attrs.set("decoding", "async");
  }
  const attributes = Array.from(attrs, ([name, value]) => ` ${name}="${escapeResearchHtml(value)}"`).join("");
  return voidTags.has(tag) ? `<${tag}${attributes}>` : `<${tag}${attributes}>${children()}</${tag}>`;
}

export function sanitizeResearchHtml(html: string, embeddedImages = false): string {
  return parseFragment(html).childNodes.map((node) => cleanNode(node, embeddedImages, 0)).join("");
}

export function sanitizeGuideHtml(html: string): string {
  return parseFragment(html).childNodes.map((node) => cleanNode(node, false, 0, true)).join("");
}
