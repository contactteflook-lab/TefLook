"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Factory,
  FileUp,
  FlaskConical,
  Globe2,
  LayoutGrid,
  LoaderCircle,
  Megaphone,
  Moon,
  Plus,
  Search,
  Sparkles,
  Store,
  Table2,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DemandRadar } from "@/components/admin/research/DemandRadar";
import { parseUploadedTransferFile } from "@/lib/data-transfer";
import {
  computeEntryMargin,
  downloadResearchCsvTemplate,
  exportResearchEntriesCsv,
  getEntryThumbnail,
  MARKET_BADGE_MAP,
  RESEARCH_AGE_GROUPS,
  RESEARCH_MARKETS,
  RESEARCH_STATUSES,
  STATUS_BADGE_MAP,
  stripHtmlToPlainExcerpt,
  TEFLOOK_PILLAR_OPTIONS,
} from "@/lib/research-hub-utils";
import type {
  ScannedProductOpportunity,
  ScraperDateRange,
} from "@/lib/research-scraper";
import type {
  ProductResearchEntry,
  ResearchEntryStatus,
  ResearchScannerSettings,
  ResearchTargetMarket,
} from "@/lib/supabase-research";
import { cn } from "@/lib/utils";

type ViewMode = "matrix" | "cards";
const VIEW_MODE_KEY = "teflook_research_view_mode_v1";

const DEFAULT_SCAN_KEYWORDS = [
  "jouet montessori maroc",
  "jeu éducatif enfant",
  "tableau routine enfant",
  "activité calme enfant sans écran",
  "jeu bois enfant maroc",
];

export default function AdminResearchPage() {
  const router = useRouter();

  const [section, setSection] = useState<"workspace" | "radar">("workspace");
  const [viewMode, setViewMode] = useState<ViewMode>("matrix");
  const [entries, setEntries] = useState<ProductResearchEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Filters
  const [marketFilter, setMarketFilter] = useState<"all" | ResearchTargetMarket>(
    "all"
  );
  const [pillarFilter, setPillarFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | ResearchEntryStatus
  >("all");
  const [searchTerm, setSearchTerm] = useState("");

  // Nightly Auto-Scan & Manual Scraper state
  const [scannerSettings, setScannerSettings] =
    useState<ResearchScannerSettings>({
      id: "default",
      auto_scrape_enabled: false,
      watchlist_keywords: DEFAULT_SCAN_KEYWORDS.slice(0, 3),
      default_geo: "MA",
      default_timeframe: "today 3-m",
    });
  const [togglingNightCron, setTogglingNightCron] = useState(false);
  const [scraperOpen, setScraperOpen] = useState(false);
  const [scanMarket, setScanMarket] = useState<ResearchTargetMarket>("MA & FR");
  const [scanDateRange, setScanDateRange] = useState<ScraperDateRange>("3m");
  const [scanKeywordsInput, setScanKeywordsInput] = useState(
    DEFAULT_SCAN_KEYWORDS.slice(0, 3).join(", ")
  );
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<ScannedProductOpportunity[]>(
    []
  );
  const [scanNotices, setScanNotices] = useState<string[]>([]);
  const [scanMeta, setScanMeta] = useState<{
    serpapiUsed: boolean;
    geminiUsed: boolean;
    groundingSources: Array<{ title: string; url: string }>;
  } | null>(null);
  const [addingScanId, setAddingScanId] = useState<string | null>(null);
  const [addedScanMap, setAddedScanMap] = useState<Record<string, string>>({});

  // Create Modal & Delete Confirmation
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [entryToDelete, setEntryToDelete] =
    useState<ProductResearchEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  // CSV Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importRowsPreview, setImportRowsPreview] = useState<
    Record<string, any>[]
  >([]);
  const [importingCsv, setImportingCsv] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const [newForm, setNewForm] = useState({
    product_name: "",
    target_market: "MA & FR" as ResearchTargetMarket,
    pillar_category: TEFLOOK_PILLAR_OPTIONS[0] as string,
    age_group: "7 - 10 ans",
    status: "Idée" as ResearchEntryStatus,
    opportunity_score: "8",
    estimated_cogs_mad: "45",
    target_selling_price_mad: "199",
    winning_hooks: "",
    customer_pain_points: "",
  });

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_MODE_KEY);
      if (saved === "matrix" || saved === "cards") {
        setViewMode(saved);
      }
    } catch {}
  }, []);

  const switchViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {}
  };

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [entriesRes, settingsRes] = await Promise.all([
        fetch("/api/research", { cache: "no-store" }),
        fetch("/api/research/settings", { cache: "no-store" }),
      ]);
      const entriesJson = await entriesRes.json().catch(() => ({}));
      const settingsJson = await settingsRes.json().catch(() => ({}));

      setEntries(
        Array.isArray(entriesJson?.entries) ? entriesJson.entries : []
      );
      setNeedsMigration(
        Boolean(entriesJson?.needsMigration || settingsJson?.needsMigration)
      );
      if (settingsJson?.settings) {
        setScannerSettings(settingsJson.settings);
        if (
          Array.isArray(settingsJson.settings.watchlist_keywords) &&
          settingsJson.settings.watchlist_keywords.length > 0
        ) {
          setScanKeywordsInput(
            settingsJson.settings.watchlist_keywords.slice(0, 5).join(", ")
          );
        }
      }
    } catch {
      showToast("Erreur lors du chargement Research Lab (Project 2).", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return entries.filter((e) => {
      if (marketFilter !== "all" && e.target_market !== marketFilter) {
        return false;
      }
      if (pillarFilter !== "all" && e.pillar_category !== pillarFilter) {
        return false;
      }
      if (statusFilter !== "all" && e.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const plain = stripHtmlToPlainExcerpt(e.rich_notes_html).toLowerCase();
      return (
        e.product_name.toLowerCase().includes(q) ||
        e.pillar_category.toLowerCase().includes(q) ||
        e.winning_hooks.toLowerCase().includes(q) ||
        e.customer_pain_points.toLowerCase().includes(q) ||
        plain.includes(q)
      );
    });
  }, [entries, marketFilter, pillarFilter, statusFilter, searchTerm]);

  async function handleToggleNightCron() {
    if (togglingNightCron) return;
    setTogglingNightCron(true);
    const nextVal = !scannerSettings.auto_scrape_enabled;
    try {
      const keywords = scanKeywordsInput
        .split(/[\n,;]+/)
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 10);
      const res = await fetch("/api/research/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          auto_scrape_enabled: nextVal,
          watchlist_keywords:
            keywords.length > 0
              ? keywords
              : scannerSettings.watchlist_keywords,
          default_geo: scanMarket,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Erreur réglage cron.");
      if (data?.settings) setScannerSettings(data.settings);
      showToast(
        nextVal
          ? "Auto-Scan Nuit activé (03:00 UTC chaque nuit)."
          : "Auto-Scan Nuit désactivé."
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Impossible de modifier le cron.",
        "error"
      );
    } finally {
      setTogglingNightCron(false);
    }
  }

  async function handleRunManualScan(e?: React.FormEvent) {
    e?.preventDefault();
    if (scanning) return;
    const keywords = scanKeywordsInput
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 5);

    if (keywords.length === 0) {
      showToast("Entrez entre 1 et 5 mots-clés séparés par des virgules.", "error");
      return;
    }

    setScanning(true);
    setScanNotices([]);
    try {
      const res = await fetch("/api/research/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          market: scanMarket,
          dateRange: scanDateRange,
          keywords,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Erreur lors du scan marché.");
      }

      setScanResults(Array.isArray(json.results) ? json.results : []);
      setScanNotices(Array.isArray(json.notices) ? json.notices : []);
      setScanMeta({
        serpapiUsed: Boolean(json.serpapiUsed),
        geminiUsed: Boolean(json.geminiUsed),
        groundingSources: Array.isArray(json.groundingSources)
          ? json.groundingSources
          : [],
      });
      showToast(
        `${(json.results || []).length} opportunité(s) trouvée(s) sur ${scanMarket} !`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors du scan marché.",
        "error"
      );
    } finally {
      setScanning(false);
    }
  }

  async function handleSaveScanToGrid(opp: ScannedProductOpportunity) {
    if (addingScanId) return;
    setAddingScanId(opp.id);
    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_name: opp.product_name,
          pillar_category: opp.pillar_category,
          target_market: opp.target_market,
          age_group: opp.age_group,
          status: "Idée",
          opportunity_score: opp.opportunity_score,
          estimated_cogs_mad: opp.estimated_cogs_mad,
          target_selling_price_mad: opp.target_selling_price_mad,
          supplier_links: opp.supplier_links,
          competitor_links: opp.competitor_links,
          ad_library_links: opp.ad_library_links,
          winning_hooks: opp.winning_hooks,
          customer_pain_points: opp.customer_pain_points,
          google_trends_data: opp.google_trends_data,
          rich_notes_html: opp.rich_notes_html,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.entry?.id) {
        throw new Error(json?.error || "Impossible d'ajouter à la grille.");
      }
      setAddedScanMap((prev) => ({ ...prev, [opp.id]: json.entry.id }));
      showToast(`"${opp.product_name}" ajouté à votre grille Research !`);
      await loadWorkspace();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur d'ajout.",
        "error"
      );
    } finally {
      setAddingScanId(null);
    }
  }

  async function handleInlineStatusChange(
    entry: ProductResearchEntry,
    nextStatus: ResearchEntryStatus
  ) {
    setEntries((prev) =>
      prev.map((e) => (e.id === entry.id ? { ...e, status: nextStatus } : e))
    );
    try {
      const res = await fetch("/api/research", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id, status: nextStatus }),
      });
      if (!res.ok) throw new Error("Erreur statut");
      showToast(`Statut mis à jour : ${nextStatus}`);
    } catch {
      void loadWorkspace();
      showToast("Erreur lors de la mise à jour du statut.", "error");
    }
  }

  async function handleCreateEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!newForm.product_name.trim() || creating) return;
    setCreating(true);
    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newForm,
          opportunity_score: Number(newForm.opportunity_score) || 8,
          estimated_cogs_mad: Number(newForm.estimated_cogs_mad) || 0,
          target_selling_price_mad: Number(newForm.target_selling_price_mad) || 0,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.entry?.id) {
        if (json?.needsMigration) setNeedsMigration(true);
        throw new Error(json?.error || "Échec création.");
      }
      setCreateOpen(false);
      router.push(`/tl-k9x4m-control-7v2p/research/${json.entry.id}`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors de la création.",
        "error"
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmDelete() {
    if (!entryToDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/research?id=${encodeURIComponent(entryToDelete.id)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Suppression échouée.");
      const removedImgs = Array.isArray(json?.deletedStoragePaths)
        ? json.deletedStoragePaths.length
        : 0;
      setEntryToDelete(null);
      showToast(
        removedImgs > 0
          ? `Fiche supprimée (${removedImgs} image(s) nettoyée(s) du bucket research-assets).`
          : "Fiche supprimée."
      );
      await loadWorkspace();
    } catch {
      showToast("Impossible de supprimer cette fiche.", "error");
    } finally {
      setDeleting(false);
    }
  }

  async function handleCsvFileSelected(file: File) {
    try {
      const rows = await parseUploadedTransferFile(file);
      const mapped = rows
        .map((r) => {
          const name = String(
            r.product_name || r.Produit || r.Nom || r.title || ""
          ).trim();
          if (!name) return null;
          const rawMarket = String(
            r.target_market || r["Marché"] || r.market || "MA & FR"
          ).trim();
          const target_market: ResearchTargetMarket =
            rawMarket === "MA" || rawMarket === "FR" || rawMarket === "MA & FR"
              ? rawMarket
              : "MA & FR";
          const rawStatus = String(r.status || r.Statut || "Idée").trim();
          const status: ResearchEntryStatus = RESEARCH_STATUSES.includes(
            rawStatus as ResearchEntryStatus
          )
            ? (rawStatus as ResearchEntryStatus)
            : "Idée";
          const splitLinks = (val: unknown) =>
            String(val || "")
              .split("|")
              .map((u) => u.trim())
              .filter((u) => u.startsWith("http"))
              .map((url) => ({ label: url, url }));

          return {
            product_name: name,
            target_market,
            pillar_category: String(
              r.pillar_category || r["Pilier TefLook"] || TEFLOOK_PILLAR_OPTIONS[0]
            ).trim(),
            age_group: String(r.age_group || r["Âge"] || "7 - 10 ans").trim(),
            status,
            opportunity_score:
              Math.min(
                10,
                Math.max(1, Number(r.opportunity_score || r["Score /10"] || 7))
              ) || 7,
            estimated_cogs_mad: Number(
              r.estimated_cogs_mad || r["COGS (MAD)"] || 0
            ),
            target_selling_price_mad: Number(
              r.target_selling_price_mad || r["Prix Vente (MAD)"] || 0
            ),
            supplier_links: splitLinks(
              r.supplier_links || r["Liens Fournisseurs"]
            ),
            competitor_links: splitLinks(
              r.competitor_links || r["Liens Concurrents"]
            ),
            ad_library_links: splitLinks(r.ad_library_links || r["Ad Library"]),
            winning_hooks: String(
              r.winning_hooks || r["Winning Hooks"] || ""
            ).trim(),
            customer_pain_points: String(
              r.customer_pain_points || r["Pain Points Parents"] || ""
            ).trim(),
            rich_notes_html: r.rich_notes_html || (r.Notes ? `<p>${r.Notes}</p>` : ""),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      setImportRowsPreview(mapped);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Impossible de lire ce fichier CSV.",
        "error"
      );
    }
  }

  async function handleConfirmCsvImport() {
    if (importRowsPreview.length === 0 || importingCsv) return;
    setImportingCsv(true);
    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: importRowsPreview }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Import CSV échoué.");
      }
      setImportOpen(false);
      setImportRowsPreview([]);
      showToast(`${json.insertedCount || importRowsPreview.length} fiche(s) importée(s) dans Project 2 !`);
      await loadWorkspace();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors de l'import CSV.",
        "error"
      );
    } finally {
      setImportingCsv(false);
    }
  }

  const workspace = (
    <div hidden={section !== "workspace"} className="space-y-5">
      {toast && (
        <div
          className={cn(
            "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white",
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          )}
        >
          <CheckCircle2 size={16} />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
              <FlaskConical size={26} className="text-[#2A7B7B]" />
              <span>Business &amp; Market Research</span>
            </h1>
            <span className="rounded-full bg-teal-500/15 text-[#2A7B7B] px-2.5 py-0.5 text-[10px] font-extrabold">
              Project 2 Isolé · MA &amp; FR
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Grille Matrix structurée, veille automatisée SerpApi + Gemini Google Search Grounding et dossiers complets avec images compressées WebP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Nightly Auto-Scan Toggle */}
          <button
            type="button"
            disabled={togglingNightCron}
            onClick={() => void handleToggleNightCron()}
            className={cn(
              "inline-flex items-center gap-2 h-9 px-3 rounded-xl border text-xs font-bold transition cursor-pointer",
              scannerSettings.auto_scrape_enabled
                ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            )}
            title="Planifié tous les jours à 03:00 UTC via Vercel Cron (/api/research/cron)"
          >
            <Moon size={13} />
            <span>
              Auto-Scan Nuit :{" "}
              {scannerSettings.auto_scrape_enabled ? "ON" : "OFF"}
            </span>
          </button>

          {/* Toggle Interactive Scraper Drawer */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setScraperOpen((v) => !v)}
            className={cn(
              "h-9 rounded-xl text-xs gap-1.5 font-bold cursor-pointer",
              scraperOpen
                ? "border-[#F47B56] bg-[#F47B56]/10 text-[#F47B56]"
                : "border-[#2A7B7B]/35 text-[#2A7B7B]"
            )}
          >
            <Bot size={14} />
            <span>Scanner IA &amp; SerpApi</span>
          </Button>

          {/* Export / Import CSV */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filteredEntries.length === 0}
            onClick={() => {
              exportResearchEntriesCsv(filteredEntries);
              showToast(`${filteredEntries.length} fiche(s) exportée(s) en CSV UTF-8.`);
            }}
            className="h-9 rounded-xl text-xs gap-1.5 cursor-pointer"
          >
            <Download size={14} />
            <span>Exporter CSV</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setImportOpen(true)}
            className="h-9 rounded-xl text-xs gap-1.5 cursor-pointer"
          >
            <FileUp size={14} />
            <span>Importer CSV</span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => setCreateOpen(true)}
            className="h-9 bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs gap-1.5 cursor-pointer shadow-xs"
          >
            <Plus size={15} />
            <span>Nouvelle Fiche</span>
          </Button>
        </div>
      </div>

      {/* SQL Migration Notice if Project 2 tables not run yet */}
      {needsMigration && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-300">
            <Database size={16} />
            <span>
              Exécutez{" "}
              <code className="font-mono font-bold">
                supabase/research_project2_setup.sql
              </code>{" "}
              dans votre projet Supabase 2 (<code>wzqmezuquwlqwafpasxv</code>) pour activer les tables et le bucket <code>research-assets</code>.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(
                "-- Exécutez le fichier d:/teflook/supabase/research_project2_setup.sql dans Project 2 SQL Editor"
              );
              setCopiedSql(true);
              setTimeout(() => setCopiedSql(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold cursor-pointer"
          >
            <Copy size={12} />
            <span>{copiedSql ? "Noté !" : "Rappel SQL"}</span>
          </button>
        </div>
      )}

      {/* Automated & Manual Market Scraper Drawer */}
      {scraperOpen && (
        <div className="rounded-3xl border border-[#2A7B7B]/30 bg-card p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="size-9 rounded-xl bg-[#F47B56]/15 text-[#F47B56] grid place-items-center">
                <TrendingUp size={18} />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  Scanner Marché Live (SerpApi Multi-Clés + Gemini Google Search Grounding)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Analysez jusqu&apos;à 5 mots-clés par lot au Maroc &amp; en France : tendances, prix concurrents, hooks &amp; douleurs parents.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setScraperOpen(false)}
              className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>

          <form
            onSubmit={(e) => void handleRunManualScan(e)}
            className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs"
          >
            <div className="lg:col-span-3">
              <label className="block font-bold mb-1">Marché cible</label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ["MA", "Maroc"],
                    ["FR", "France"],
                    ["MA & FR", "MA vs FR"],
                  ] as [ResearchTargetMarket, string][]
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setScanMarket(val)}
                    className={cn(
                      "h-9 rounded-xl font-bold border transition cursor-pointer",
                      scanMarket === val
                        ? "bg-[#2A7B7B] text-white border-[#2A7B7B]"
                        : "border-border bg-background text-muted-foreground"
                    )}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2">
              <label className="block font-bold mb-1">Période Trends</label>
              <select
                value={scanDateRange}
                onChange={(e) =>
                  setScanDateRange(e.target.value as ScraperDateRange)
                }
                className="w-full h-9 px-2.5 rounded-xl border border-border bg-background font-semibold"
              >
                <option value="7d">7 derniers jours</option>
                <option value="1m">1 dernier mois</option>
                <option value="3m">3 derniers mois</option>
                <option value="12m">12 derniers mois</option>
              </select>
            </div>

            <div className="lg:col-span-5">
              <label className="block font-bold mb-1">
                Mots-clés à scanner (max 5 par requête)
              </label>
              <input
                type="text"
                value={scanKeywordsInput}
                onChange={(e) => setScanKeywordsInput(e.target.value)}
                placeholder="Ex: tableau routine enfant, jeu montessori bois, flashcards arabe"
                className="w-full h-9 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
              />
            </div>

            <div className="lg:col-span-2 flex items-end">
              <Button
                type="submit"
                disabled={scanning}
                className="w-full h-9 rounded-xl bg-[#F47B56] hover:bg-[#e56c45] text-white font-bold text-xs gap-1.5 cursor-pointer"
              >
                {scanning ? (
                  <>
                    <LoaderCircle size={14} className="animate-spin" />
                    <span>Scan...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={14} />
                    <span>Lancer le Scan</span>
                  </>
                )}
              </Button>
            </div>
          </form>

          {scanNotices.length > 0 && (
            <div className="rounded-xl border border-amber-300/60 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2 text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5">
              {scanNotices.map((n, idx) => (
                <p key={idx}>• {n}</p>
              ))}
            </div>
          )}

          {scanResults.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-foreground">
                  Résultats détectés ({scanResults.length})
                </span>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span>
                    SerpApi :{" "}
                    <strong className={scanMeta?.serpapiUsed ? "text-emerald-600" : ""}>
                      {scanMeta?.serpapiUsed ? "Actif ✓" : "Inactif"}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    Gemini Grounding :{" "}
                    <strong className={scanMeta?.geminiUsed ? "text-emerald-600" : ""}>
                      {scanMeta?.geminiUsed ? "Actif ✓" : "Inactif"}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {scanResults.map((opp) => {
                  const { marginMad, marginPct } = computeEntryMargin(opp);
                  const savedEntryId = addedScanMap[opp.id];
                  return (
                    <div
                      key={opp.id}
                      className="rounded-2xl border border-border bg-background p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-extrabold",
                              MARKET_BADGE_MAP[opp.target_market]
                            )}
                          >
                            {opp.target_market}
                          </span>
                          <span className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-extrabold">
                            Score {opp.opportunity_score}/10
                          </span>
                        </div>

                        <h3 className="font-display text-sm font-bold text-foreground">
                          {opp.product_name}
                        </h3>
                        <p className="text-[11px] text-[#2A7B7B] font-semibold">
                          {opp.pillar_category} · {opp.age_group}
                        </p>

                        <div className="rounded-xl bg-muted/40 px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                          <span>COGS ~{opp.estimated_cogs_mad} MAD</span>
                          <span>Cible {opp.target_selling_price_mad} MAD</span>
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            +{marginMad} ({marginPct}%)
                          </strong>
                        </div>

                        {opp.winning_hooks && (
                          <p className="text-[11px] text-muted-foreground line-clamp-2">
                            <strong>Hook :</strong> {opp.winning_hooks}
                          </p>
                        )}
                        {opp.customer_pain_points && (
                          <p className="text-[11px] text-muted-foreground line-clamp-2">
                            <strong>Douleur :</strong> {opp.customer_pain_points}
                          </p>
                        )}
                        {opp.google_trends_data?.summary && (
                          <p className="flex items-start gap-1.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            <TrendingUp aria-hidden="true" size={15} strokeWidth={1.75} className="shrink-0" />
                            {opp.google_trends_data.summary}
                          </p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-border space-y-2">
                        <div className="flex flex-wrap gap-1.5 text-[10px]">
                          {opp.competitor_links[0] && (
                            <a
                              href={opp.competitor_links[0].url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 hover:border-[#2A7B7B] text-muted-foreground hover:text-[#2A7B7B]"
                            >
                              <Store size={10} />
                              Concurrent
                            </a>
                          )}
                          {opp.ad_library_links[0] && (
                            <a
                              href={opp.ad_library_links[0].url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 hover:border-[#F47B56] text-muted-foreground hover:text-[#F47B56]"
                            >
                              <Megaphone size={10} />
                              Ad Library
                            </a>
                          )}
                        </div>

                        {savedEntryId ? (
                          <Link href={`/tl-k9x4m-control-7v2p/research/${savedEntryId}`}>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="w-full h-8 rounded-xl border-emerald-500 text-emerald-700 text-xs font-bold gap-1 cursor-pointer"
                            >
                              <Check size={13} />
                              Ajouté ✓ — Ouvrir le dossier
                            </Button>
                          </Link>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            disabled={addingScanId === opp.id}
                            onClick={() => void handleSaveScanToGrid(opp)}
                            className="w-full h-8 rounded-xl bg-[#2A7B7B] hover:bg-[#226666] text-white text-xs font-bold gap-1.5 cursor-pointer"
                          >
                            {addingScanId === opp.id ? (
                              <LoaderCircle size={13} className="animate-spin" />
                            ) : (
                              <Plus size={13} />
                            )}
                            Ajouter à ma grille Research
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar + View Mode Switcher */}
      <div className="admin-research-filter flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[min(100%,12rem)]">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Rechercher produit, pilier, hook, douleur parent..."
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-border bg-background text-xs outline-none focus:border-[#2A7B7B]"
            />
          </div>

          <select
            value={marketFilter}
            onChange={(e) =>
              setMarketFilter(e.target.value as "all" | ResearchTargetMarket)
            }
            className="h-9 px-2.5 rounded-xl border border-border bg-background text-xs font-semibold"
          >
            <option value="all">Tous Marchés</option>
            <option value="MA">Maroc (MA)</option>
            <option value="FR">France (FR)</option>
            <option value="MA & FR">MA &amp; FR</option>
          </select>

          <select
            value={pillarFilter}
            onChange={(e) => setPillarFilter(e.target.value)}
            className="h-9 px-2.5 rounded-xl border border-border bg-background text-xs font-semibold max-w-[180px]"
          >
            <option value="all">Tous Piliers</option>
            {[...new Set([...TEFLOOK_PILLAR_OPTIONS, ...entries.map((entry) => entry.pillar_category).filter(Boolean)])].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | ResearchEntryStatus)
            }
            className="h-9 px-2.5 rounded-xl border border-border bg-background text-xs font-semibold"
          >
            <option value="all">Tous Statuts</option>
            {RESEARCH_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {/* View Mode Switcher (`Grille Matrix` vs `Cartes Aperçu`) */}
        <div className="inline-flex items-center rounded-xl border border-border bg-muted/40 p-1 shrink-0 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => switchViewMode("matrix")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer",
              viewMode === "matrix"
                ? "bg-[#2A7B7B] text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Table2 size={14} />
            <span>Grille Matrix</span>
          </button>
          <button
            type="button"
            onClick={() => switchViewMode("cards")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer",
              viewMode === "cards"
                ? "bg-[#2A7B7B] text-white shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <LayoutGrid size={14} />
            <span>Cartes Aperçu</span>
          </button>
        </div>
      </div>

      {/* Main Content View */}
      {loading ? (
        <div className="py-16 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-12 text-center space-y-3">
          <Globe2 size={32} className="mx-auto text-[#2A7B7B]/60" />
          <p className="font-bold text-sm text-foreground">
            Aucune fiche de recherche trouvée dans Project 2
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Lancez le Scanner IA &amp; SerpApi pour découvrir des produits gagnants au Maroc/France ou créez votre premier dossier manuellement.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setScraperOpen(true)}
              className="rounded-xl text-xs font-bold border-[#F47B56]/40 text-[#F47B56] cursor-pointer"
            >
              <Bot size={14} className="mr-1.5" />
              Ouvrir le Scanner IA
            </Button>
            <Button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="bg-[#2A7B7B] hover:bg-[#226666] text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Plus size={14} className="mr-1.5" />
              Créer une Fiche
            </Button>
          </div>
        </div>
      ) : viewMode === "matrix" ? (
        /* ── VIEW 1: EXCEL-STYLE GRILLE MATRIX ── */
        <div className="rounded-2xl border border-border bg-card shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table role="table" className="admin-responsive-table w-full text-left border-collapse text-xs">
              <thead role="rowgroup" className="bg-muted/50 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr role="row">
                  <th role="columnheader" className="px-4 py-3 font-extrabold">Produit</th>
                  <th role="columnheader" className="px-3 py-3 font-extrabold">Marché</th>
                  <th role="columnheader" className="px-3 py-3 font-extrabold">Pilier &amp; Âge</th>
                  <th role="columnheader" className="px-3 py-3 font-extrabold">COGS / Prix &amp; Marge</th>
                  <th role="columnheader" className="px-3 py-3 font-extrabold">Liens Rapides</th>
                  <th role="columnheader" className="px-3 py-3 font-extrabold text-center">Score</th>
                  <th role="columnheader" className="px-3 py-3 font-extrabold">Statut</th>
                  <th role="columnheader" className="px-3 py-3 font-extrabold text-right">Actions</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-border">
                {filteredEntries.map((entry) => {
                  const thumb = getEntryThumbnail(entry);
                  const { cogs, price, marginMad, marginPct } =
                    computeEntryMargin(entry);
                  const supUrl = entry.supplier_links?.[0]?.url;
                  const compUrl = entry.competitor_links?.[0]?.url;
                  const adUrl = entry.ad_library_links?.[0]?.url;

                  return (
                    <tr role="row"
                      key={entry.id}
                      onClick={() =>
                        router.push(
                          `/tl-k9x4m-control-7v2p/research/${entry.id}`
                        )
                      }
                      className="hover:bg-muted/30 transition cursor-pointer"
                    >
                      <td data-label="Produit" role="cell" className="px-4 py-3 min-w-[230px]">
                        <div className="flex items-center gap-3">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={entry.product_name}
                              className="size-11 rounded-xl object-cover border border-border shrink-0 bg-muted"
                            />
                          ) : (
                            <div className="size-11 rounded-xl border border-dashed border-border bg-muted/40 grid place-items-center text-muted-foreground shrink-0">
                              <FlaskConical size={16} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-bold text-foreground line-clamp-1 hover:text-[#2A7B7B]">
                              {entry.product_name}
                            </p>
                            <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                              {stripHtmlToPlainExcerpt(entry.rich_notes_html) ||
                                entry.winning_hooks ||
                                "Ouvrir le dossier complet →"}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td data-label="Marché" role="cell" className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold",
                            MARKET_BADGE_MAP[entry.target_market]
                          )}
                        >
                          {entry.target_market}
                        </span>
                      </td>

                      <td data-label="Pilier &amp; Âge" role="cell" className="px-3 py-3 min-w-[160px]">
                        <p className="font-semibold text-foreground line-clamp-1">
                          {entry.pillar_category || "—"}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {entry.age_group || "Tous âges"}
                        </p>
                      </td>

                      <td data-label="COGS / Prix &amp; Marge" role="cell" className="px-3 py-3 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <div className="text-[11px]">
                            <span className="text-muted-foreground">
                              {cogs} →{" "}
                            </span>
                            <strong className="text-foreground">
                              {price} MAD
                            </strong>
                          </div>
                          <span
                            className={cn(
                              "inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                              marginPct >= 50
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : marginPct > 0
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : "bg-rose-500/15 text-rose-700"
                            )}
                          >
                            +{marginMad} MAD ({marginPct}%)
                          </span>
                        </div>
                      </td>

                      <td data-label="Liens Rapides" role="cell"
                        className="px-3 py-3 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1.5">
                          {supUrl ? (
                            <a
                              href={supUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Fournisseurs (${entry.supplier_links.length})`}
                              className="size-7 rounded-lg border border-border bg-background hover:border-[#2A7B7B] text-[#2A7B7B] grid place-items-center"
                            >
                              <Factory size={13} />
                            </a>
                          ) : (
                            <span className="size-7 rounded-lg border border-dashed border-border/60 text-muted-foreground/35 grid place-items-center">
                              <Factory size={12} />
                            </span>
                          )}

                          {compUrl ? (
                            <a
                              href={compUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Concurrents (${entry.competitor_links.length})`}
                              className="size-7 rounded-lg border border-border bg-background hover:border-blue-500 text-blue-600 grid place-items-center"
                            >
                              <Store size={13} />
                            </a>
                          ) : (
                            <span className="size-7 rounded-lg border border-dashed border-border/60 text-muted-foreground/35 grid place-items-center">
                              <Store size={12} />
                            </span>
                          )}

                          {adUrl ? (
                            <a
                              href={adUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Meta / TikTok Ad Library (${entry.ad_library_links.length})`}
                              className="size-7 rounded-lg border border-border bg-background hover:border-[#F47B56] text-[#F47B56] grid place-items-center"
                            >
                              <Megaphone size={13} />
                            </a>
                          ) : (
                            <span className="size-7 rounded-lg border border-dashed border-border/60 text-muted-foreground/35 grid place-items-center">
                              <Megaphone size={12} />
                            </span>
                          )}
                        </div>
                      </td>

                      <td data-label="Score" role="cell" className="px-3 py-3 text-center whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center justify-center min-w-[44px] rounded-full px-2 py-0.5 text-[11px] font-black",
                            entry.opportunity_score >= 8
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : entry.opportunity_score >= 5
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-slate-500/15 text-slate-600"
                          )}
                        >
                          {entry.opportunity_score}/10
                        </span>
                      </td>

                      <td data-label="Statut" role="cell"
                        className="px-3 py-3 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={entry.status}
                          onChange={(e) =>
                            void handleInlineStatusChange(
                              entry,
                              e.target.value as ResearchEntryStatus
                            )
                          }
                          className={cn(
                            "h-7 px-2 rounded-full border text-[11px] font-bold outline-none cursor-pointer",
                            STATUS_BADGE_MAP[entry.status]
                          )}
                        >
                          {RESEARCH_STATUSES.map((st) => (
                            <option
                              key={st}
                              value={st}
                              className="bg-background text-foreground"
                            >
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td data-label="Actions" role="cell"
                        className="px-3 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/tl-k9x4m-control-7v2p/research/${entry.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-bold text-[#2A7B7B] hover:border-[#2A7B7B]"
                          >
                            <span>Dossier</span>
                            <ExternalLink size={11} />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setEntryToDelete(entry)}
                            className="size-7 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 grid place-items-center cursor-pointer"
                            title="Supprimer"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ── VIEW 2: CARTES APERÇU (3-line excerpt + "Lire la suite →") ── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredEntries.map((entry) => {
            const thumb = getEntryThumbnail(entry);
            const { cogs, price, marginMad, marginPct } =
              computeEntryMargin(entry);
            const excerpt =
              stripHtmlToPlainExcerpt(entry.rich_notes_html) ||
              entry.customer_pain_points ||
              entry.winning_hooks;

            return (
              <div
                key={entry.id}
                onClick={() =>
                  router.push(`/tl-k9x4m-control-7v2p/research/${entry.id}`)
                }
                className="group rounded-2xl border border-border bg-card overflow-hidden shadow-xs hover:border-[#2A7B7B]/60 hover:shadow-md transition-all flex flex-col justify-between cursor-pointer"
              >
                <div>
                  {thumb ? (
                    <div className="relative aspect-[16/9] w-full overflow-hidden bg-muted/40 border-b border-border/60">
                      <img
                        src={thumb}
                        alt={entry.product_name}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    </div>
                  ) : (
                    <div className="h-2 bg-gradient-to-r from-[#2A7B7B]/75 via-[#2A7B7B]/30 to-[#F47B56]/60" />
                  )}

                  <div className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-extrabold",
                            MARKET_BADGE_MAP[entry.target_market]
                          )}
                        >
                          {entry.target_market}
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-extrabold",
                            STATUS_BADGE_MAP[entry.status]
                          )}
                        >
                          {entry.status}
                        </span>
                        <span className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-black">
                          {entry.opportunity_score}/10
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEntryToDelete(entry);
                        }}
                        className="size-7 rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-50 grid place-items-center cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    <div>
                      <h3 className="font-display text-base font-bold text-foreground group-hover:text-[#2A7B7B] transition-colors line-clamp-2">
                        {entry.product_name}
                      </h3>
                      <p className="text-[11px] font-semibold text-[#2A7B7B] mt-0.5">
                        {entry.pillar_category} · {entry.age_group || "Tous âges"}
                      </p>
                    </div>

                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
                      {excerpt ||
                        "Aucune note rédigée — cliquez pour ouvrir le dossier complet."}
                    </p>

                    <div className="rounded-xl border border-border bg-muted/30 px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                      <span>COGS {cogs} MAD</span>
                      <span className="font-bold text-[#2A7B7B]">
                        Prix {price} MAD
                      </span>
                      <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                        +{marginMad} ({marginPct}%)
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-4 py-2.5 border-t border-border/70 bg-muted/15 flex items-center justify-between text-xs">
                  <span className="text-[11px] text-muted-foreground">
                    {(entry.updated_at || entry.created_at || "").slice(0, 10)}
                  </span>
                  <Link
                    href={`/tl-k9x4m-control-7v2p/research/${entry.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 font-bold text-[#2A7B7B] hover:underline"
                  >
                    <span>Lire la suite</span>
                    <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create New Product Research Entry Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                Nouvelle Fiche Research Lab
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateEntry(e)}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold mb-1">
                  Nom du produit / concept *
                </label>
                <input
                  required
                  autoFocus
                  type="text"
                  value={newForm.product_name}
                  onChange={(e) =>
                    setNewForm((prev) => ({
                      ...prev,
                      product_name: e.target.value,
                    }))
                  }
                  placeholder="Ex: Tableau Routine Magnétique Enfant"
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Marché cible</label>
                  <select
                    value={newForm.target_market}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        target_market: e.target.value as ResearchTargetMarket,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-semibold"
                  >
                    {RESEARCH_MARKETS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">Pilier TefLook</label>
                  <select
                    value={newForm.pillar_category}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        pillar_category: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-semibold"
                  >
                    {TEFLOOK_PILLAR_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">Âge</label>
                  <select
                    value={newForm.age_group}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        age_group: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-2.5 rounded-xl border border-border bg-background font-semibold"
                  >
                    {RESEARCH_AGE_GROUPS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">COGS (MAD)</label>
                  <input
                    type="number"
                    min="0"
                    value={newForm.estimated_cogs_mad}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        estimated_cogs_mad: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Prix Vente (MAD)</label>
                  <input
                    type="number"
                    min="0"
                    value={newForm.target_selling_price_mad}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        target_selling_price_mad: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Statut</label>
                  <select
                    value={newForm.status}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        status: e.target.value as ResearchEntryStatus,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-semibold"
                  >
                    {RESEARCH_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    Score Opportunité (1-10)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={newForm.opportunity_score}
                    onChange={(e) =>
                      setNewForm((prev) => ({
                        ...prev,
                        opportunity_score: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl text-xs cursor-pointer"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={creating}
                  className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs gap-1.5 cursor-pointer"
                >
                  {creating ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    <ArrowRight size={13} />
                  )}
                  Créer &amp; Ouvrir le dossier
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                Importer des fiches Research (CSV / JSON)
              </h2>
              <button
                type="button"
                onClick={() => {
                  setImportOpen(false);
                  setImportRowsPreview([]);
                }}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="text-muted-foreground">
                Importez vos recherches depuis Excel / Google Sheets (UTF-8).
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={downloadResearchCsvTemplate}
                className="rounded-xl text-xs gap-1.5 cursor-pointer"
              >
                <Download size={13} />
                Télécharger modèle CSV
              </Button>
            </div>

            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void handleCsvFileSelected(f);
              }}
              className="hidden"
            />

            <div
              onClick={() => csvInputRef.current?.click()}
              className="border-2 border-dashed border-border hover:border-[#2A7B7B] rounded-2xl p-6 text-center cursor-pointer bg-muted/20"
            >
              <FileUp size={22} className="mx-auto text-[#2A7B7B] mb-2" />
              <p className="text-xs font-bold">
                Cliquez pour choisir un fichier .csv ou .json
              </p>
            </div>

            {importRowsPreview.length > 0 && (
              <div className="rounded-xl border border-border p-3 bg-muted/20 text-xs space-y-2">
                <p className="font-bold text-emerald-700">
                  {importRowsPreview.length} fiche(s) prête(s) à importer :
                </p>
                <ul className="max-h-36 overflow-y-auto space-y-1 text-[11px]">
                  {importRowsPreview.slice(0, 10).map((r, idx) => (
                    <li key={idx}>
                      • <strong>{r.product_name}</strong> ({r.target_market}) —{" "}
                      {r.pillar_category}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setImportOpen(false);
                  setImportRowsPreview([]);
                }}
                className="rounded-xl text-xs cursor-pointer"
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={importRowsPreview.length === 0 || importingCsv}
                onClick={() => void handleConfirmCsvImport()}
                className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                {importingCsv
                  ? "Importation..."
                  : `Importer (${importRowsPreview.length})`}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {entryToDelete && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="size-10 rounded-full bg-rose-500/15 grid place-items-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">
                  Supprimer ce dossier Research ?
                </h3>
                <p className="text-xs text-muted-foreground">
                  {entryToDelete.product_name} — Les images dans{" "}
                  <code>research-assets</code> (Project 2) seront également supprimées.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEntryToDelete(null)}
                className="rounded-xl text-xs cursor-pointer"
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                {deleting ? "Suppression..." : "Oui, tout supprimer"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-7xl space-y-5">
      <nav aria-label="Sections de Research" className="flex flex-wrap gap-2 border-b border-border pb-3">
        <Button type="button" size="sm" variant={section === "workspace" ? "teal" : "outline"}
          aria-pressed={section === "workspace"} onClick={() => setSection("workspace")}>
          Research Workspace
        </Button>
        <Button type="button" size="sm" variant={section === "radar" ? "teal" : "outline"}
          aria-pressed={section === "radar"} onClick={() => setSection("radar")}>
          Demand &amp; AI Radar
        </Button>
      </nav>
      <div hidden={section !== "radar"}>
        <DemandRadar onSaved={() => void loadWorkspace()} />
      </div>
      {workspace}
    </div>
  );
}
