"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileUp,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildFbAdLibraryUrl,
  buildGoogleTrendsUrl,
  buildSemrushKeywordOverviewUrl,
  buildTikTokCreativeCenterUrl,
  splitListInput,
  type HunterTabId,
} from "@/lib/hunter-types";
import { cn } from "@/lib/utils";

interface EditableTextCellProps {
  value: string;
  placeholder?: string;
  disabled?: boolean;
  multiline?: boolean;
  isUrl?: boolean;
  minWidthClass?: string;
  onCommit: (nextValue: string) => void;
}

export function EditableTextCell({
  value,
  placeholder = "—",
  disabled = false,
  multiline = false,
  isUrl = false,
  minWidthClass = "min-w-[140px]",
  onCommit,
}: EditableTextCellProps) {
  const [draft, setDraft] = useState(value ?? "");

  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed !== (value ?? "").trim()) {
      onCommit(trimmed);
    }
  };

  return (
    <div className={cn("flex items-center gap-1", minWidthClass)}>
      {multiline ? (
        <textarea
          value={draft}
          disabled={disabled}
          rows={2}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          className="w-full resize-y rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs text-slate-800 placeholder:text-slate-400 hover:border-slate-300/70 focus:border-teal-500 focus:bg-white focus:outline-none dark:text-slate-100 dark:hover:border-white/20 dark:focus:bg-slate-900"
        />
      ) : (
        <input
          type="text"
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 hover:border-slate-300/70 focus:border-teal-500 focus:bg-white focus:outline-none dark:text-slate-100 dark:hover:border-white/20 dark:focus:bg-slate-900"
        />
      )}
      {isUrl && draft.trim().startsWith("http") && (
        <a
          href={draft.trim()}
          target="_blank"
          rel="noopener noreferrer"
          title="Ouvrir le lien"
          className="shrink-0 rounded-md p-1 text-teal-600 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-500/10"
        >
          <ExternalLink size={13} />
        </a>
      )}
    </div>
  );
}

interface EditableNumberCellProps {
  value: number;
  suffix?: string;
  disabled?: boolean;
  step?: string;
  minWidthClass?: string;
  onCommit: (nextValue: number) => void;
}

export function EditableNumberCell({
  value,
  suffix = "",
  disabled = false,
  step = "1",
  minWidthClass = "min-w-[85px]",
  onCommit,
}: EditableNumberCellProps) {
  const [draft, setDraft] = useState(String(value ?? 0));

  useEffect(() => {
    setDraft(String(value ?? 0));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft);
    const safe = Number.isFinite(parsed) ? parsed : 0;
    if (safe !== Number(value ?? 0)) {
      onCommit(safe);
    }
  };

  return (
    <div className={cn("flex items-center gap-1", minWidthClass)}>
      <input
        type="number"
        step={step}
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-xs font-medium tabular-nums text-slate-800 hover:border-slate-300/70 focus:border-teal-500 focus:bg-white focus:outline-none dark:text-slate-100 dark:hover:border-white/20 dark:focus:bg-slate-900"
      />
      {suffix && (
        <span className="shrink-0 text-[10px] font-semibold text-slate-400">
          {suffix}
        </span>
      )}
    </div>
  );
}

interface EditableArrayCellProps {
  values: string[];
  placeholder?: string;
  disabled?: boolean;
  minWidthClass?: string;
  onCommit: (nextValues: string[]) => void;
}

export function EditableArrayCell({
  values,
  placeholder = "val1; val2",
  disabled = false,
  minWidthClass = "min-w-[180px]",
  onCommit,
}: EditableArrayCellProps) {
  const joined = Array.isArray(values) ? values.join("; ") : "";
  const [draft, setDraft] = useState(joined);

  useEffect(() => {
    setDraft(joined);
  }, [joined]);

  const commit = () => {
    const normalized = splitListInput(draft);
    if (normalized.join("; ") !== joined) {
      onCommit(normalized);
    }
  };

  return (
    <div className={minWidthClass}>
      <textarea
        value={draft}
        disabled={disabled}
        rows={2}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        className="w-full resize-y rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs text-slate-800 placeholder:text-slate-400 hover:border-slate-300/70 focus:border-teal-500 focus:bg-white focus:outline-none dark:text-slate-100 dark:hover:border-white/20 dark:focus:bg-slate-900"
      />
    </div>
  );
}

interface EditableSelectCellProps {
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  pillClassName?: string;
  onCommit: (nextValue: string) => void;
}

export function EditableSelectCell({
  value,
  options,
  disabled = false,
  pillClassName = "",
  onCommit,
}: EditableSelectCellProps) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onCommit(e.target.value)}
      className={cn(
        "rounded-lg border px-2 py-1 text-xs font-semibold outline-none transition",
        pillClassName ||
          "border-slate-200 bg-white text-slate-800 dark:border-white/15 dark:bg-slate-900 dark:text-slate-100"
      )}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

interface HunterTabToolbarProps {
  activeTab: HunterTabId;
  searchTerm: string;
  onSearchChange: (v: string) => void;
  rowCount: number;
  canEdit: boolean;
  onAddRow: () => void;
  onExportCsv: () => void;
  onDownloadTemplate: () => void;
  onImportFile: (file: File) => void;
  extraControls?: React.ReactNode;
}

export function HunterTabToolbar({
  searchTerm,
  onSearchChange,
  rowCount,
  canEdit,
  onAddRow,
  onExportCsv,
  onDownloadTemplate,
  onImportFile,
  extraControls,
}: HunterTabToolbarProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-white/10 dark:bg-white/[0.02]">
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 md:w-auto">
        <div className="relative w-full md:w-auto md:min-w-[220px]">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filtrer ce tableau..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-teal-500 dark:border-white/15 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <span className="rounded-lg bg-slate-200/70 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300">
          {rowCount} ligne{rowCount > 1 ? "s" : ""}
        </span>
        {extraControls}
      </div>

      <div className="admin-page-actions flex flex-wrap items-center gap-2">
        {canEdit && (
          <Button
            type="button"
            size="sm"
            onClick={onAddRow}
            className="h-8 gap-1.5 rounded-xl bg-[#1A3C34] px-3 text-xs text-white hover:bg-[#143029]"
          >
            <Plus size={14} />
            Ajouter ligne
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onDownloadTemplate}
          className="h-8 gap-1.5 rounded-xl px-2.5 text-xs"
          title="Télécharger un modèle CSV UTF-8 prêt pour Excel"
        >
          <FileSpreadsheet size={13} />
          Modèle CSV
        </Button>

        {canEdit && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportFile(file);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              className="h-8 gap-1.5 rounded-xl px-2.5 text-xs"
            >
              <FileUp size={13} />
              Importer CSV/JSON
            </Button>
          </>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onExportCsv}
          className="h-8 gap-1.5 rounded-xl px-2.5 text-xs"
        >
          <Download size={13} />
          Exporter CSV (Excel)
        </Button>
      </div>
    </div>
  );
}

interface RowActionsCellProps {
  keywordOrProduct?: string;
  country?: string;
  nextStageLabel?: string;
  canEdit: boolean;
  busy?: boolean;
  onSendNext?: () => void;
  onDelete: () => void;
}

export function RowActionsCell({
  keywordOrProduct,
  country = "MA",
  nextStageLabel,
  canEdit,
  busy = false,
  onSendNext,
  onDelete,
}: RowActionsCellProps) {
  const kw = (keywordOrProduct || "").trim();

  return (
    <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
      {kw && (
        <div className="flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-slate-50 px-1 py-0.5 dark:border-white/10 dark:bg-white/5">
          <a
            href={buildFbAdLibraryUrl(kw, country)}
            target="_blank"
            rel="noopener noreferrer"
            title={`Facebook Ad Library (${country})`}
            className="rounded px-1.5 py-0.5 text-[10px] font-bold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
          >
            FB
          </a>
          <a
            href={buildTikTokCreativeCenterUrl(kw, country)}
            target="_blank"
            rel="noopener noreferrer"
            title={`TikTok Creative Center (${country})`}
            className="rounded px-1.5 py-0.5 text-[10px] font-bold text-pink-600 hover:bg-pink-50 dark:text-pink-400 dark:hover:bg-pink-500/10"
          >
            TT
          </a>
          <a
            href={buildSemrushKeywordOverviewUrl(kw, country)}
            target="_blank"
            rel="noopener noreferrer"
            title={`Semrush Keyword Overview (${country})`}
            className="rounded px-1.5 py-0.5 text-[10px] font-bold text-orange-600 hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-orange-500/10"
          >
            SR
          </a>
          <a
            href={buildGoogleTrendsUrl(kw, country)}
            target="_blank"
            rel="noopener noreferrer"
            title={`Google Trends (${country})`}
            className="rounded px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
          >
            GT
          </a>
        </div>
      )}

      {canEdit && onSendNext && (
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={onSendNext}
          title={nextStageLabel || "Envoyer à l'étape suivante"}
          className="h-7 gap-1 rounded-lg bg-teal-600 px-2 text-[11px] font-semibold text-white hover:bg-teal-700"
        >
          <span>Étape suiv.</span>
          <ArrowRight size={12} />
        </Button>
      )}

      {canEdit && (
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          title="Supprimer cette ligne"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
        >
          <Trash2 size={13} />
        </button>
      )}
    </div>
  );
}
