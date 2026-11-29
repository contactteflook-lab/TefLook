"use client";

import React from "react";
import { Eye } from "lucide-react";

export function AdminReadOnlyBanner() {
  return (
    <div
      role="status"
      className="flex items-center gap-2.5 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 shadow-2xs"
    >
      <Eye size={15} className="text-amber-700 shrink-0" />
      <span>
        Mode lecture seule (Voir uniquement) — Vous n&apos;avez pas l&apos;autorisation de modifier cette section.
      </span>
    </div>
  );
}
