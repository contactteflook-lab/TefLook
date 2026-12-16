"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type { Market } from "./market-model";

export type UpdateMarket = (transform: (data: Market) => Market) => void;
export type MarketNotice = (message: string) => void;

export function Action({ children, className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={`market-action ${className}`} {...props}>{children}</button>;
}

export function Outbound({ href, children }: { href: string; children: ReactNode }) {
  return <a className="market-action" href={href} target="_blank" rel="noreferrer">{children}<ExternalLink size={14} aria-hidden /></a>;
}

export function Editor({ label, value, onChange, placeholder, compact = false, maxLength = 40_000 }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; compact?: boolean; maxLength?: number;
}) {
  return (
    <label className="market-field">
      <span>{label}</span>
      {compact
        ? <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={maxLength} />
        : <textarea rows={3} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={maxLength} />}
    </label>
  );
}

export function ReadList({ items }: { items: string[] }) {
  if (!items.length) return <span className="market-muted">—</span>;
  return <ul className="market-list">{items.map((item) => <li key={item}>{item}</li>)}</ul>;
}
