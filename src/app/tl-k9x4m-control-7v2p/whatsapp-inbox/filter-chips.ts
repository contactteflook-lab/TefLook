export const inboxChipKeys = ["all", "unread", "to_confirm", "confirmed", "reacted"] as const;
export type InboxChip = (typeof inboxChipKeys)[number];
export type InboxChipColors = Partial<Record<InboxChip, string>>;

export const inboxChips = {
  all: { label: "Toutes", ar: "الكل", color: "#2E6F65" },
  unread: { label: "Non lues", ar: "غير مقروءة", color: "#F67D56" },
  to_confirm: { label: "À confirmer", ar: "بانتظار التأكيد", color: "#E7B84B" },
  confirmed: { label: "Confirmées", ar: "المؤكدة", color: "#4C8F8B" },
  reacted: { label: "A réagi", ar: "تفاعلات", color: "#E7B84B" },
} satisfies Record<InboxChip, { label: string; ar: string; color: string }>;

export function contrastText(color: string) {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  // Pick the higher WCAG contrast ratio against the solid fill.
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000000" : "#FFFFFF";
}
