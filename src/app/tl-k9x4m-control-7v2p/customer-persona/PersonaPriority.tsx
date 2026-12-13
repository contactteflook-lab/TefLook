"use client";

import { PRIORITY_TIERS, priorityLabel, type PriorityTier } from "@/lib/customer-persona";

export function PriorityBadge({ tier }: { tier: PriorityTier }) {
  return <span className="persona-tier-badge" data-tier={tier}>{tier} · {priorityLabel(tier)}</span>;
}

export function PriorityFilter({ tier, onChange, disabled }: {
  tier: PriorityTier | undefined;
  onChange: (tier: PriorityTier | undefined) => void;
  disabled?: boolean;
}) {
  return (
    <label>Filtrer par priorité
      <select value={tier ?? ""} disabled={disabled}
        onChange={(event) => onChange(PRIORITY_TIERS.find(({ value }) => String(value) === event.target.value)?.value)}>
        <option value="">Toutes les priorités</option>
        {PRIORITY_TIERS.map(({ value, label }) => <option value={value} key={value}>{value} · {label}</option>)}
      </select>
    </label>
  );
}
