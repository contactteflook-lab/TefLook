import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const panel = "min-w-0 rounded-2xl border border-border bg-card p-4 text-card-foreground md:p-5";
export const inputStyle = "mt-1.5 block min-h-10 w-full min-w-0 rounded-lg border border-border bg-background px-2.5 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const fieldGrid = "grid min-w-0 grid-cols-2 gap-3 sm:gap-4";
export const secondaryButton = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";
export const primaryButton = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

export function SectionTitle({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <h2 className="flex items-center gap-2 text-base font-semibold">
    <Icon aria-hidden="true" size={18} className="shrink-0 text-[var(--admin-accent)]" />
    {children}
  </h2>;
}

export function NumericField({ label, value, onChange, max, step = "0.01" }: {
  label: string;
  value: number | string;
  onChange: (value: string) => void;
  max?: number;
  step?: string;
}) {
  return <label className="block min-w-0 text-xs font-medium text-muted-foreground">
    {label}
    <input
      className={inputStyle}
      type="number"
      inputMode={step === "1" ? "numeric" : "decimal"}
      min={0}
      max={max}
      step={step}
      value={value}
      onChange={(event) => {
        const raw = event.target.value;
        const number = event.target.valueAsNumber;
        if (!Number.isFinite(number)) onChange("");
        else if (number < 0) onChange("0");
        else if (max !== undefined && number > max) onChange(String(max));
        else onChange(raw);
      }}
    />
  </label>;
}

export function Metrics({ rows, className }: {
  rows: { label: string; value: ReactNode; emphasis?: boolean }[];
  className?: string;
}) {
  return <dl className={cn("divide-y divide-border", className)}>
    {rows.map(({ label, value, emphasis }) => (
      <div key={label} className={cn(
        "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-2 py-2.5 text-sm",
        emphasis && "font-semibold",
      )}>
        <dt className={emphasis ? undefined : "text-muted-foreground"}>{label}</dt>
        <dd className="min-w-0 text-right font-semibold tabular-nums">{value}</dd>
      </div>
    ))}
  </dl>;
}

export function MetricCard({ label, value, children, className }: {
  label: string; value: ReactNode; children?: ReactNode; className?: string;
}) {
  return <div className={cn("min-w-0 rounded-xl border border-border bg-background p-3", className)}>
    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
    <dd className="mt-1 break-words text-base font-semibold tabular-nums sm:text-xl">{value}</dd>
    {children && <dd className="mt-1 text-xs text-muted-foreground">{children}</dd>}
  </div>;
}
