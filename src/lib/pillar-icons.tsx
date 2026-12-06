"use client";

import React from "react";
import {
  BookOpen,
  Brain,
  Compass,
  Heart,
  Lightbulb,
  Palette,
  Puzzle,
  ShieldCheck,
  Sparkles,
  Sprout,
  Star,
  Target,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

export interface PillarIconOption {
  name: string;
  label: string;
  Icon: LucideIcon;
}

export const PILLAR_ICON_OPTIONS: PillarIconOption[] = [
  { name: "Target", label: "Maîtrise", Icon: Target },
  { name: "Heart", label: "Émotions", Icon: Heart },
  { name: "Sprout", label: "Autonomie", Icon: Sprout },
  { name: "Puzzle", label: "Logique", Icon: Puzzle },
  { name: "UsersRound", label: "Social", Icon: UsersRound },
  { name: "Palette", label: "Créativité", Icon: Palette },
  { name: "Brain", label: "Esprit", Icon: Brain },
  { name: "Sparkles", label: "Éveil", Icon: Sparkles },
  { name: "Star", label: "Confiance", Icon: Star },
  { name: "Lightbulb", label: "Idées", Icon: Lightbulb },
  { name: "ShieldCheck", label: "Protection", Icon: ShieldCheck },
  { name: "Compass", label: "Repères", Icon: Compass },
  { name: "BookOpen", label: "Savoir", Icon: BookOpen },
];

export const PILLAR_ICON_MAP: Record<string, LucideIcon> = Object.fromEntries(
  PILLAR_ICON_OPTIONS.map((item) => [item.name, item.Icon])
);

export interface PillarBadgeTheme {
  hex: string;
  label: string;
  stripBgStyle: string;
  iconColorHex: string;
}

export const PILLAR_COLOR_PRESETS: PillarBadgeTheme[] = [
  {
    hex: "#4B9393",
    label: "Sarcelle TefLook",
    stripBgStyle: "rgba(75, 147, 147, 0.13)",
    iconColorHex: "#4B9393",
  },
  {
    hex: "#F67D56",
    label: "Corail / Orange",
    stripBgStyle: "rgba(246, 125, 86, 0.13)",
    iconColorHex: "#F67D56",
  },
  {
    hex: "#FCC846",
    label: "Soleil / Doré",
    stripBgStyle: "rgba(252, 200, 70, 0.20)",
    iconColorHex: "#D4920B",
  },
];

export function resolvePillarColorTheme(hex?: string | null): PillarBadgeTheme {
  const normalized = (hex || "#4B9393").trim().toUpperCase();
  const preset = PILLAR_COLOR_PRESETS.find((p) => p.hex.toUpperCase() === normalized);
  if (preset) return preset;

  const clean = /^#[0-9A-F]{6}$/.test(normalized) ? normalized : "#4B9393";
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return {
    hex: clean,
    label: clean,
    stripBgStyle: `rgba(${r}, ${g}, ${b}, 0.14)`,
    iconColorHex: clean,
  };
}

export function getPillarIconComponent(iconName?: string | null): LucideIcon {
  if (iconName && PILLAR_ICON_MAP[iconName]) {
    return PILLAR_ICON_MAP[iconName];
  }
  return Target;
}

export function PillarIconGraphic({
  iconName,
  iconUrl,
  colorHex,
  className = "size-4 sm:size-[18px]",
}: {
  iconName?: string | null;
  iconUrl?: string | null;
  colorHex?: string | null;
  className?: string;
}) {
  const cleanUrl = iconUrl?.trim();
  if (cleanUrl) {
    return (
      <img
        src={cleanUrl}
        alt=""
        className={`${className} object-contain shrink-0`}
      />
    );
  }
  const Icon = getPillarIconComponent(iconName);
  const theme = resolvePillarColorTheme(colorHex);
  return (
    <Icon
      className={`${className} shrink-0 stroke-[2]`}
      style={{ color: theme.iconColorHex }}
      aria-hidden="true"
    />
  );
}
