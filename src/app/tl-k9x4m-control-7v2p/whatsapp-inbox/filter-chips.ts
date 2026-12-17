export const inboxChipKeys = ["all", "unread", "to_confirm", "confirmed"] as const;
export type InboxChip = (typeof inboxChipKeys)[number];
export type InboxChipColors = Partial<Record<InboxChip, string>>;

export const inboxChips = {
  all: { label: "Toutes", color: "#4B9393" },
  unread: { label: "Non lues", color: "#F67D56" },
  to_confirm: { label: "À confirmer", color: "#D99B00" },
  confirmed: { label: "Confirmées", color: "#16A34A" },
} satisfies Record<InboxChip, { label: string; color: string }>;

export function contrastText(color: string) {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  // Pick the higher WCAG contrast ratio against the solid fill.
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000000" : "#FFFFFF";
}
