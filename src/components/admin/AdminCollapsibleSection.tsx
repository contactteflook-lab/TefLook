"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type AdminCollapsibleSectionProps = {
  title: string;
  icon: LucideIcon;
  count?: string;
  tone?: "teal" | "coral" | "ochre";
  className?: string;
  contentClassName?: string;
  children: ReactNode;
} & (
  | { open?: never; onOpenChange?: never }
  | { open: boolean; onOpenChange: (open: boolean) => void }
);

export function AdminCollapsibleSection({
  title,
  icon: Icon,
  count,
  tone = "teal",
  className,
  contentClassName,
  children,
  open,
  onOpenChange,
}: AdminCollapsibleSectionProps) {
  const [localOpen, setLocalOpen] = useState(false);
  const isOpen = open ?? localOpen;
  const panelId = useId();

  return (
    <section className={cn("admin-disclosure", className)} data-tone={tone} data-open={isOpen}>
      <h2>
        <button
          type="button"
          className="admin-disclosure-trigger"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => (onOpenChange ?? setLocalOpen)(!isOpen)}
        >
          <span className="admin-disclosure-icon" aria-hidden="true"><Icon size={18} /></span>
          <span className="admin-disclosure-title">{title}</span>
          {count && <span className="admin-disclosure-count">{count}</span>}
          <span className="admin-disclosure-toggle" aria-hidden="true"><ChevronDown size={16} /></span>
        </button>
      </h2>
      <div id={panelId} className="admin-disclosure-panel" inert={!isOpen}>
        <div className="admin-disclosure-viewport">
          <div className={cn("admin-disclosure-content p-3 sm:p-5", contentClassName)}>{children}</div>
        </div>
      </div>
    </section>
  );
}
