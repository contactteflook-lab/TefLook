import type { ReactNode } from "react";

const inlineTokens = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^\s()]+\))/g;
const heading = /^(#{1,6})\s+(.+)$/;
const bullet = /^\s*[-+*]\s+(.+)$/;
const numbered = /^\s*\d+[.)]\s+(.+)$/;
const quote = /^>\s?(.*)$/;
const fence = /^```[\w-]*\s*$/;

function safeLink(href: string) {
  if (/^\/(?![\/\\])[^\\\s]*$/.test(href) || /^#[^\s]+$/.test(href)) return href;
  try {
    const url = new URL(href);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function inline(text: string) {
  return text.split(inlineTokens).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    const linkEnd = part.lastIndexOf("](");
    const label = part.slice(1, linkEnd);
    const href = safeLink(part.slice(linkEnd + 2, -1));
    return href ? <a key={index} href={href}>{label}</a> : label;
  });
}

function beginsBlock(line: string) {
  return !line.trim() || heading.test(line) || bullet.test(line) || numbered.test(line) || quote.test(line) || fence.test(line);
}

// All author text is rendered as React text. Raw HTML never becomes markup.
export function GuideMarkdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let cursor = 0;

  while (cursor < lines.length) {
    const key = cursor;
    const line = lines[cursor++];
    if (!line.trim()) continue;

    const title = heading.exec(line);
    if (title) {
      const Tag = (["h2", "h3", "h4", "h5", "h6"] as const)[Math.min(4, title[1].length - 1)];
      blocks.push(<Tag key={key}>{inline(title[2])}</Tag>);
      continue;
    }

    if (fence.test(line)) {
      const code: string[] = [];
      while (cursor < lines.length && !/^```\s*$/.test(lines[cursor])) code.push(lines[cursor++]);
      if (cursor < lines.length) cursor++;
      blocks.push(<pre key={key}><code>{code.join("\n")}</code></pre>);
      continue;
    }

    const marker = bullet.test(line) ? bullet : numbered.test(line) ? numbered : quote.test(line) ? quote : null;
    if (marker) {
      const items = [marker.exec(line)![1]];
      while (cursor < lines.length) {
        const match = marker.exec(lines[cursor]);
        if (!match) break;
        items.push(match[1]);
        cursor++;
      }
      if (marker === quote) {
        blocks.push(<blockquote key={key}>{inline(items.join("\n"))}</blockquote>);
      } else {
        const List = marker === bullet ? "ul" : "ol";
        blocks.push(<List key={key}>{items.map((item, index) => <li key={index}>{inline(item)}</li>)}</List>);
      }
      continue;
    }

    const paragraph = [line];
    while (cursor < lines.length && !beginsBlock(lines[cursor])) paragraph.push(lines[cursor++]);
    blocks.push(<p key={key}>{inline(paragraph.join("\n"))}</p>);
  }

  return <div className="space-y-4 whitespace-pre-line wrap-anywhere leading-relaxed [&_a]:font-semibold [&_a]:underline [&_blockquote]:border-s-4 [&_blockquote]:border-[#4B9393] [&_blockquote]:ps-4 [&_h2]:text-2xl [&_h3]:text-xl [&_h4]:text-lg [&_:is(h2,h3,h4,h5,h6)]:mt-8 [&_:is(h2,h3,h4,h5,h6)]:font-bold [&_ol]:list-decimal [&_ol]:ps-6 [&_pre]:overflow-x-auto [&_pre]:whitespace-pre [&_ul]:list-disc [&_ul]:ps-6">{blocks}</div>;
}
