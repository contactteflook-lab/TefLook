"use client";

import React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  Rocket,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  EditableArrayCell,
  EditableNumberCell,
  EditableSelectCell,
  EditableTextCell,
  RowActionsCell,
} from "@/components/admin/hunter/HunterTablePrimitives";
import { ADMIN_PRODUCTS_PATH, ADMIN_RESEARCH_PATH } from "@/lib/admin-config";
import {
  computeSourcingMargin,
  inferHunterNicheCategory,
  type HunterAdRow,
  type HunterCompetitorRow,
  type HunterElMahdiValidation,
  type HunterFiltrageRow,
  type HunterFinalSourcingRow,
  type HunterKeywordRow,
  type HunterNicheCategory,
  type HunterTabId,
  type HunterTableKey,
} from "@/lib/hunter-types";
import { cn } from "@/lib/utils";

interface HunterStageTablesProps {
  activeTab: HunterTabId;
  canEdit: boolean;
  canCreateDraft: boolean;
  busyRowId: string | null;
  promotedMap: Record<string, string>;
  keywordsRows: HunterKeywordRow[];
  adsRows: HunterAdRow[];
  competitorsRows: HunterCompetitorRow[];
  sourcingRows: HunterFinalSourcingRow[];
  filtrageRows: HunterFiltrageRow[];
  onPatchRow: (
    table: HunterTableKey,
    id: string,
    fields: Record<string, any>
  ) => void;
  onDeleteRow: (table: HunterTableKey, id: string) => void;
  onSendNext: (fromTab: HunterTabId, row: any) => void;
  onPromoteToResearch: (row: HunterFiltrageRow) => void;
}

const TH_CLASS =
  "sticky top-0 z-20 border-b border-border px-3 py-2.5 text-left text-xs";

const THEAD_CLASS = "sticky top-0 z-20";

const TD_CLASS =
  "border-b border-border px-2 py-2 align-top";

function EmptyState({ colSpan, label }: { colSpan: number; label: string }) {
  return (
    <tr role="row">
      <td role="cell"
        colSpan={colSpan}
        className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400"
      >
        {label}
      </td>
    </tr>
  );
}

export function HunterStageTables({
  activeTab,
  canEdit,
  canCreateDraft,
  busyRowId,
  promotedMap,
  keywordsRows,
  adsRows,
  competitorsRows,
  sourcingRows,
  filtrageRows,
  onPatchRow,
  onDeleteRow,
  onSendNext,
  onPromoteToResearch,
}: HunterStageTablesProps) {
  if (activeTab === "trends") {
    return (
      <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
        <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
          <thead role="rowgroup" className={THEAD_CLASS}>
            <tr role="row">
              <th role="columnheader" className={TH_CLASS}>Timeframe</th>
              <th role="columnheader" className={TH_CLASS}>Country</th>
              <th role="columnheader" className={TH_CLASS}>Keyword 24h / 7j</th>
              <th role="columnheader" className={TH_CLASS}>Keyword 1m Research</th>
              <th role="columnheader" className={TH_CLASS}>Keyword After Research</th>
              <th role="columnheader" className={TH_CLASS}>Questions</th>
              <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {keywordsRows.length === 0 ? (
              <EmptyState
                colSpan={7}
                label="Aucune donnée Google Trends. Lancez le Scraper ou cliquez sur « Ajouter ligne »."
              />
            ) : (
              keywordsRows.map((row) => (
                <tr role="row"
                  key={row.id}
                  className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                >
                  <td role="cell" data-label="Timeframe" className={TD_CLASS}>
                    <EditableSelectCell
                      value={row.timeframe}
                      disabled={!canEdit}
                      options={[
                        { value: "24h", label: "24h" },
                        { value: "7j", label: "7j" },
                        { value: "1m", label: "1m" },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { timeframe: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Country" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.country}
                      disabled={!canEdit}
                      minWidthClass="min-w-[65px] max-w-[80px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { country: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword 24h / 7j" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_official}
                      disabled={!canEdit}
                      placeholder="Mot-clé 24h/7j"
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_official: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword 1m Research" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_city}
                      disabled={!canEdit}
                      placeholder="Variante 1m Research"
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_city: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword After Research" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_after_research}
                      disabled={!canEdit}
                      placeholder="Mot-clé retenu"
                      minWidthClass="min-w-[190px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, {
                          keyword_after_research: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Questions" className={TD_CLASS}>
                    <EditableArrayCell
                      values={row.questions}
                      disabled={!canEdit}
                      placeholder="Question 1?; Question 2?"
                      minWidthClass="min-w-[230px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { questions: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Actions" className={cn(TD_CLASS, "border-r-0")}>
                    <RowActionsCell
                      keywordOrProduct={
                        row.keyword_after_research || row.keyword_official
                      }
                      country={row.country}
                      canEdit={canEdit}
                      busy={busyRowId === row.id}
                      nextStageLabel="Envoyer vers Cities Trends (Étape 2)"
                      onSendNext={() => onSendNext("trends", row)}
                      onDelete={() => onDeleteRow("keywords", row.id)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === "cities") {
    return (
      <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
        <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
          <thead role="rowgroup" className={THEAD_CLASS}>
            <tr role="row">
              <th role="columnheader" className={TH_CLASS}>Country</th>
              <th role="columnheader" className={TH_CLASS}>Keyword Officiel</th>
              <th role="columnheader" className={TH_CLASS}>Cities</th>
              <th role="columnheader" className={TH_CLASS}>Keyword Cities</th>
              <th role="columnheader" className={TH_CLASS}>Keyword Cities KEY</th>
              <th role="columnheader" className={TH_CLASS}>Finaly Keyword Cities Key</th>
              <th role="columnheader" className={TH_CLASS}>Noted Product</th>
              <th role="columnheader" className={TH_CLASS}>Filter Keyword</th>
              <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {keywordsRows.length === 0 ? (
              <EmptyState
                colSpan={9}
                label="Aucune donnée Cities Trends. Envoyez un mot-clé depuis l'étape 1 ou lancez le Scraper."
              />
            ) : (
              keywordsRows.map((row) => (
                <tr role="row"
                  key={row.id}
                  className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                >
                  <td role="cell" data-label="Country" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.country}
                      disabled={!canEdit}
                      minWidthClass="min-w-[65px] max-w-[80px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { country: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword Officiel" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_official}
                      disabled={!canEdit}
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_official: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Cities" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.city}
                      disabled={!canEdit}
                      placeholder="Casablanca / Paris"
                      minWidthClass="min-w-[130px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { city: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword Cities" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_city}
                      disabled={!canEdit}
                      placeholder="Mot-clé ville"
                      minWidthClass="min-w-[170px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_city: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword Cities KEY" className={TD_CLASS}>
                    <EditableArrayCell
                      values={row.keyword_variations}
                      disabled={!canEdit}
                      placeholder="key1; key2"
                      minWidthClass="min-w-[190px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_variations: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Finaly Keyword Cities Key" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_after_research}
                      disabled={!canEdit}
                      placeholder="Final keyword city"
                      minWidthClass="min-w-[170px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, {
                          keyword_after_research: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Noted Product" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.noted_product}
                      disabled={!canEdit}
                      placeholder="Produit identifié"
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { noted_product: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Filter Keyword" className={TD_CLASS}>
                    <EditableSelectCell
                      value={row.filter_status || "Pending"}
                      disabled={!canEdit}
                      pillClassName={cn(
                        row.filter_status === "Win"
                          ? "border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : row.filter_status === "Reject"
                          ? "border-rose-500/40 bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                          : "border-amber-500/40 bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                      )}
                      options={[
                        { value: "Win", label: "Win" },
                        { value: "Keep", label: "Keep" },
                        { value: "Pending", label: "Pending" },
                        { value: "Reject", label: "Reject" },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { filter_status: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Actions" className={cn(TD_CLASS, "border-r-0")}>
                    <RowActionsCell
                      keywordOrProduct={
                        row.noted_product || row.keyword_after_research || row.keyword_official
                      }
                      country={row.country}
                      canEdit={canEdit}
                      busy={busyRowId === row.id}
                      nextStageLabel="Envoyer vers Semrush (Étape 3)"
                      onSendNext={() => onSendNext("cities", row)}
                      onDelete={() => onDeleteRow("keywords", row.id)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === "semrush") {
    return (
      <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
        <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
          <thead role="rowgroup" className={THEAD_CLASS}>
            <tr role="row">
              <th role="columnheader" className={TH_CLASS}>Keyword Overview</th>
              <th role="columnheader" className={TH_CLASS}>Country</th>
              <th role="columnheader" className={TH_CLASS}>Volume</th>
              <th role="columnheader" className={TH_CLASS}>Global Volume</th>
              <th role="columnheader" className={TH_CLASS}>Keyword Difficulty %</th>
              <th role="columnheader" className={TH_CLASS}>Keyword Variations</th>
              <th role="columnheader" className={TH_CLASS}>Questions</th>
              <th role="columnheader" className={TH_CLASS}>Keyword Strategy</th>
              <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {keywordsRows.length === 0 ? (
              <EmptyState
                colSpan={9}
                label="Aucun mot-clé Semrush. Lancez le Scraper ou importez un export Semrush CSV."
              />
            ) : (
              keywordsRows.map((row) => (
                <tr role="row"
                  key={row.id}
                  className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                >
                  <td role="cell" data-label="Keyword Overview" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_official}
                      disabled={!canEdit}
                      minWidthClass="min-w-[170px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_official: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Country" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.country}
                      disabled={!canEdit}
                      minWidthClass="min-w-[65px] max-w-[80px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { country: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Volume" className={TD_CLASS}>
                    <EditableNumberCell
                      value={row.search_volume}
                      disabled={!canEdit}
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { search_volume: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Global Volume" className={TD_CLASS}>
                    <EditableNumberCell
                      value={row.global_volume}
                      disabled={!canEdit}
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { global_volume: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword Difficulty %" className={TD_CLASS}>
                    <div className="flex items-center gap-1.5">
                      <EditableNumberCell
                        value={row.keyword_difficulty}
                        suffix="%"
                        disabled={!canEdit}
                        minWidthClass="min-w-[75px]"
                        onCommit={(v) =>
                          onPatchRow("keywords", row.id, {
                            keyword_difficulty: Math.min(100, Math.max(0, v)),
                          })
                        }
                      />
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-bold",
                          row.keyword_difficulty <= 35
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : row.keyword_difficulty <= 65
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                        )}
                      >
                        {row.keyword_difficulty <= 35
                          ? "Facile"
                          : row.keyword_difficulty <= 65
                          ? "Moyen"
                          : "Dur"}
                      </span>
                    </div>
                  </td>
                  <td role="cell" data-label="Keyword Variations" className={TD_CLASS}>
                    <EditableArrayCell
                      values={row.keyword_variations}
                      disabled={!canEdit}
                      minWidthClass="min-w-[200px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_variations: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Questions" className={TD_CLASS}>
                    <EditableArrayCell
                      values={row.questions}
                      disabled={!canEdit}
                      minWidthClass="min-w-[200px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { questions: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword Strategy" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword_strategy}
                      multiline
                      disabled={!canEdit}
                      placeholder="Stratégie SEO / Ads..."
                      minWidthClass="min-w-[210px]"
                      onCommit={(v) =>
                        onPatchRow("keywords", row.id, { keyword_strategy: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Actions" className={cn(TD_CLASS, "border-r-0")}>
                    <RowActionsCell
                      keywordOrProduct={row.keyword_official}
                      country={row.country}
                      canEdit={canEdit}
                      busy={busyRowId === row.id}
                      nextStageLabel="Envoyer vers TikTok Top Ads (Étape 4)"
                      onSendNext={() => onSendNext("semrush", row)}
                      onDelete={() => onDeleteRow("keywords", row.id)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === "tiktok") {
    return (
      <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
        <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
          <thead role="rowgroup" className={THEAD_CLASS}>
            <tr role="row">
              <th role="columnheader" className={TH_CLASS}>Type</th>
              <th role="columnheader" className={TH_CLASS}>Period</th>
              <th role="columnheader" className={TH_CLASS}>Region</th>
              <th role="columnheader" className={TH_CLASS}>Keyword</th>
              <th role="columnheader" className={TH_CLASS}>Objective</th>
              <th role="columnheader" className={TH_CLASS}>Days</th>
              <th role="columnheader" className={TH_CLASS}>Ad Format</th>
              <th role="columnheader" className={TH_CLASS}>Likes</th>
              <th role="columnheader" className={TH_CLASS}>Shares</th>
              <th role="columnheader" className={TH_CLASS}>Impressions</th>
              <th role="columnheader" className={TH_CLASS}>6s View Rate</th>
              <th role="columnheader" className={TH_CLASS}>Rank %</th>
              <th role="columnheader" className={TH_CLASS}>CTR</th>
              <th role="columnheader" className={TH_CLASS}>Cost</th>
              <th role="columnheader" className={TH_CLASS}>AD Text</th>
              <th role="columnheader" className={TH_CLASS}>Brand / Store</th>
              <th role="columnheader" className={TH_CLASS}>Product Name</th>
              <th role="columnheader" className={TH_CLASS}>Link AD</th>
              <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {adsRows.length === 0 ? (
              <EmptyState
                colSpan={19}
                label="Aucune pub TikTok enregistrée. Utilisez le Scraper ou les liens 1-clic TikTok Creative Center."
              />
            ) : (
              adsRows.map((row) => (
                <tr role="row"
                  key={row.id}
                  className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                >
                  <td role="cell" data-label="Type" className={TD_CLASS}>
                    <EditableSelectCell
                      value={row.platform}
                      disabled={!canEdit}
                      options={[
                        { value: "TikTok Ads", label: "Top Ads 24h/7j" },
                        { value: "TikTok Product", label: "Top Product" },
                        { value: "TikTok Keyword", label: "TikTok Keyword" },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { platform: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Period" className={TD_CLASS}>
                    <EditableSelectCell
                      value={row.timeframe}
                      disabled={!canEdit}
                      options={[
                        { value: "24h", label: "24h" },
                        { value: "7j", label: "7j" },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { timeframe: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Region" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.region}
                      disabled={!canEdit}
                      minWidthClass="min-w-[65px] max-w-[80px]"
                      onCommit={(v) => onPatchRow("ads", row.id, { region: v })}
                    />
                  </td>
                  <td role="cell" data-label="Keyword" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { keyword: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Objective" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.objective}
                      disabled={!canEdit}
                      minWidthClass="min-w-[110px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { objective: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Days" className={TD_CLASS}>
                    <EditableNumberCell
                      value={row.days_running}
                      suffix="j"
                      disabled={!canEdit}
                      minWidthClass="min-w-[75px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { days_running: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Ad Format" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.ad_format}
                      disabled={!canEdit}
                      minWidthClass="min-w-[120px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { ad_format: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Likes" className={TD_CLASS}>
                    <EditableNumberCell
                      value={row.likes}
                      disabled={!canEdit}
                      minWidthClass="min-w-[80px]"
                      onCommit={(v) => onPatchRow("ads", row.id, { likes: v })}
                    />
                  </td>
                  <td role="cell" data-label="Shares" className={TD_CLASS}>
                    <EditableNumberCell
                      value={row.shares}
                      disabled={!canEdit}
                      minWidthClass="min-w-[80px]"
                      onCommit={(v) => onPatchRow("ads", row.id, { shares: v })}
                    />
                  </td>
                  <td role="cell" data-label="Impressions" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.impressions}
                      disabled={!canEdit}
                      minWidthClass="min-w-[95px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { impressions: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="6s View Rate" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.six_sec_view_rate}
                      disabled={!canEdit}
                      minWidthClass="min-w-[85px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { six_sec_view_rate: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Rank %" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.rank_percent}
                      disabled={!canEdit}
                      minWidthClass="min-w-[85px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { rank_percent: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="CTR" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.ctr}
                      disabled={!canEdit}
                      minWidthClass="min-w-[75px]"
                      onCommit={(v) => onPatchRow("ads", row.id, { ctr: v })}
                    />
                  </td>
                  <td role="cell" data-label="Cost" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.cpc_cost}
                      disabled={!canEdit}
                      minWidthClass="min-w-[80px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { cpc_cost: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="AD Text" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.ad_text}
                      multiline
                      disabled={!canEdit}
                      minWidthClass="min-w-[220px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { ad_text: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Brand / Store" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.brand_name || row.store_name}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, {
                          brand_name: v,
                          store_name: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Product Name" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.product_name}
                      disabled={!canEdit}
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { product_name: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Link AD" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.ad_link}
                      isUrl
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { ad_link: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Actions" className={cn(TD_CLASS, "border-r-0")}>
                    <RowActionsCell
                      keywordOrProduct={row.keyword || row.product_name}
                      country={row.region}
                      canEdit={canEdit}
                      busy={busyRowId === row.id}
                      nextStageLabel="Envoyer vers Facebook Library (Étape 5)"
                      onSendNext={() => onSendNext("tiktok", row)}
                      onDelete={() => onDeleteRow("ads", row.id)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === "facebook") {
    return (
      <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
        <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
          <thead role="rowgroup" className={THEAD_CLASS}>
            <tr role="row">
              <th role="columnheader" className={TH_CLASS}>Segment</th>
              <th role="columnheader" className={TH_CLASS}>Keyword</th>
              <th role="columnheader" className={TH_CLASS}>Region</th>
              <th role="columnheader" className={TH_CLASS}>Store Name</th>
              <th role="columnheader" className={TH_CLASS}>FB Page</th>
              <th role="columnheader" className={TH_CLASS}>LP Link</th>
              <th role="columnheader" className={TH_CLASS}>Product Name</th>
              <th role="columnheader" className={TH_CLASS}>Product Image</th>
              <th role="columnheader" className={TH_CLASS}>Link AD</th>
              <th role="columnheader" className={TH_CLASS}>Duplication N°</th>
              <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {adsRows.length === 0 ? (
              <EmptyState
                colSpan={11}
                label="Aucune pub Facebook Library / 4 Win Countries enregistrée."
              />
            ) : (
              adsRows.map((row) => (
                <tr role="row"
                  key={row.id}
                  className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                >
                  <td role="cell" data-label="Segment" className={TD_CLASS}>
                    <EditableSelectCell
                      value={row.platform}
                      disabled={!canEdit}
                      options={[
                        {
                          value: "Facebook Library",
                          label: "Facebook Library",
                        },
                        {
                          value: "4 Win Countries",
                          label: "4 Win Countries",
                        },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { platform: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Keyword" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.keyword}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { keyword: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Region" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.region}
                      disabled={!canEdit}
                      minWidthClass="min-w-[65px] max-w-[80px]"
                      onCommit={(v) => onPatchRow("ads", row.id, { region: v })}
                    />
                  </td>
                  <td role="cell" data-label="Store Name" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.store_name}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { store_name: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="FB Page" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.fb_page}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { fb_page: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="LP Link" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.product_page_link}
                      isUrl
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { product_page_link: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Product Name" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.product_name}
                      disabled={!canEdit}
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { product_name: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Product Image" className={TD_CLASS}>
                    <div className="flex items-center gap-2 min-w-[190px]">
                      {row.product_image_url ? (
                        <img
                          src={row.product_image_url}
                          alt={row.product_name || "Produit"}
                          className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-white/10"
                        />
                      ) : null}
                      <EditableTextCell
                        value={row.product_image_url}
                        isUrl
                        disabled={!canEdit}
                        placeholder="https://...image"
                        minWidthClass="min-w-[130px]"
                        onCommit={(v) =>
                          onPatchRow("ads", row.id, { product_image_url: v })
                        }
                      />
                    </div>
                  </td>
                  <td role="cell" data-label="Link AD" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.ad_link}
                      isUrl
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { ad_link: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Duplication N°" className={TD_CLASS}>
                    <EditableNumberCell
                      value={row.duplication_count}
                      suffix="ads"
                      disabled={!canEdit}
                      minWidthClass="min-w-[85px]"
                      onCommit={(v) =>
                        onPatchRow("ads", row.id, { duplication_count: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Actions" className={cn(TD_CLASS, "border-r-0")}>
                    <RowActionsCell
                      keywordOrProduct={row.keyword || row.product_name}
                      country={row.region}
                      canEdit={canEdit}
                      busy={busyRowId === row.id}
                      nextStageLabel="Envoyer vers Competitors (Étape 6)"
                      onSendNext={() => onSendNext("facebook", row)}
                      onDelete={() => onDeleteRow("ads", row.id)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === "competitors") {
    return (
      <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
        <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
          <thead role="rowgroup" className={THEAD_CLASS}>
            <tr role="row">
              <th role="columnheader" className={TH_CLASS}>Competitor</th>
              <th role="columnheader" className={TH_CLASS}>Niche</th>
              <th role="columnheader" className={TH_CLASS}>Website URL</th>
              <th role="columnheader" className={TH_CLASS}>Product Categories</th>
              <th role="columnheader" className={TH_CLASS}>Product Name</th>
              <th role="columnheader" className={TH_CLASS}>Pricing</th>
              <th role="columnheader" className={TH_CLASS}>Customer Reviews</th>
              <th role="columnheader" className={TH_CLASS}>Ratings</th>
              <th role="columnheader" className={TH_CLASS}>Social Media</th>
              <th role="columnheader" className={TH_CLASS}>Shipping Policies</th>
              <th role="columnheader" className={TH_CLASS}>Promo Strategies</th>
              <th role="columnheader" className={TH_CLASS}>Hashtag</th>
              <th role="columnheader" className={TH_CLASS}>Primary / Official Keywords</th>
              <th role="columnheader" className={TH_CLASS}>Creative Approach</th>
              <th role="columnheader" className={TH_CLASS}>Sales Countries</th>
              <th role="columnheader" className={TH_CLASS}>Campaign Goal</th>
              <th role="columnheader" className={TH_CLASS}>Similar Products A / B / C / D</th>
              <th role="columnheader" className={TH_CLASS}>Reviews for USP</th>
              <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {competitorsRows.length === 0 ? (
              <EmptyState
                colSpan={19}
                label="Aucun concurrent analysé. Envoyez une fiche depuis Facebook Library ou lancez le Scraper."
              />
            ) : (
              competitorsRows.map((row) => {
                const nicheCat = inferHunterNicheCategory(row);
                return (
                <tr role="row"
                  key={row.id}
                  className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                >
                  <td role="cell" data-label="Competitor" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.competitor_name}
                      disabled={!canEdit}
                      minWidthClass="min-w-[150px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          competitor_name: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Niche" className={TD_CLASS}>
                    <EditableSelectCell
                      value={nicheCat}
                      disabled={!canEdit}
                      pillClassName={cn(
                        nicheCat === "TefLook"
                          ? "border-teal-500/40 bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"
                          : "border-orange-500/40 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                      )}
                      options={[
                        { value: "TefLook", label: "TefLook" },
                        {
                          value: "Autres Niches E-commerce",
                          label: "Autres Niches E-commerce",
                        },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          niche_category: v as HunterNicheCategory,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Website URL" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.website_url}
                      isUrl
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, { website_url: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Product Categories" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.product_categories}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          product_categories: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Product Name" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.product_name}
                      disabled={!canEdit}
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, { product_name: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Pricing" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.pricing}
                      disabled={!canEdit}
                      minWidthClass="min-w-[110px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, { pricing: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Customer Reviews" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.customer_reviews}
                      multiline
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          customer_reviews: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Ratings" className={TD_CLASS}>
                    <EditableNumberCell
                      value={Number(row.ratings || 0)}
                      step="0.1"
                      suffix="/5"
                      disabled={!canEdit}
                      minWidthClass="min-w-[85px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, { ratings: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Social Media" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.social_media_presence}
                      disabled={!canEdit}
                      minWidthClass="min-w-[150px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          social_media_presence: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Shipping Policies" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.shipping_policies}
                      disabled={!canEdit}
                      minWidthClass="min-w-[150px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          shipping_policies: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Promo Strategies" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.promotional_strategies}
                      disabled={!canEdit}
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          promotional_strategies: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Hashtag" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.hashtags}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, { hashtags: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Primary / Official Keywords" className={TD_CLASS}>
                    <div className="space-y-1 min-w-[180px]">
                      <EditableTextCell
                        value={row.primary_keywords}
                        disabled={!canEdit}
                        placeholder="Primary keyword"
                        minWidthClass="min-w-[170px]"
                        onCommit={(v) =>
                          onPatchRow("competitors", row.id, {
                            primary_keywords: v,
                          })
                        }
                      />
                      <EditableTextCell
                        value={row.official_keywords}
                        disabled={!canEdit}
                        placeholder="Official keyword"
                        minWidthClass="min-w-[170px]"
                        onCommit={(v) =>
                          onPatchRow("competitors", row.id, {
                            official_keywords: v,
                          })
                        }
                      />
                    </div>
                  </td>
                  <td role="cell" data-label="Creative Approach" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.creative_approach}
                      multiline
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          creative_approach: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Sales Countries" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.sales_countries}
                      disabled={!canEdit}
                      minWidthClass="min-w-[100px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          sales_countries: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Campaign Goal" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.campaign_goal}
                      disabled={!canEdit}
                      minWidthClass="min-w-[130px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, { campaign_goal: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Similar Products A / B / C / D" className={TD_CLASS}>
                    <div className="grid grid-cols-2 gap-1 min-w-[260px]">
                      <EditableTextCell
                        value={row.similar_product_a}
                        disabled={!canEdit}
                        placeholder="Similar A"
                        minWidthClass="min-w-[120px]"
                        onCommit={(v) =>
                          onPatchRow("competitors", row.id, {
                            similar_product_a: v,
                          })
                        }
                      />
                      <EditableTextCell
                        value={row.similar_product_b}
                        disabled={!canEdit}
                        placeholder="Similar B"
                        minWidthClass="min-w-[120px]"
                        onCommit={(v) =>
                          onPatchRow("competitors", row.id, {
                            similar_product_b: v,
                          })
                        }
                      />
                      <EditableTextCell
                        value={row.similar_product_c}
                        disabled={!canEdit}
                        placeholder="Similar C"
                        minWidthClass="min-w-[120px]"
                        onCommit={(v) =>
                          onPatchRow("competitors", row.id, {
                            similar_product_c: v,
                          })
                        }
                      />
                      <EditableTextCell
                        value={row.similar_product_d}
                        disabled={!canEdit}
                        placeholder="Similar D"
                        minWidthClass="min-w-[120px]"
                        onCommit={(v) =>
                          onPatchRow("competitors", row.id, {
                            similar_product_d: v,
                          })
                        }
                      />
                    </div>
                  </td>
                  <td role="cell" data-label="Reviews for USP" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.reviews_for_usp}
                      multiline
                      disabled={!canEdit}
                      placeholder="USP extrait des avis..."
                      minWidthClass="min-w-[200px]"
                      onCommit={(v) =>
                        onPatchRow("competitors", row.id, {
                          reviews_for_usp: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Actions" className={cn(TD_CLASS, "border-r-0")}>
                    <RowActionsCell
                      keywordOrProduct={
                        row.product_name || row.primary_keywords
                      }
                      country={row.sales_countries?.split(",")[0] || "MA"}
                      canEdit={canEdit}
                      busy={busyRowId === row.id}
                      nextStageLabel="Envoyer vers Finaly Sourcing A/B/C/D (Étape 7)"
                      onSendNext={() => onSendNext("competitors", row)}
                      onDelete={() => onDeleteRow("competitors", row.id)}
                    />
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === "sourcing") {
    return (
      <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
        <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
          <thead role="rowgroup" className={THEAD_CLASS}>
            <tr role="row">
              <th role="columnheader" className={TH_CLASS}>Noted Product</th>
              <th role="columnheader" className={TH_CLASS}>Niche</th>
              <th role="columnheader" className={TH_CLASS}>Source of Product</th>
              <th role="columnheader" className={TH_CLASS}>Old Product Name & Picture</th>
              <th role="columnheader" className={TH_CLASS}>Option A (Produit / Coût / Vente / Marge / Fournisseur)</th>
              <th role="columnheader" className={TH_CLASS}>Option B (Produit / Coût / Vente / Marge / Fournisseur)</th>
              <th role="columnheader" className={TH_CLASS}>Option C (Produit / Coût / Vente / Marge / Fournisseur)</th>
              <th role="columnheader" className={TH_CLASS}>Option D (Produit / Coût / Vente / Marge / Fournisseur)</th>
              <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {sourcingRows.length === 0 ? (
              <EmptyState
                colSpan={9}
                label="Aucune fiche Sourcing A/B/C/D. Envoyez un produit depuis Competitors ou ajoutez une ligne."
              />
            ) : (
              sourcingRows.map((row) => {
                const nicheCat = inferHunterNicheCategory(row);
                const slots = [
                  {
                    key: "A",
                    nameField: "similar_product_a",
                    costField: "cost_a",
                    sellField: "price_selling_a",
                    suppField: "supplier_a",
                    name: row.similar_product_a,
                    cost: Number(row.cost_a || 0),
                    sell: Number(row.price_selling_a || 0),
                    supp: row.supplier_a,
                  },
                  {
                    key: "B",
                    nameField: "similar_product_b",
                    costField: "cost_b",
                    sellField: "price_selling_b",
                    suppField: "supplier_b",
                    name: row.similar_product_b,
                    cost: Number(row.cost_b || 0),
                    sell: Number(row.price_selling_b || 0),
                    supp: row.supplier_b,
                  },
                  {
                    key: "C",
                    nameField: "similar_product_c",
                    costField: "cost_c",
                    sellField: "price_selling_c",
                    suppField: "supplier_c",
                    name: row.similar_product_c,
                    cost: Number(row.cost_c || 0),
                    sell: Number(row.price_selling_c || 0),
                    supp: row.supplier_c,
                  },
                  {
                    key: "D",
                    nameField: "similar_product_d",
                    costField: "cost_d",
                    sellField: "price_selling_d",
                    suppField: "supplier_d",
                    name: row.similar_product_d,
                    cost: Number(row.cost_d || 0),
                    sell: Number(row.price_selling_d || 0),
                    supp: row.supplier_d,
                  },
                ];

                return (
                  <tr role="row"
                    key={row.id}
                    className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                  >
                    <td role="cell" data-label="Noted Product" className={TD_CLASS}>
                      <EditableTextCell
                        value={row.noted_product}
                        disabled={!canEdit}
                        minWidthClass="min-w-[160px]"
                        onCommit={(v) =>
                          onPatchRow("sourcing", row.id, { noted_product: v })
                        }
                      />
                    </td>
                    <td role="cell" data-label="Niche" className={TD_CLASS}>
                      <EditableSelectCell
                        value={nicheCat}
                        disabled={!canEdit}
                        pillClassName={cn(
                          nicheCat === "TefLook"
                            ? "border-teal-500/40 bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"
                            : "border-orange-500/40 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                        )}
                        options={[
                          { value: "TefLook", label: "TefLook" },
                          {
                            value: "Autres Niches E-commerce",
                            label: "Autres Niches E-commerce",
                          },
                        ]}
                        onCommit={(v) =>
                          onPatchRow("sourcing", row.id, {
                            niche_category: v as HunterNicheCategory,
                          })
                        }
                      />
                    </td>
                    <td role="cell" data-label="Source of Product" className={TD_CLASS}>
                      <EditableTextCell
                        value={row.source_of_product}
                        disabled={!canEdit}
                        minWidthClass="min-w-[140px]"
                        onCommit={(v) =>
                          onPatchRow("sourcing", row.id, {
                            source_of_product: v,
                          })
                        }
                      />
                    </td>
                    <td role="cell" data-label="Old Product Name & Picture" className={TD_CLASS}>
                      <div className="space-y-1.5 min-w-[200px]">
                        <EditableTextCell
                          value={row.old_product_name}
                          disabled={!canEdit}
                          placeholder="Old Product Name"
                          minWidthClass="min-w-[190px]"
                          onCommit={(v) =>
                            onPatchRow("sourcing", row.id, {
                              old_product_name: v,
                            })
                          }
                        />
                        <div className="flex items-center gap-2">
                          {row.old_product_picture_url ? (
                            <img
                              src={row.old_product_picture_url}
                              alt={row.old_product_name || "Old product"}
                              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-white/10"
                            />
                          ) : null}
                          <EditableTextCell
                            value={row.old_product_picture_url}
                            isUrl
                            disabled={!canEdit}
                            placeholder="URL photo..."
                            minWidthClass="min-w-[140px]"
                            onCommit={(v) =>
                              onPatchRow("sourcing", row.id, {
                                old_product_picture_url: v,
                              })
                            }
                          />
                        </div>
                      </div>
                    </td>

                    {slots.map((slot) => {
                      const { profit, marginPct } = computeSourcingMargin(
                        slot.cost,
                        slot.sell
                      );
                      return (
                        <td role="cell" data-label={"Option " + slot.key} key={slot.key} className={TD_CLASS}>
                          <div className="space-y-1.5 min-w-[220px] rounded-xl border border-slate-200/70 bg-slate-50/70 p-2 dark:border-white/10 dark:bg-white/[0.02]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase text-slate-500">
                                Similar {slot.key}
                              </span>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                  marginPct >= 60
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : marginPct >= 35
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : "bg-slate-200/80 text-slate-600 dark:bg-white/10 dark:text-slate-300"
                                )}
                              >
                                Marge {profit} ({marginPct}%)
                              </span>
                            </div>
                            <EditableTextCell
                              value={slot.name}
                              disabled={!canEdit}
                              placeholder={`Produit ${slot.key}`}
                              minWidthClass="min-w-[190px]"
                              onCommit={(v) =>
                                onPatchRow("sourcing", row.id, {
                                  [slot.nameField]: v,
                                })
                              }
                            />
                            <div className="grid grid-cols-2 gap-1">
                              <div>
                                <span className="block px-2 text-[10px] text-slate-400">
                                  Coût {slot.key}
                                </span>
                                <EditableNumberCell
                                  value={slot.cost}
                                  step="0.5"
                                  disabled={!canEdit}
                                  minWidthClass="min-w-[80px]"
                                  onCommit={(v) =>
                                    onPatchRow("sourcing", row.id, {
                                      [slot.costField]: v,
                                    })
                                  }
                                />
                              </div>
                              <div>
                                <span className="block px-2 text-[10px] text-slate-400">
                                  Vente {slot.key}
                                </span>
                                <EditableNumberCell
                                  value={slot.sell}
                                  step="1"
                                  disabled={!canEdit}
                                  minWidthClass="min-w-[80px]"
                                  onCommit={(v) =>
                                    onPatchRow("sourcing", row.id, {
                                      [slot.sellField]: v,
                                    })
                                  }
                                />
                              </div>
                            </div>
                            <EditableTextCell
                              value={slot.supp}
                              isUrl
                              disabled={!canEdit}
                              placeholder={`Supplier ${slot.key} URL / Nom`}
                              minWidthClass="min-w-[190px]"
                              onCommit={(v) =>
                                onPatchRow("sourcing", row.id, {
                                  [slot.suppField]: v,
                                })
                              }
                            />
                          </div>
                        </td>
                      );
                    })}

                    <td role="cell" data-label="Actions" className={cn(TD_CLASS, "border-r-0")}>
                      <RowActionsCell
                        keywordOrProduct={
                          row.noted_product || row.old_product_name
                        }
                        canEdit={canEdit}
                        busy={busyRowId === row.id}
                        nextStageLabel="Envoyer vers Filtrage Système (Étape 8)"
                        onSendNext={() => onSendNext("sourcing", row)}
                        onDelete={() => onDeleteRow("sourcing", row.id)}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    );
  }

  // Tab 8: Filtrage Système
  return (
    <div className="admin-scroll-region md:max-h-[68vh]" role="region" aria-label="Tableau Product Hunter" tabIndex={0}>
      <table role="table" className="admin-responsive-table admin-hunter-table w-full border-collapse text-xs">
        <thead role="rowgroup" className={THEAD_CLASS}>
          <tr role="row">
            <th role="columnheader" className={TH_CLASS}>Product Name</th>
            <th role="columnheader" className={TH_CLASS}>Niche</th>
            <th role="columnheader" className={TH_CLASS}>Product Image</th>
            <th role="columnheader" className={TH_CLASS}>Alibaba Link</th>
            <th role="columnheader" className={TH_CLASS}>Cost Est.</th>
            <th role="columnheader" className={TH_CLASS}>4 Angles Validation</th>
            <th role="columnheader" className={TH_CLASS}>Niches Validation</th>
            <th role="columnheader" className={TH_CLASS}>ElMahdi Validation</th>
            <th role="columnheader" className={TH_CLASS}>Benefit of Product</th>
            <th role="columnheader" className={TH_CLASS}>Market Analysis</th>
            <th role="columnheader" className={TH_CLASS}>Occasion</th>
            <th role="columnheader" className={TH_CLASS}>Still Time Before Occasion</th>
            <th role="columnheader" className={TH_CLASS}>Amazon/Noon/Jumia Rate</th>
            <th role="columnheader" className={TH_CLASS}>Logistics</th>
            <th role="columnheader" className={TH_CLASS}>Buying Power</th>
            <th role="columnheader" className={TH_CLASS}>Competition Saturation</th>
            <th role="columnheader" className={TH_CLASS}>Competitors Links</th>
            <th role="columnheader" className={TH_CLASS}>Product Audience Volume</th>
            <th role="columnheader" className={TH_CLASS}>Result</th>
            <th role="columnheader" className={TH_CLASS}>Test Case</th>
            <th role="columnheader" className={cn(TH_CLASS, "text-right border-r-0")}>Actions & Promotion</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {filtrageRows.length === 0 ? (
            <EmptyState
              colSpan={21}
              label="Aucun produit dans Filtrage Système. Envoyez un sourcing depuis l'étape 7 ou lancez le Scraper."
            />
          ) : (
            filtrageRows.map((row) => {
              const nicheCat = inferHunterNicheCategory(row);
              const promotedEntryId = promotedMap[row.id];
              const isApproved = row.elmahdi_validation === "Approved";
              return (
                <tr role="row"
                  key={row.id}
                  className="hover:bg-teal-50/30 dark:hover:bg-white/[0.02]"
                >
                  <td role="cell" data-label="Product Name" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.product_name}
                      disabled={!canEdit}
                      minWidthClass="min-w-[170px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { product_name: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Niche" className={TD_CLASS}>
                    <EditableSelectCell
                      value={nicheCat}
                      disabled={!canEdit}
                      pillClassName={cn(
                        nicheCat === "TefLook"
                          ? "border-teal-500/40 bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"
                          : "border-orange-500/40 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                      )}
                      options={[
                        { value: "TefLook", label: "TefLook" },
                        {
                          value: "Autres Niches E-commerce",
                          label: "Autres Niches E-commerce",
                        },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          niche_category: v as HunterNicheCategory,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Product Image" className={TD_CLASS}>
                    <div className="flex items-center gap-2 min-w-[190px]">
                      {row.product_image_url ? (
                        <img
                          src={row.product_image_url}
                          alt={row.product_name || "Produit"}
                          className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-white/10"
                        />
                      ) : null}
                      <EditableTextCell
                        value={row.product_image_url}
                        isUrl
                        disabled={!canEdit}
                        placeholder="URL image..."
                        minWidthClass="min-w-[130px]"
                        onCommit={(v) =>
                          onPatchRow("filtrage", row.id, {
                            product_image_url: v,
                          })
                        }
                      />
                    </div>
                  </td>
                  <td role="cell" data-label="Alibaba Link" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.alibaba_link}
                      isUrl
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { alibaba_link: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Cost Est." className={TD_CLASS}>
                    <EditableNumberCell
                      value={Number(row.product_cost_estimation || 0)}
                      step="0.5"
                      suffix="MAD"
                      disabled={!canEdit}
                      minWidthClass="min-w-[100px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          product_cost_estimation: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="4 Angles Validation" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.four_angles_validation}
                      multiline
                      disabled={!canEdit}
                      minWidthClass="min-w-[190px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          four_angles_validation: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Niches Validation" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.niche_validation}
                      disabled={!canEdit}
                      minWidthClass="min-w-[150px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { niche_validation: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="ElMahdi Validation" className={TD_CLASS}>
                    <EditableSelectCell
                      value={row.elmahdi_validation}
                      disabled={!canEdit}
                      pillClassName={cn(
                        row.elmahdi_validation === "Approved"
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : row.elmahdi_validation === "Rejected"
                          ? "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      )}
                      options={[
                        { value: "Pending", label: "Pending" },
                        { value: "Approved", label: "Approved" },
                        { value: "Rejected", label: "Rejected" },
                      ]}
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          elmahdi_validation: v as HunterElMahdiValidation,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Benefit of Product" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.benefit_of_product}
                      multiline
                      disabled={!canEdit}
                      minWidthClass="min-w-[180px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          benefit_of_product: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Market Analysis" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.market_analysis}
                      multiline
                      disabled={!canEdit}
                      minWidthClass="min-w-[190px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { market_analysis: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Occasion" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.occasion}
                      disabled={!canEdit}
                      minWidthClass="min-w-[130px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { occasion: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Still Time Before Occasion" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.time_before_occasion}
                      disabled={!canEdit}
                      minWidthClass="min-w-[130px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          time_before_occasion: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Amazon/Noon/Jumia Rate" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.marketplace_rating}
                      disabled={!canEdit}
                      minWidthClass="min-w-[130px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          marketplace_rating: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Logistics" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.logistics_notes}
                      disabled={!canEdit}
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { logistics_notes: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Buying Power" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.buying_power}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { buying_power: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Competition Saturation" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.competition_saturation}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          competition_saturation: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Competitors Links" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.competitors_links}
                      isUrl
                      disabled={!canEdit}
                      minWidthClass="min-w-[170px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { competitors_links: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Product Audience Volume" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.product_audience_volume}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, {
                          product_audience_volume: v,
                        })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Result" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.final_result}
                      disabled={!canEdit}
                      minWidthClass="min-w-[140px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { final_result: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Test Case" className={TD_CLASS}>
                    <EditableTextCell
                      value={row.test_case_notes}
                      multiline
                      disabled={!canEdit}
                      minWidthClass="min-w-[160px]"
                      onCommit={(v) =>
                        onPatchRow("filtrage", row.id, { test_case_notes: v })
                      }
                    />
                  </td>
                  <td role="cell" data-label="Actions & Promotion" className={cn(TD_CLASS, "border-r-0")}>
                    <div className="flex items-center justify-end gap-2">
                      {promotedEntryId ? (
                        <Link prefetch={false}
                          href={`${ADMIN_RESEARCH_PATH}/${promotedEntryId}`}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 size={12} />
                          <span>Voir Dossier</span>
                          <ExternalLink size={11} />
                        </Link>
                      ) : isApproved && canEdit ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyRowId === row.id}
                          onClick={() => onPromoteToResearch(row)}
                          className="h-7 gap-1.5 rounded-lg bg-gradient-to-r from-[#1A3C34] to-teal-700 px-2.5 text-[11px] font-semibold text-white hover:opacity-95 whitespace-nowrap"
                        >
                          <Rocket size={12} />
                          <span>Promouvoir vers Business & Market Research</span>
                        </Button>
                      ) : (
                        <span
                          title="Réglez ElMahdi Validation sur Approved pour promouvoir"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-400 dark:border-white/10"
                        >
                          <Sparkles size={11} />
                          Attente Approved
                        </span>
                      )}

                      {isApproved && canCreateDraft && row.product_name?.trim() && (
                        <Button asChild size="sm" variant="outline" className="h-7 whitespace-nowrap">
                          <Link href={`${ADMIN_PRODUCTS_PATH}?hunterDraft=${encodeURIComponent(row.id)}`} prefetch={false}>
                            Create Draft Product
                          </Link>
                        </Button>
                      )}

                      <RowActionsCell
                        keywordOrProduct={row.product_name}
                        canEdit={canEdit}
                        busy={busyRowId === row.id}
                        onDelete={() => onDeleteRow("filtrage", row.id)}
                      />
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
