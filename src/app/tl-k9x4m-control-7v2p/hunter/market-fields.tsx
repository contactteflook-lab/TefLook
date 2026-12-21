"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { ExternalLink, Sparkles } from "lucide-react";
import type { Market } from "./market-model";

export type UpdateMarket = (transform: (data: Market) => Market) => void;
export type MarketNotice = (message: string) => void;
export type AutoFillProps = { autoFill: () => void; autoFillDisabled: boolean };

export function StepHeading({ title, autoFill, autoFillDisabled, children }: AutoFillProps & { title: string; children?: ReactNode }) {
  return <div className="market-heading">
    <h2>{title}</h2>
    <div className="market-actions">
      {children}
      <Action disabled={autoFillDisabled} onClick={autoFill}><Sparkles size={15} aria-hidden /> Auto-remplir cette étape</Action>
    </div>
  </div>;
}

const pageSize = 20;

export function useMarketPage<T>(items: T[], itemLabel = "mots-clés") {
  const [index, setIndex] = useState(0);
  const pages = Math.ceil(items.length / pageSize);
  const page = Math.min(index, Math.max(0, pages - 1));
  return {
    rows: items.slice(page * pageSize, (page + 1) * pageSize),
    reset: () => setIndex(0),
    controls: pages > 1 && <div className="market-actions" aria-label={"Pagination des " + itemLabel} role="group">
      <Action disabled={page === 0} onClick={() => setIndex(page - 1)}>Précédent</Action>
      <span className="market-muted">Page {page + 1}/{pages} · {items.length} {itemLabel}</span>
      <Action disabled={page + 1 === pages} onClick={() => setIndex(page + 1)}>Suivant</Action>
    </div>,
  };
}

export function Action({ children, className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={`market-action ${className}`} {...props}>{children}</button>;
}

export function Outbound({ href, children, onClick }: { href: string; children: ReactNode; onClick?: () => void }) {
  return <a className="market-action" href={href} target="_blank" rel="noreferrer" onClick={onClick}>{children}<ExternalLink size={14} aria-hidden /></a>;
}

export function Editor({ label, value, onChange, placeholder, compact = false, maxLength = 40_000 }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; compact?: boolean; maxLength?: number | null;
}) {
  return (
    <label className="market-field">
      <span>{label}</span>
      {compact
        ? <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={maxLength ?? undefined} />
        : <textarea rows={3} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={maxLength ?? undefined} />}
    </label>
  );
}

export function ReadList({ items }: { items: string[] }) {
  if (!items.length) return <span className="market-muted">—</span>;
  return <ul className="market-list">{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}
