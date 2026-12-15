"use client";

import { HunterEvaluation } from "@/components/admin/hunter/HunterEvaluation";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Crosshair,
  Database,
  ExternalLink,
  Globe2,
  LoaderCircle,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { HunterStageTables } from "@/components/admin/hunter/HunterStageTables";
import { HunterTabToolbar } from "@/components/admin/hunter/HunterTablePrimitives";
import { Button } from "@/components/ui/button";
import { exportRowsToCsv, parseCsvText } from "@/lib/data-transfer";
import type {
  DiscoveredTrendKeyword,
  HunterScanDeepLink,
} from "@/lib/hunter-scraper";
import {
  buildAlibabaSearchUrl,
  buildFbAdLibraryUrl,
  buildGoogleTrendsUrl,
  buildSemrushKeywordOverviewUrl,
  buildTikTokCreativeCenterUrl,
  getCsvColumnsForTab,
  getDefaultCitiesForCountry,
  HUNTER_CUSTOM_COUNTRY_SUGGESTIONS,
  HUNTER_QUICK_COUNTRIES,
  HUNTER_TABS,
  inferHunterNicheCategory,
  mapImportedRecordForTab,
  normalizeCountryCode,
  type HunterAdPlatform,
  type HunterAdRow,
  type HunterCompetitorRow,
  type HunterElMahdiValidation,
  type HunterFiltrageRow,
  type HunterFinalSourcingRow,
  type HunterKeywordRow,
  type HunterNicheCategory,
  type HunterNicheMode,
  type HunterPipelineDataset,
  type HunterTabId,
  type HunterTableKey,
  type HunterTimeframe,
} from "@/lib/hunter-types";
import { cn } from "@/lib/utils";

const EMPTY_DATASET: HunterPipelineDataset = {
  keywords: [],
  ads: [],
  competitors: [],
  sourcing: [],
  filtrage: [],
};

export default function ProductHunterPage() {
  const { isSuperAdmin, role, permissions } = useAdminPermissions();
  const canEdit =
    isSuperAdmin ||
    role === "manager" ||
    Boolean(permissions.products.edit || permissions.categories.edit);

  // Global Country & Scraper state
  const [countryMode, setCountryMode] = useState<"MA" | "FR" | "CUSTOM">("MA");
  const [customCountry, setCustomCountry] = useState("SA");
  const activeCountry = useMemo(
    () =>
      countryMode === "CUSTOM"
        ? normalizeCountryCode(customCountry || "US")
        : countryMode,
    [countryMode, customCountry]
  );

  const [timeframe, setTimeframe] = useState<HunterTimeframe>("7j");
  const [nicheMode, setNicheMode] = useState<HunterNicheMode>("mixed");
  const [seedKeywords, setSeedKeywords] = useState("");
  const [discoveredTrends, setDiscoveredTrends] = useState<
    DiscoveredTrendKeyword[]
  >([]);
  const [scraping, setScraping] = useState(false);
  const [scrapeProgressText, setScrapeProgressText] = useState(
    "Scraping Google Trends & Gemini..."
  );
  const [scrapeBanner, setScrapeBanner] = useState<{
    type: "success" | "error";
    message: string;
    engineStatus?: { serpapi: string; gemini: string };
    notices?: string[];
    deepLinks?: HunterScanDeepLink[];
    groundingSources?: Array<{ title: string; url: string }>;
  } | null>(null);

  // Pipeline state
  const [dataset, setDataset] = useState<HunterPipelineDataset>(EMPTY_DATASET);
  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [activeTab, setActiveTab] = useState<HunterTabId>("trends");
  const [tabSearch, setTabSearch] = useState("");
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
    jumpTab?: HunterTabId;
  } | null>(null);
  const [promotedMap, setPromotedMap] = useState<Record<string, string>>({});

  // Sub-views & filters
  const [tiktokSubView, setTiktokSubView] = useState<
    "all" | "TikTok Ads" | "TikTok Product" | "TikTok Keyword"
  >("all");
  const [tiktokPeriodFilter, setTiktokPeriodFilter] = useState<
    "all" | "24h" | "7j"
  >("all");
  const [fbSubView, setFbSubView] = useState<
    "all" | "Facebook Library" | "4 Win Countries"
  >("all");
  const [filtrageStatusFilter, setFiltrageStatusFilter] = useState<
    "all" | HunterElMahdiValidation
  >("all");
  const [nicheFilter, setNicheFilter] = useState<"all" | HunterNicheCategory>(
    "all"
  );

  const showToast = useCallback(
    (
      type: "success" | "error",
      text: string,
      jumpTab?: HunterTabId
    ) => {
      setToast({ type, text, jumpTab });
    },
    []
  );

  const fetchPipelineData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/hunter", { cache: "no-store" });
      const data = await res.json();
      if (data?.needsMigration) {
        setNeedsMigration(true);
        setDataset(EMPTY_DATASET);
        return;
      }
      if (!res.ok) {
        showToast("error", data?.error || "Erreur de chargement Product Hunter.");
        return;
      }
      setNeedsMigration(false);
      setDataset(data.datasets || EMPTY_DATASET);
    } catch {
      showToast("error", "Impossible de joindre /api/hunter.");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchPipelineData();
  }, [fetchPipelineData]);

  // Filtered tab datasets matching each stage's workflow
  const trendsRows = useMemo<HunterKeywordRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    return dataset.keywords.filter((r) => {
      if ((r.city || "").trim() !== "") return false;
      if (r.filter_status === "Semrush") return false;
      if (!q) return true;
      return (
        r.keyword_official.toLowerCase().includes(q) ||
        r.keyword_city.toLowerCase().includes(q) ||
        r.keyword_after_research.toLowerCase().includes(q) ||
        r.country.toLowerCase().includes(q)
      );
    });
  }, [dataset.keywords, tabSearch]);

  const citiesRows = useMemo<HunterKeywordRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    return dataset.keywords.filter((r) => {
      if ((r.city || "").trim() === "") return false;
      if (!q) return true;
      return (
        r.city.toLowerCase().includes(q) ||
        r.keyword_official.toLowerCase().includes(q) ||
        r.keyword_city.toLowerCase().includes(q) ||
        r.noted_product.toLowerCase().includes(q) ||
        r.country.toLowerCase().includes(q)
      );
    });
  }, [dataset.keywords, tabSearch]);

  const semrushRows = useMemo<HunterKeywordRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    return dataset.keywords.filter((r) => {
      const isSemrush =
        r.filter_status === "Semrush" ||
        r.search_volume > 0 ||
        r.global_volume > 0 ||
        r.keyword_difficulty > 0;
      if (!isSemrush) return false;
      if (!q) return true;
      return (
        r.keyword_official.toLowerCase().includes(q) ||
        r.keyword_strategy.toLowerCase().includes(q) ||
        r.country.toLowerCase().includes(q)
      );
    });
  }, [dataset.keywords, tabSearch]);

  const tiktokRows = useMemo<HunterAdRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    const tiktokPlatforms = new Set<HunterAdPlatform>([
      "TikTok Ads",
      "TikTok Product",
      "TikTok Keyword",
    ]);
    return dataset.ads.filter((r) => {
      if (!tiktokPlatforms.has(r.platform)) return false;
      if (tiktokSubView !== "all" && r.platform !== tiktokSubView) return false;
      if (tiktokPeriodFilter !== "all" && r.timeframe !== tiktokPeriodFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.keyword.toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q) ||
        r.brand_name.toLowerCase().includes(q) ||
        r.ad_text.toLowerCase().includes(q) ||
        r.region.toLowerCase().includes(q)
      );
    });
  }, [dataset.ads, tiktokSubView, tiktokPeriodFilter, tabSearch]);

  const facebookRows = useMemo<HunterAdRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    const fbPlatforms = new Set<HunterAdPlatform>([
      "Facebook Library",
      "4 Win Countries",
    ]);
    return dataset.ads.filter((r) => {
      if (!fbPlatforms.has(r.platform)) return false;
      if (fbSubView !== "all" && r.platform !== fbSubView) return false;
      if (!q) return true;
      return (
        r.keyword.toLowerCase().includes(q) ||
        r.store_name.toLowerCase().includes(q) ||
        r.fb_page.toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q) ||
        r.region.toLowerCase().includes(q)
      );
    });
  }, [dataset.ads, fbSubView, tabSearch]);

  const competitorsRows = useMemo<HunterCompetitorRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    return dataset.competitors.filter((r) => {
      if (nicheFilter !== "all" && inferHunterNicheCategory(r) !== nicheFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.competitor_name.toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q) ||
        r.product_categories.toLowerCase().includes(q) ||
        r.primary_keywords.toLowerCase().includes(q) ||
        r.sales_countries.toLowerCase().includes(q)
      );
    });
  }, [dataset.competitors, nicheFilter, tabSearch]);

  const sourcingRows = useMemo<HunterFinalSourcingRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    return dataset.sourcing.filter((r) => {
      if (nicheFilter !== "all" && inferHunterNicheCategory(r) !== nicheFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.noted_product.toLowerCase().includes(q) ||
        r.old_product_name.toLowerCase().includes(q) ||
        r.source_of_product.toLowerCase().includes(q) ||
        r.similar_product_a.toLowerCase().includes(q)
      );
    });
  }, [dataset.sourcing, nicheFilter, tabSearch]);

  const filtrageRows = useMemo<HunterFiltrageRow[]>(() => {
    const q = tabSearch.trim().toLowerCase();
    return dataset.filtrage.filter((r) => {
      if (nicheFilter !== "all" && inferHunterNicheCategory(r) !== nicheFilter) {
        return false;
      }
      if (
        filtrageStatusFilter !== "all" &&
        r.elmahdi_validation !== filtrageStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.product_name.toLowerCase().includes(q) ||
        r.niche_validation.toLowerCase().includes(q) ||
        r.benefit_of_product.toLowerCase().includes(q) ||
        r.final_result.toLowerCase().includes(q)
      );
    });
  }, [dataset.filtrage, filtrageStatusFilter, nicheFilter, tabSearch]);

  const tabCounts: Record<HunterTabId, number> = {
    trends: trendsRows.length,
    cities: citiesRows.length,
    semrush: semrushRows.length,
    tiktok: tiktokRows.length,
    facebook: facebookRows.length,
    competitors: competitorsRows.length,
    sourcing: sourcingRows.length,
    filtrage: filtrageRows.length,
  };

  // Multi-Engine Scrape Handler (Keywords optional: autonomous Google Trends discovery when empty)
  const executeScrape = async (overrideKeywords?: string[]) => {
    if (!canEdit || scraping) return;

    const kws = Array.isArray(overrideKeywords)
      ? overrideKeywords.map((s) => s.trim()).filter(Boolean).slice(0, 5)
      : seedKeywords
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 5);

    const isAutonomous = kws.length === 0;
    setScraping(true);
    setScrapeProgressText(
      isAutonomous
        ? `Découverte auto Google Trends (${activeCountry})...`
        : "Scraping Google Trends & SerpApi..."
    );
    setScrapeBanner(null);

    const stepTimer1 = setTimeout(() => {
      setScrapeProgressText("Analyse IA Gemini Search Grounding...");
    }, 3500);
    const stepTimer2 = setTimeout(() => {
      setScrapeProgressText("Structuration 8 étapes & sauvegarde Project 2...");
    }, 8500);

    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), 58000);

    try {
      const res = await fetch("/api/hunter/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          country: activeCountry,
          timeframe,
          keywords: kws,
          nicheMode,
          autoSave: true,
        }),
      });

      const rawText = await res.text();
      let data: Record<string, any> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, any>) : null;
      } catch {
        data = null;
      }

      if (!res.ok) {
        const snippet = rawText
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 220);
        const exactError =
          data?.error ||
          (res.status === 504
            ? "Délai serveur dépassé (HTTP 504) — relancez en mode autonome ou 1–2 mots-clés."
            : snippet
            ? `Erreur serveur (HTTP ${res.status}) : ${snippet}`
            : `Erreur serveur (HTTP ${res.status}) lors du scraping.`);
        setScrapeBanner({
          type: "error",
          message: exactError,
        });
        return;
      }

      if (!data) {
        setScrapeBanner({
          type: "error",
          message:
            "Réponse invalide du serveur (JSON attendu mais contenu vide ou non structuré).",
        });
        return;
      }

      if (!data.success && !data.ok) {
        setScrapeBanner({
          type: "error",
          message: data.error || "Échec du scraping Product Hunter.",
        });
        return;
      }

      if (data.needsMigration) {
        setNeedsMigration(true);
      }

      if (Array.isArray(data.discoveredTrends)) {
        setDiscoveredTrends(data.discoveredTrends);
      }

      const saved = data.savedCounts || {};
      const trendList = Array.isArray(data.keywordsScanned)
        ? data.keywordsScanned.join(", ")
        : "";
      setScrapeBanner({
        type: "success",
        message: `Scan ${isAutonomous ? "autonome " : ""}${activeCountry} (${timeframe}) terminé${
          trendList ? ` [${trendList}]` : ""
        } — Enregistré dans Project 2 : ${saved.keywords ?? 0} mots-clés, ${
          saved.ads ?? 0
        } pubs, ${saved.competitors ?? 0} concurrents, ${
          saved.sourcing ?? 0
        } sourcing, ${saved.filtrage ?? 0} filtrage.`,
        engineStatus: data.engineStatus,
        notices: data.notices || [],
        deepLinks: data.deepLinks || [],
        groundingSources: data.groundingSources || [],
      });

      await fetchPipelineData();
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || /abort/i.test(err.message));
      const detail = isAbort
        ? "Le scan a dépassé le délai maximum client (58s). Essayez avec moins de mots-clés."
        : err instanceof Error && err.message
        ? `Erreur de connexion (${err.message})`
        : "Impossible de joindre /api/hunter/scrape.";
      setScrapeBanner({
        type: "error",
        message: detail,
      });
    } finally {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      clearTimeout(fetchTimeout);
      setScraping(false);
    }
  };

  const handleRunScrape = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeScrape();
  };

  // Inline Edit
  const handlePatchRow = async (
    table: HunterTableKey,
    id: string,
    fields: Record<string, any>
  ) => {
    if (!canEdit) return;
    setBusyRowId(id);
    try {
      const res = await fetch("/api/hunter", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table, id, fields }),
      });
      const data = await res.json();
      if (!res.ok || !data?.row) {
        showToast("error", data?.error || "Erreur de mise à jour.");
        return;
      }

      setDataset((prev) => ({
        ...prev,
        [table]: (prev[table] as Array<Record<string, any>>).map((item) =>
          item.id === id ? data.row : item
        ),
      }));
    } catch {
      showToast("error", "Impossible d'enregistrer la modification.");
    } finally {
      setBusyRowId(null);
    }
  };

  // Delete Row
  const handleDeleteRow = async (table: HunterTableKey, id: string) => {
    if (!canEdit) return;
    setBusyRowId(id);
    try {
      const res = await fetch(
        `/api/hunter?table=${encodeURIComponent(table)}&id=${encodeURIComponent(
          id
        )}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data?.error || "Erreur de suppression.");
        return;
      }
      setDataset((prev) => ({
        ...prev,
        [table]: (prev[table] as Array<Record<string, any>>).filter(
          (item) => item.id !== id
        ),
      }));
      showToast("success", "Ligne supprimée.");
    } catch {
      showToast("error", "Erreur réseau lors de la suppression.");
    } finally {
      setBusyRowId(null);
    }
  };

  // Add Row to Active Tab
  const handleAddRow = async () => {
    if (!canEdit) return;
    const firstKw =
      seedKeywords
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)[0] || "nouveau produit";

    let table: HunterTableKey = "keywords";
    let row: Record<string, any> = {};

    switch (activeTab) {
      case "trends":
        table = "keywords";
        row = {
          timeframe,
          country: activeCountry,
          city: "",
          keyword_official: firstKw,
          keyword_city: "",
          keyword_after_research: firstKw,
          questions: [],
          filter_status: "Pending",
        };
        break;
      case "cities":
        table = "keywords";
        row = {
          timeframe,
          country: activeCountry,
          city: getDefaultCitiesForCountry(activeCountry)[0],
          keyword_official: firstKw,
          keyword_city: `${firstKw} ${getDefaultCitiesForCountry(activeCountry)[0]}`,
          keyword_variations: [firstKw],
          keyword_after_research: firstKw,
          noted_product: firstKw,
          filter_status: "Keep",
        };
        break;
      case "semrush":
        table = "keywords";
        row = {
          timeframe: "1m",
          country: activeCountry,
          city: "",
          keyword_official: firstKw,
          search_volume: 1000,
          global_volume: 10000,
          keyword_difficulty: 30,
          keyword_variations: [],
          questions: [],
          keyword_strategy: "",
          filter_status: "Semrush",
        };
        break;
      case "tiktok":
        table = "ads";
        row = {
          platform:
            tiktokSubView === "all" ? "TikTok Ads" : tiktokSubView,
          timeframe: timeframe === "24h" ? "24h" : "7j",
          keyword: firstKw,
          region: activeCountry,
          objective: "Conversions",
          days_running: 7,
          ad_format: "UGC 9:16",
          likes: 0,
          shares: 0,
          brand_name: "",
          product_name: firstKw,
          ad_link: buildTikTokCreativeCenterUrl(firstKw, activeCountry),
        };
        break;
      case "facebook":
        table = "ads";
        row = {
          platform:
            fbSubView === "all" ? "Facebook Library" : fbSubView,
          timeframe: "7j",
          keyword: firstKw,
          region: activeCountry,
          store_name: "",
          fb_page: "",
          product_name: firstKw,
          ad_link: buildFbAdLibraryUrl(firstKw, activeCountry),
          duplication_count: 1,
        };
        break;
      case "competitors":
        table = "competitors";
        row = {
          competitor_name: "Nouveau Concurrent",
          product_name: firstKw,
          sales_countries: activeCountry,
          ratings: 4.5,
        };
        break;
      case "sourcing":
        table = "sourcing";
        row = {
          noted_product: firstKw,
          source_of_product: "Alibaba / 1688",
          old_product_name: firstKw,
          cost_a: 40,
          price_selling_a: 199,
          supplier_a: buildAlibabaSearchUrl(firstKw),
        };
        break;
      case "filtrage":
        table = "filtrage";
        row = {
          product_name: firstKw,
          alibaba_link: buildAlibabaSearchUrl(firstKw),
          product_cost_estimation: 40,
          elmahdi_validation: "Pending",
        };
        break;
    }

    try {
      const res = await fetch("/api/hunter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table, row }),
      });
      const data = await res.json();
      if (!res.ok || !data?.row) {
        showToast("error", data?.error || "Impossible d'ajouter la ligne.");
        return;
      }
      setDataset((prev) => ({
        ...prev,
        [table]: [data.row, ...(prev[table] as Array<Record<string, any>>)],
      }));
      showToast("success", "Nouvelle ligne ajoutée.");
    } catch {
      showToast("error", "Erreur réseau lors de l'ajout.");
    }
  };

  // Send Row to Next Stage (1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8)
  const handleSendNext = async (fromTab: HunterTabId, sourceRow: any) => {
    if (!canEdit) return;
    setBusyRowId(sourceRow.id);

    let targetTable: HunterTableKey = "keywords";
    let targetTab: HunterTabId = "cities";
    let nextPayload: Record<string, any> = {};

    switch (fromTab) {
      case "trends": {
        targetTable = "keywords";
        targetTab = "cities";
        const kw = sourceRow.keyword_after_research || sourceRow.keyword_official;
        const c = sourceRow.country || activeCountry;
        const city = getDefaultCitiesForCountry(c)[0];
        nextPayload = {
          timeframe: sourceRow.timeframe || timeframe,
          country: c,
          city,
          keyword_official: sourceRow.keyword_official || kw,
          keyword_city: `${kw} ${city}`,
          keyword_variations: [kw, `${kw} ${city}`],
          keyword_after_research: kw,
          noted_product: kw,
          filter_status: "Keep",
        };
        break;
      }
      case "cities": {
        targetTable = "keywords";
        targetTab = "semrush";
        const kw =
          sourceRow.keyword_after_research ||
          sourceRow.keyword_official ||
          sourceRow.noted_product;
        nextPayload = {
          timeframe: "1m",
          country: sourceRow.country || activeCountry,
          city: "",
          keyword_official: kw,
          search_volume: 1500,
          global_volume: 12000,
          keyword_difficulty: 30,
          keyword_variations: sourceRow.keyword_variations || [kw],
          questions: sourceRow.questions || [],
          keyword_strategy: `Validation ville ${sourceRow.city} — Produit: ${
            sourceRow.noted_product || kw
          }`,
          noted_product: sourceRow.noted_product || kw,
          filter_status: "Semrush",
        };
        break;
      }
      case "semrush": {
        targetTable = "ads";
        targetTab = "tiktok";
        const kw = sourceRow.keyword_official || sourceRow.noted_product;
        const reg = sourceRow.country || activeCountry;
        nextPayload = {
          platform: "TikTok Ads",
          timeframe: timeframe === "24h" ? "24h" : "7j",
          keyword: kw,
          region: reg,
          objective: "Conversions",
          days_running: 7,
          ad_format: "UGC 9:16",
          product_name: sourceRow.noted_product || kw,
          ad_link: buildTikTokCreativeCenterUrl(kw, reg),
          duplication_count: 1,
        };
        break;
      }
      case "tiktok": {
        targetTable = "ads";
        targetTab = "facebook";
        const kw = sourceRow.keyword || sourceRow.product_name;
        const reg = sourceRow.region || activeCountry;
        nextPayload = {
          platform: "Facebook Library",
          timeframe: "7j",
          keyword: kw,
          region: reg,
          store_name: sourceRow.brand_name || sourceRow.store_name || "",
          fb_page: sourceRow.brand_name || "",
          product_name: sourceRow.product_name || kw,
          product_image_url: sourceRow.product_image_url || "",
          product_page_link: sourceRow.product_page_link || "",
          ad_link: buildFbAdLibraryUrl(kw, reg),
          duplication_count: sourceRow.duplication_count || 1,
        };
        break;
      }
      case "facebook": {
        targetTable = "competitors";
        targetTab = "competitors";
        nextPayload = {
          competitor_name:
            sourceRow.store_name || sourceRow.fb_page || "Concurrent FB",
          website_url: sourceRow.product_page_link || "",
          product_name: sourceRow.product_name || sourceRow.keyword,
          product_picture_url: sourceRow.product_image_url || "",
          primary_keywords: sourceRow.keyword || "",
          official_keywords: sourceRow.keyword || "",
          sales_countries: sourceRow.region || activeCountry,
          campaign_goal: "Conversions COD",
        };
        break;
      }
      case "competitors": {
        targetTable = "sourcing";
        targetTab = "sourcing";
        const prod = sourceRow.product_name || sourceRow.primary_keywords;
        nextPayload = {
          noted_product: prod,
          source_of_product: sourceRow.competitor_name || sourceRow.website_url,
          old_product_name: prod,
          old_product_picture_url: sourceRow.product_picture_url || "",
          similar_product_a: sourceRow.similar_product_a || `${prod} Variante A`,
          similar_product_b: sourceRow.similar_product_b || `${prod} Variante B`,
          similar_product_c: sourceRow.similar_product_c || "",
          similar_product_d: sourceRow.similar_product_d || "",
          cost_a: 40,
          price_selling_a: 199,
          supplier_a: buildAlibabaSearchUrl(prod),
          niche_category: inferHunterNicheCategory(sourceRow),
        };
        break;
      }
      case "sourcing": {
        targetTable = "filtrage";
        targetTab = "filtrage";
        const costs = [
          Number(sourceRow.cost_a || 0),
          Number(sourceRow.cost_b || 0),
          Number(sourceRow.cost_c || 0),
          Number(sourceRow.cost_d || 0),
        ].filter((c) => c > 0);
        const minCost = costs.length > 0 ? Math.min(...costs) : 0;
        nextPayload = {
          product_name:
            sourceRow.noted_product || sourceRow.old_product_name || "Candidat",
          product_image_url: sourceRow.old_product_picture_url || "",
          alibaba_link:
            sourceRow.supplier_a ||
            buildAlibabaSearchUrl(sourceRow.noted_product || ""),
          product_cost_estimation: minCost,
          elmahdi_validation: "Pending",
          competitors_links: sourceRow.source_of_product || "",
          niche_category: inferHunterNicheCategory(sourceRow),
          test_case_notes: `Variantes: ${[
            sourceRow.similar_product_a,
            sourceRow.similar_product_b,
          ]
            .filter(Boolean)
            .join(", ")}`,
        };
        break;
      }
      default:
        setBusyRowId(null);
        return;
    }

    try {
      const res = await fetch("/api/hunter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table: targetTable, row: nextPayload }),
      });
      const data = await res.json();
      if (!res.ok || !data?.row) {
        showToast("error", data?.error || "Erreur transfert vers l'étape suivante.");
        return;
      }
      setDataset((prev) => ({
        ...prev,
        [targetTable]: [
          data.row,
          ...(prev[targetTable] as Array<Record<string, any>>),
        ],
      }));
      const targetTabInfo = HUNTER_TABS.find((t) => t.id === targetTab);
      showToast(
        "success",
        `Envoyé vers « ${targetTabInfo?.label || targetTab} » !`,
        targetTab
      );
    } catch {
      showToast("error", "Erreur réseau lors du transfert d'étape.");
    } finally {
      setBusyRowId(null);
    }
  };

  // Promote Approved Stage 8 Product to Project 2 Business & Market Research
  const handlePromoteToResearch = async (row: HunterFiltrageRow) => {
    if (!canEdit) return;
    setBusyRowId(row.id);
    try {
      const res = await fetch("/api/hunter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "promote_to_research",
          filtrageId: row.id,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.researchEntry?.id) {
        showToast(
          "error",
          data?.error || "Échec de la promotion vers Business & Market Research."
        );
        return;
      }
      setPromotedMap((prev) => ({
        ...prev,
        [row.id]: data.researchEntry.id,
      }));
      showToast(
        "success",
        `« ${row.product_name} » promu avec succès vers Business & Market Research !`
      );
    } catch {
      showToast("error", "Erreur réseau pendant la promotion.");
    } finally {
      setBusyRowId(null);
    }
  };

  // CSV Export & Template & Import per Tab
  const activeTabRows = useMemo(() => {
    switch (activeTab) {
      case "trends":
        return trendsRows;
      case "cities":
        return citiesRows;
      case "semrush":
        return semrushRows;
      case "tiktok":
        return tiktokRows;
      case "facebook":
        return facebookRows;
      case "competitors":
        return competitorsRows;
      case "sourcing":
        return sourcingRows;
      case "filtrage":
        return filtrageRows;
    }
  }, [
    activeTab,
    trendsRows,
    citiesRows,
    semrushRows,
    tiktokRows,
    facebookRows,
    competitorsRows,
    sourcingRows,
    filtrageRows,
  ]);

  const handleExportCsv = () => {
    const cols = getCsvColumnsForTab(activeTab);
    exportRowsToCsv(
      `teflook-hunter-${activeTab}-${activeCountry.toLowerCase()}.csv`,
      cols,
      activeTabRows
    );
  };

  const handleDownloadTemplate = () => {
    const cols = getCsvColumnsForTab(activeTab);
    exportRowsToCsv(`modele-hunter-${activeTab}.csv`, cols, []);
  };

  const handleImportFile = async (file: File) => {
    if (!canEdit) return;
    try {
      const text = await file.text();
      let rawRecords: Record<string, any>[] = [];
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(text);
        rawRecords = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.rows)
          ? parsed.rows
          : [parsed];
      } else {
        rawRecords = parseCsvText(text);
      }

      if (rawRecords.length === 0) {
        showToast("error", "Le fichier importé est vide ou illisible.");
        return;
      }

      const mapped = rawRecords.map((rec) =>
        mapImportedRecordForTab(activeTab, rec, activeCountry)
      );
      const table = mapped[0].table;
      const rows = mapped.map((m) => m.row);

      const res = await fetch("/api/hunter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table, rows }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data?.error || "Erreur lors de l'import.");
        return;
      }
      await fetchPipelineData();
      showToast(
        "success",
        `${data.insertedCount ?? rows.length} ligne(s) importée(s) dans l'étape active !`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Erreur de lecture du fichier CSV/JSON."
      );
    }
  };

  const primaryQuickKeyword = useMemo(() => {
    const k = seedKeywords.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)[0];
    return k || "montessori maroc";
  }, [seedKeywords]);

  return (
    <div className="space-y-6 pb-12">
      {!canEdit && <AdminReadOnlyBanner />}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-500/30 bg-teal-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
            <Crosshair size={13} />
            Pipeline Excel 8 Étapes • Base Isolée Supabase Project 2
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Product Hunter &amp; Scraping
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Google Trends, Cities Trends, Semrush, TikTok Top Ads, Facebook Ad Library, Concurrents, Sourcing A/B/C/D &amp; Validation ElMahdi.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchPipelineData}
            disabled={loading}
            className="gap-2 rounded-xl"
          >
            <RefreshCw size={14} className={cn(loading && "animate-spin")} />
            Actualiser
          </Button>
          <Link href="/tl-k9x4m-control-7v2p/research">
            <Button type="button" variant="outline" size="sm" className="gap-1.5 rounded-xl">
              <Sparkles size={14} className="text-amber-500" />
              Business &amp; Market Research
            </Button>
          </Link>
        </div>
      </div>

      {/* Migration Alert */}
      {needsMigration && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-amber-500" />
            <div className="space-y-1">
              <p className="font-bold">
                Tables Product Hunter absentes sur Supabase Project 2 (`teflook-research-lab`)
              </p>
              <p className="text-xs opacity-90">
                Exécutez le fichier SQL{" "}
                <code className="rounded bg-black/10 px-1.5 py-0.5 font-mono">
                  supabase/product_hunter_setup.sql
                </code>{" "}
                dans le SQL Editor de votre Project 2 Supabase puis cliquez sur « Actualiser ».
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium",
            toast.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
          )}
        >
          <div className="flex items-center gap-2">
            {toast.type === "success" ? (
              <CheckCircle2 size={16} className="text-emerald-500" />
            ) : (
              <AlertTriangle size={16} className="text-rose-500" />
            )}
            <span>{toast.text}</span>
          </div>
          <div className="flex items-center gap-2">
            {toast.jumpTab && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setActiveTab(toast.jumpTab!);
                  setToast(null);
                }}
                className="h-7 rounded-lg bg-emerald-600 px-2.5 text-[11px] text-white hover:bg-emerald-700"
              >
                Ouvrir l&apos;étape →
              </Button>
            )}
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs opacity-70 hover:opacity-100"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Global Country Selector + Multi-Engine Scraper Bar */}
      <form
        onSubmit={handleRunScrape}
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0F172A]/90"
      >
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Country Selector */}
          <div className="lg:col-span-4 space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Globe2 size={14} className="text-teal-500" />
              Pays Cible Global ({activeCountry})
            </label>
            <div className="flex flex-wrap gap-2">
              {HUNTER_QUICK_COUNTRIES.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setCountryMode(c.code as "MA" | "FR")}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-xs font-bold transition",
                    countryMode === c.code
                      ? "border-teal-500 bg-[#1A3C34] text-white shadow-sm"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
                  )}
                >
                  {c.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCountryMode("CUSTOM")}
                className={cn(
                  "rounded-xl border px-3 py-2 text-xs font-bold transition",
                  countryMode === "CUSTOM"
                    ? "border-teal-500 bg-[#1A3C34] text-white shadow-sm"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
                )}
              >
                Autre Pays / Custom
              </button>
            </div>

            {countryMode === "CUSTOM" && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customCountry}
                    onChange={(e) => setCustomCountry(e.target.value.toUpperCase())}
                    placeholder="Ex: SA, AE, US, ES..."
                    maxLength={4}
                    className="h-9 w-28 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold uppercase text-slate-900 outline-none focus:border-teal-500 dark:border-white/15 dark:bg-slate-900 dark:text-white"
                  />
                  <select
                    value={customCountry}
                    onChange={(e) => setCustomCountry(e.target.value)}
                    className="h-9 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-teal-500 dark:border-white/15 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {HUNTER_CUSTOM_COUNTRY_SUGGESTIONS.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Timeframe & Niche */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <span className="mb-1 block text-[11px] font-semibold text-slate-500">
                  Période Trends / Ads
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/10 dark:bg-white/5">
                  {(["24h", "7j", "1m"] as HunterTimeframe[]).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={cn(
                        "rounded-lg py-1 text-xs font-bold transition",
                        timeframe === tf
                          ? "bg-teal-600 text-white shadow-sm"
                          : "text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-white/10"
                      )}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-semibold text-slate-500">
                  Orientation Niche
                </span>
                <select
                  value={nicheMode}
                  onChange={(e) => setNicheMode(e.target.value as HunterNicheMode)}
                  className="h-[38px] w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500 dark:border-white/10 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="mixed">Mixte (TefLook + Winning COD)</option>
                  <option value="teflook">TefLook (Éveil / Montessori)</option>
                  <option value="winning_ecom">E-commerce COD Général</option>
                </select>
              </div>
            </div>
          </div>

          {/* Seed Keywords + Action */}
          <div className="lg:col-span-8 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Radar size={14} className="text-[#F47B56]" />
                  Mots-clés &amp; Niches (Optionnel — Autonome si vide)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSeedKeywords("")}
                    className="rounded-lg bg-teal-500/15 px-2 py-0.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-500/25 dark:text-teal-300"
                  >
                    Mode Autonome (Vider)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSeedKeywords(
                        "tableau routine enfant, jouet montessori bois, jeu éducatif sans écran"
                      )
                    }
                    className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-300"
                  >
                    Preset TefLook
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSeedKeywords(
                        "correcteur posture enfant, lampe projection galaxie, mini imprimante thermique"
                      )
                    }
                    className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-300"
                  >
                    Preset Winning COD
                  </button>
                </div>
              </div>

              <textarea
                rows={2}
                value={seedKeywords}
                onChange={(e) => setSeedKeywords(e.target.value)}
                placeholder="Optionnel : laissez vide pour auto-découvrir les mots-clés en tendance sur Google Trends (MA / FR)..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-white/15 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* 1-Click Direct Intelligence Deep Links */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-semibold text-slate-400">
                  Liens 1-Clic ({primaryQuickKeyword} / {activeCountry}) :
                </span>
                <a
                  href={buildFbAdLibraryUrl(primaryQuickKeyword, activeCountry)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 font-bold text-blue-700 hover:bg-blue-500/20 dark:text-blue-300"
                >
                  FB Ad Library <ExternalLink size={11} />
                </a>
                <a
                  href={buildTikTokCreativeCenterUrl(
                    primaryQuickKeyword,
                    activeCountry
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-pink-500/30 bg-pink-500/10 px-2.5 py-1 font-bold text-pink-700 hover:bg-pink-500/20 dark:text-pink-300"
                >
                  TikTok Creative <ExternalLink size={11} />
                </a>
                <a
                  href={buildSemrushKeywordOverviewUrl(
                    primaryQuickKeyword,
                    activeCountry
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-orange-500/30 bg-orange-500/10 px-2.5 py-1 font-bold text-orange-700 hover:bg-orange-500/20 dark:text-orange-300"
                >
                  Semrush <ExternalLink size={11} />
                </a>
                <a
                  href={buildGoogleTrendsUrl(
                    primaryQuickKeyword,
                    activeCountry,
                    timeframe
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-bold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                >
                  Google Trends <ExternalLink size={11} />
                </a>
              </div>

              <Button
                type="submit"
                disabled={!canEdit || scraping}
                className="h-10 gap-2 rounded-xl bg-gradient-to-r from-[#1A3C34] to-teal-700 px-5 text-sm font-bold text-white shadow-sm hover:opacity-95"
              >
                {scraping ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin" />
                    <span>{scrapeProgressText}</span>
                  </>
                ) : (
                  <>
                    <Bot size={16} />
                    Lancer le Scraping Complet
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>

        {/* Scrape Result Banner */}
        {scrapeBanner && (
          <div
            className={cn(
              "mt-4 rounded-xl border p-3.5 text-xs",
              scrapeBanner.type === "success"
                ? "border-teal-500/30 bg-teal-500/10 text-teal-900 dark:text-teal-100"
                : "border-rose-500/30 bg-rose-500/10 text-rose-900 dark:text-rose-100"
            )}
          >
            <p className="font-bold">{scrapeBanner.message}</p>
            {scrapeBanner.engineStatus && (
              <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                <span className="rounded-lg border border-current/20 bg-white/50 px-2 py-0.5 font-semibold dark:bg-black/20">
                  SerpApi : {scrapeBanner.engineStatus.serpapi}
                </span>
                <span className="rounded-lg border border-current/20 bg-white/50 px-2 py-0.5 font-semibold dark:bg-black/20">
                  Gemini : {scrapeBanner.engineStatus.gemini}
                </span>
              </div>
            )}
            {scrapeBanner.notices && scrapeBanner.notices.length > 0 && (
              <ul className="mt-1.5 list-disc pl-5 opacity-85 space-y-0.5">
                {scrapeBanner.notices.map((n, idx) => (
                  <li key={idx}>{n}</li>
                ))}
              </ul>
            )}
            {scrapeBanner.deepLinks && scrapeBanner.deepLinks.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {scrapeBanner.deepLinks.map((dl) => (
                  <div
                    key={dl.keyword}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-current/15 bg-white/60 px-2 py-1 dark:bg-black/20"
                  >
                    <span className="font-semibold">{dl.keyword}:</span>
                    <a
                      href={dl.fbAdLibraryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      FB
                    </a>
                    <a
                      href={dl.tiktokCreativeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      TikTok
                    </a>
                    <a
                      href={dl.semrushUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      Semrush
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      {/* Auto-Discovered Google Trends Keywords Bar */}
      {discoveredTrends.length > 0 && (
        <div className="rounded-2xl border border-teal-500/25 bg-gradient-to-r from-teal-500/5 via-white to-amber-500/5 p-4 shadow-sm dark:from-teal-500/10 dark:via-[#0F172A]/90 dark:to-amber-500/10">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
              <TrendingUp size={15} />
              Tendances Google Trends détectées ({activeCountry} • {timeframe})
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Cliquez sur un mot-clé pour lancer un scan approfondi en 1 clic
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {discoveredTrends.map((trend) => {
              const sourceLabel =
                trend.source === "google_trends_now"
                  ? "Google Trends Live"
                  : trend.source === "gemini_grounding"
                  ? "Gemini Grounding"
                  : trend.source === "user_seed"
                  ? "Manuel"
                  : "Suggestion";
              return (
                <button
                  key={`${trend.source}-${trend.keyword}`}
                  type="button"
                  disabled={!canEdit || scraping}
                  title={
                    trend.reason
                      ? `${trend.reason} — Cliquer pour scanner en détail`
                      : "Cliquer pour lancer un scan approfondi sur ce mot-clé"
                  }
                  onClick={() => {
                    setSeedKeywords(trend.keyword);
                    void executeScrape([trend.keyword]);
                  }}
                  className="group inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-xs transition hover:border-teal-500 hover:bg-teal-50/70 disabled:opacity-50 dark:border-white/15 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-400 dark:hover:bg-teal-500/10"
                >
                  <Search
                    size={12}
                    className="text-teal-600 transition group-hover:scale-110 dark:text-teal-400"
                  />
                  <span>{trend.keyword}</span>
                  {trend.traffic && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      {trend.traffic}
                    </span>
                  )}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-white/10 dark:text-slate-400">
                    {sourceLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 8 Structured Pipeline Tabs */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-white/10 dark:bg-[#0F172A]/90 overflow-hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200/80 bg-slate-100/70 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
          {HUNTER_TABS.map((tab) => {
            const active = activeTab === tab.id;
            const count = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition",
                  active
                    ? "bg-[#1A3C34] text-white shadow-sm"
                    : "text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                    active
                      ? "bg-white/20 text-white"
                      : "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300"
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sub-Toolbar for Active Tab */}
        <HunterTabToolbar
          activeTab={activeTab}
          searchTerm={tabSearch}
          onSearchChange={setTabSearch}
          rowCount={activeTabRows.length}
          canEdit={canEdit}
          onAddRow={handleAddRow}
          onExportCsv={handleExportCsv}
          onDownloadTemplate={handleDownloadTemplate}
          onImportFile={handleImportFile}
          extraControls={
            <>
              {activeTab === "tiktok" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: "Tous" },
                      { id: "TikTok Ads", label: "Top Ads 24h/7j" },
                      { id: "TikTok Product", label: "Top Product" },
                      { id: "TikTok Keyword", label: "TikTok Keyword" },
                    ] as const
                  ).map((sv) => (
                    <button
                      key={sv.id}
                      type="button"
                      onClick={() => setTiktokSubView(sv.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-bold transition",
                        tiktokSubView === sv.id
                          ? "bg-pink-600 text-white"
                          : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-white/10"
                      )}
                    >
                      {sv.label}
                    </button>
                  ))}
                  <select
                    value={tiktokPeriodFilter}
                    onChange={(e) =>
                      setTiktokPeriodFilter(
                        e.target.value as "all" | "24h" | "7j"
                      )
                    }
                    className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold dark:border-white/10 dark:bg-slate-900"
                  >
                    <option value="all">24h &amp; 7j</option>
                    <option value="24h">24h seulement</option>
                    <option value="7j">7j seulement</option>
                  </select>
                </div>
              )}

              {activeTab === "facebook" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: "Tous" },
                      { id: "Facebook Library", label: "Facebook Library" },
                      { id: "4 Win Countries", label: "4 Win Countries" },
                    ] as const
                  ).map((sv) => (
                    <button
                      key={sv.id}
                      type="button"
                      onClick={() => setFbSubView(sv.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-bold transition",
                        fbSubView === sv.id
                          ? "bg-blue-600 text-white"
                          : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-white/10"
                      )}
                    >
                      {sv.label}
                    </button>
                  ))}
                </div>
              )}

              {(activeTab === "competitors" ||
                activeTab === "sourcing" ||
                activeTab === "filtrage") && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-400">
                    Niche :
                  </span>
                  {(
                    [
                      { id: "all", label: "Tous" },
                      { id: "TefLook", label: "TefLook" },
                      {
                        id: "Autres Niches E-commerce",
                        label: "Autres Niches E-commerce",
                      },
                    ] as const
                  ).map((nf) => (
                    <button
                      key={nf.id}
                      type="button"
                      onClick={() => setNicheFilter(nf.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-bold transition",
                        nicheFilter === nf.id
                          ? nf.id === "TefLook"
                            ? "bg-[#1A3C34] text-white"
                            : nf.id === "Autres Niches E-commerce"
                            ? "bg-orange-600 text-white"
                            : "bg-slate-800 text-white dark:bg-white dark:text-slate-900"
                          : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-white/10"
                      )}
                    >
                      {nf.label}
                    </button>
                  ))}
                </div>
              )}

              {activeTab === "filtrage" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: "Tous statuts" },
                      { id: "Pending", label: "Pending" },
                      { id: "Approved", label: "Approved (ElMahdi)" },
                      { id: "Rejected", label: "Rejected" },
                    ] as const
                  ).map((sv) => (
                    <button
                      key={sv.id}
                      type="button"
                      onClick={() => setFiltrageStatusFilter(sv.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-bold transition",
                        filtrageStatusFilter === sv.id
                          ? "bg-emerald-600 text-white"
                          : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-white/10"
                      )}
                    >
                      {sv.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          }
        />

        <div hidden={activeTab !== "filtrage"}>
          <HunterEvaluation candidates={dataset.filtrage} />
        </div>

        {/* Spreadsheet Grid */}
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin text-teal-500" />
            Chargement du pipeline Product Hunter (Project 2)...
          </div>
        ) : (
          <HunterStageTables
            activeTab={activeTab}
            canEdit={canEdit}
            canCreateDraft={isSuperAdmin || (permissions.products.view && permissions.products.edit)}
            busyRowId={busyRowId}
            promotedMap={promotedMap}
            keywordsRows={
              activeTab === "trends"
                ? trendsRows
                : activeTab === "cities"
                ? citiesRows
                : semrushRows
            }
            adsRows={activeTab === "tiktok" ? tiktokRows : facebookRows}
            competitorsRows={competitorsRows}
            sourcingRows={sourcingRows}
            filtrageRows={filtrageRows}
            onPatchRow={handlePatchRow}
            onDeleteRow={handleDeleteRow}
            onSendNext={handleSendNext}
            onPromoteToResearch={handlePromoteToResearch}
          />
        )}
      </div>
    </div>
  );
}
