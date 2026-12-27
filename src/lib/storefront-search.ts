export type SearchSuggestion = {
  kind: "product" | "guide";
  href: string;
  title: string;
  titleAr?: string | null;
  image?: string | null;
};

function words(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")
    .replace(/ـ/g, "").replace(/œ/g, "oe").replace(/æ/g, "ae")
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function searchMatcher(query: string, wholeWords = false) {
  const terms = words(query);
  return (...fields: (string | null | undefined)[]) => {
    if (!query.trim()) return true;
    if (!terms.length) return false;
    const tokens = words(fields.join(" "));
    if (!wholeWords) return terms.every((term) => tokens.some((token) => token.includes(term)));
    const indexed = new Set(tokens);
    return terms.every((term) => indexed.has(term));
  };
}
