"use client";

import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { adminFetch } from "@/lib/admin-offline";
import { researchAssetIdFromUrl } from "@/lib/research-asset-id";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Factory,
  FileCode,
  FileText,
  ImagePlus,
  LoaderCircle,
  Megaphone,
  Plus,
  Printer,
  Save,
  Store,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminCollapsibleSection } from "@/components/admin/AdminCollapsibleSection";
import {
  computeEntryMargin,
  exportDossierAsHtml,
  exportDossierAsWord,
  printDossierAsPdf,
  RESEARCH_AGE_GROUPS,
  RESEARCH_MARKETS,
  RESEARCH_STATUSES,
  TEFLOOK_PILLAR_OPTIONS,
} from "@/lib/research-hub-utils";
import type {
  ProductResearchEntry,
  ResearchEntryStatus,
  ResearchTargetMarket,
} from "@/lib/supabase-research";
import { compressImage } from "@/utils/compressImage";
import { cn } from "@/lib/utils";

const ResearchRichEditor = dynamic(
  () => import("@/components/admin/ResearchRichEditor").then((module) => module.ResearchRichEditor),
  { ssr: false },
);
type LinkEntry = { label?: string; url: string };

export default function AdminResearchDossierPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const entryId = typeof params?.id === "string" ? params.id : "";

  const [entry, setEntry] = useState<ProductResearchEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Structured Dossier Fields
  const [productName, setProductName] = useState("");
  const [targetMarket, setTargetMarket] =
    useState<ResearchTargetMarket>("MA & FR");
  const [pillarCategory, setPillarCategory] = useState<string>(
    TEFLOOK_PILLAR_OPTIONS[0]
  );
  const [ageGroup, setAgeGroup] = useState<string>(TEFLOOK_TARGET_AGE.fr);
  const [status, setStatus] = useState<ResearchEntryStatus>("Idée");
  const [opportunityScore, setOpportunityScore] = useState("8");
  const [cogsMad, setCogsMad] = useState("0");
  const [sellingPriceMad, setSellingPriceMad] = useState("0");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [richNotesHtml, setRichNotesHtml] = useState("");
  const [winningHooks, setWinningHooks] = useState("");
  const [painPoints, setPainPoints] = useState("");
  const [supplierLinks, setSupplierLinks] = useState<LinkEntry[]>([]);
  const [competitorLinks, setCompetitorLinks] = useState<LinkEntry[]>([]);
  const [adLibraryLinks, setAdLibraryLinks] = useState<LinkEntry[]>([]);

  // Quick-add link inputs
  const [supInput, setSupInput] = useState({ label: "", url: "" });
  const [compInput, setCompInput] = useState({ label: "", url: "" });
  const [adInput, setAdInput] = useState({ label: "", url: "" });

  // Save / Export / Upload / Delete states
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState("");
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingKind, setExportingKind] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const thumbInputRef = useRef<HTMLInputElement | null>(null);
  const hydratedRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const loadEntry = useCallback(async () => {
    if (!entryId) return;
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch(
        `/api/research?id=${encodeURIComponent(entryId)}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.entry) {
        throw new Error(json?.error || "Dossier introuvable.");
      }

      const loaded = json.entry as ProductResearchEntry;
      setEntry(loaded);
      setProductName(loaded.product_name || "");
      setTargetMarket(loaded.target_market || "MA & FR");
      setPillarCategory(loaded.pillar_category || TEFLOOK_PILLAR_OPTIONS[0]);
      setAgeGroup(loaded.age_group || TEFLOOK_TARGET_AGE.fr);
      setStatus(loaded.status || "Idée");
      setOpportunityScore(String(loaded.opportunity_score ?? 7));
      setCogsMad(String(loaded.estimated_cogs_mad ?? 0));
      setSellingPriceMad(String(loaded.target_selling_price_mad ?? 0));
      setThumbnailUrl(loaded.thumbnail_url || "");
      setImageUrls(Array.isArray(loaded.image_urls) ? loaded.image_urls : []);
      setRichNotesHtml(loaded.rich_notes_html || "");
      setWinningHooks(loaded.winning_hooks || "");
      setPainPoints(loaded.customer_pain_points || "");
      setSupplierLinks(
        Array.isArray(loaded.supplier_links) ? loaded.supplier_links : []
      );
      setCompetitorLinks(
        Array.isArray(loaded.competitor_links) ? loaded.competitor_links : []
      );
      setAdLibraryLinks(
        Array.isArray(loaded.ad_library_links) ? loaded.ad_library_links : []
      );
      setDirty(false);
      hydratedRef.current = true;
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Impossible de charger ce dossier."
      );
    } finally {
      setLoading(false);
    }
  }, [entryId]);

  useEffect(() => {
    void loadEntry();
  }, [loadEntry]);

  const markDirty = () => {
    if (hydratedRef.current) setDirty(true);
  };

  const performSave = useCallback(
    async (silentAuto = false) => {
      if (!entryId || !productName.trim() || saving) return;
      setSaving(true);
      try {
        const res = await adminFetch("/api/research", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: entryId,
            product_name: productName.trim(),
            target_market: targetMarket,
            pillar_category: pillarCategory,
            age_group: ageGroup,
            status,
            opportunity_score: Math.min(
              10,
              Math.max(1, Number(opportunityScore) || 5)
            ),
            estimated_cogs_mad: Number(cogsMad) || 0,
            target_selling_price_mad: Number(sellingPriceMad) || 0,
            thumbnail_url: thumbnailUrl,
            image_urls: imageUrls,
            rich_notes_html: richNotesHtml,
            winning_hooks: winningHooks,
            customer_pain_points: painPoints,
            supplier_links: supplierLinks,
            competitor_links: competitorLinks,
            ad_library_links: adLibraryLinks,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || "Erreur sauvegarde dossier.");
        }
        if (json?.entry) setEntry(json.entry);
        setDirty(false);
        setLastSavedAt(
          new Date().toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        );
        if (!silentAuto) {
          showToast("Dossier enregistré.");
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Erreur de sauvegarde.",
          "error"
        );
      } finally {
        setSaving(false);
      }
    },
    [
      adLibraryLinks,
      ageGroup,
      cogsMad,
      competitorLinks,
      entryId,
      imageUrls,
      opportunityScore,
      painPoints,
      pillarCategory,
      productName,
      richNotesHtml,
      saving,
      sellingPriceMad,
      showToast,
      status,
      supplierLinks,
      targetMarket,
      thumbnailUrl,
      winningHooks,
    ]
  );

  // Auto-save after 1.8s pause
  useEffect(() => {
    if (!hydratedRef.current || !dirty) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      void performSave(true);
    }, 1800);
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [dirty, performSave]);

  // Ctrl+S shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void performSave(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [performSave]);

  async function handleThumbnailUpload(file: File) {
    if (!file.type.startsWith("image/")) return;
    setUploadingThumb(true);
    try {
      const compressed = await compressImage(file, {
        maxDimension: 1200,
        quality: 0.78,
        targetMaxBytes: 195 * 1024,
      });
      const fd = new FormData();
      fd.append("file", compressed.file);
      fd.append("entryId", entryId);
      const res = await adminFetch("/api/research/assets", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || "Upload échoué.");
      }
      setThumbnailUrl(data.url);
      markDirty();
      showToast(
        "Miniature enregistrée."
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur upload miniature.",
        "error"
      );
    } finally {
      setUploadingThumb(false);
    }
  }

  async function handleRemoveThumbnail() {
    if (!thumbnailUrl) return;
    try {
      const assetId = researchAssetIdFromUrl(thumbnailUrl);
      if (assetId) {
        const res = await adminFetch("/api/research/assets", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assetId, entryId }),
        });
        if (!res.ok && res.status !== 404) throw new Error("Impossible de supprimer l’image. Réessayez.");
      }
      setThumbnailUrl("");
      markDirty();
      showToast("Miniature supprimée.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Erreur suppression de la miniature.", "error");
    }
  }

  function addLinkToList(
    kind: "supplier" | "competitor" | "ad",
    e: React.FormEvent
  ) {
    e.preventDefault();
    const src =
      kind === "supplier"
        ? supInput
        : kind === "competitor"
        ? compInput
        : adInput;
    const rawUrl = src.url.trim();
    if (!rawUrl) return;
    const finalUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const item = { label: src.label.trim() || finalUrl, url: finalUrl };

    if (kind === "supplier") {
      setSupplierLinks((p) => [...p, item]);
      setSupInput({ label: "", url: "" });
    } else if (kind === "competitor") {
      setCompetitorLinks((p) => [...p, item]);
      setCompInput({ label: "", url: "" });
    } else {
      setAdLibraryLinks((p) => [...p, item]);
      setAdInput({ label: "", url: "" });
    }
    markDirty();
  }

  const buildSnapshotEntry = (): ProductResearchEntry => ({
    ...(entry || {
      id: entryId,
      google_trends_data: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
    id: entryId,
    product_name: productName.trim() || "Dossier Research",
    pillar_category: pillarCategory,
    target_market: targetMarket,
    age_group: ageGroup,
    status,
    opportunity_score: Math.min(10, Math.max(1, Number(opportunityScore) || 5)),
    thumbnail_url: thumbnailUrl,
    image_urls: imageUrls,
    rich_notes_html: richNotesHtml,
    supplier_links: supplierLinks,
    estimated_cogs_mad: Number(cogsMad) || 0,
    target_selling_price_mad: Number(sellingPriceMad) || 0,
    competitor_links: competitorLinks,
    ad_library_links: adLibraryLinks,
    winning_hooks: winningHooks,
    customer_pain_points: painPoints,
  });

  async function handleExport(kind: "pdf" | "html" | "word") {
    setExportMenuOpen(false);
    setExportingKind(kind);
    try {
      const snap = buildSnapshotEntry();
      if (kind === "pdf") {
        await printDossierAsPdf(snap);
      } else if (kind === "html") {
        await exportDossierAsHtml(snap);
        showToast("Dossier HTML autonome téléchargé avec images !");
      } else {
        await exportDossierAsWord(snap);
        showToast("Dossier Word (.doc) téléchargé avec images !");
      }
    } catch {
      showToast("Erreur lors de l'export du dossier.", "error");
    } finally {
      setExportingKind(null);
    }
  }

  async function handleDeleteEntry() {
    if (!entryId || deleting) return;
    setDeleting(true);
    try {
      const res = await adminFetch(
        `/api/research?id=${encodeURIComponent(entryId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Erreur suppression");
      router.push("/tl-k9x4m-control-7v2p/research");
    } catch {
      showToast("Impossible de supprimer le dossier.", "error");
      setDeleting(false);
    }
  }

  const { marginMad, marginPct } = useMemo(
    () =>
      computeEntryMargin({
        estimated_cogs_mad: Number(cogsMad) || 0,
        target_selling_price_mad: Number(sellingPriceMad) || 0,
      }),
    [cogsMad, sellingPriceMad]
  );

  if (loading) {
    return (
      <div className="py-24 grid place-items-center">
        <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
      </div>
    );
  }

  if (loadError || !entry) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <AlertTriangle size={34} className="mx-auto text-rose-500" />
        <h1 className="font-display text-xl font-bold">
          Dossier introuvable
        </h1>
        <p className="text-sm text-muted-foreground">{loadError}</p>
        <Link prefetch={false} href="/tl-k9x4m-control-7v2p/research">
          <Button className="bg-[#2A7B7B] text-white rounded-xl text-xs gap-1.5 cursor-pointer">
            <ArrowLeft size={14} />
            Retour au Hub Research
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4 md:space-y-5 md:pb-20">
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Playfair+Display:wght@600;700&family=Roboto+Mono:wght@400;500&display=swap"
      />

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

      {/* Top Sticky Action Bar */}
      <div className="flex flex-col gap-3 border-b border-border pb-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
        <div className="admin-page-actions flex flex-wrap items-center gap-3">
          <Link prefetch={false}
            href="/tl-k9x4m-control-7v2p/research"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-[#2A7B7B] hover:text-[#2A7B7B] transition"
          >
            <ArrowLeft size={14} />
            <span>Études marché</span>
          </Link>

          <span className="text-xs text-muted-foreground">
            {saving ? (
              <span className="inline-flex items-center gap-1 text-[#2A7B7B] font-semibold">
                <LoaderCircle size={12} className="animate-spin" />
                Sauvegarde...
              </span>
            ) : dirty ? (
              <span className="text-amber-600 font-semibold">
                Modifications en attente
              </span>
            ) : lastSavedAt ? (
              <span className="text-emerald-700 font-medium">
                Enregistré à {lastSavedAt}
              </span>
            ) : null}
          </span>
        </div>

        <div className="grid grid-cols-2 items-center gap-2 md:flex md:flex-wrap">
          <div className="relative">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(exportingKind)}
              onClick={() => setExportMenuOpen((v) => !v)}
              className="w-full rounded-xl text-xs gap-1.5 cursor-pointer md:w-auto"
            >
              {exportingKind ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Download size={14} className="text-[#2A7B7B]" />
              )}
              <span>Exporter</span>
              <ChevronDown size={13} />
            </Button>

            {exportMenuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1 w-56 md:left-auto md:right-0 rounded-2xl border border-border bg-card p-1.5 shadow-xl space-y-1 text-xs md:w-64">
                <button
                  type="button"
                  onClick={() => void handleExport("pdf")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-muted text-left font-semibold cursor-pointer"
                >
                  <Printer size={15} className="text-[#2A7B7B]" />
                  <div>
                    <p>Imprimer / PDF</p>
                    <p className="text-[10px] font-normal text-muted-foreground">
                      Images haute résolution
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport("html")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-muted text-left font-semibold cursor-pointer"
                >
                  <FileCode size={15} className="text-amber-600" />
                  <div>
                    <p>HTML autonome (.html)</p>
                    <p className="text-[10px] font-normal text-muted-foreground">
                      Images embarquées hors-ligne
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport("word")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-muted text-left font-semibold cursor-pointer"
                >
                  <FileText size={15} className="text-blue-600" />
                  <div>
                    <p>Document Word (.doc)</p>
                    <p className="text-[10px] font-normal text-muted-foreground">
                      Ouvre dans Word / Google Docs
                    </p>
                  </div>
                </button>
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmDeleteOpen(true)}
            className="rounded-xl text-xs text-rose-600 border-rose-200 hover:bg-rose-50 gap-1 cursor-pointer"
          >
            <Trash2 size={14} />
            <span>Supprimer</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void performSave(false)}
            className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs gap-1.5 cursor-pointer"
          >
            {saving ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            <span>Enregistrer</span>
          </Button>
        </div>
      </div>

      {/* Top Structured Dossier Header */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row gap-4 items-start">
          {/* Thumbnail */}
          <div className="relative shrink-0">
            <input
              ref={thumbInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void handleThumbnailUpload(f);
              }}
              className="hidden"
            />
            {thumbnailUrl ? (
              <div className="relative size-24 rounded-2xl overflow-hidden border border-border group">
                <img
                  src={thumbnailUrl}
                  alt={productName}
                  className="size-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => void handleRemoveThumbnail()}
                  className="absolute top-1 right-1 size-6 rounded-full bg-rose-600 text-white grid place-items-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
                  title="Supprimer miniature"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploadingThumb}
                onClick={() => thumbInputRef.current?.click()}
                className="size-24 rounded-2xl border-2 border-dashed border-border hover:border-[#2A7B7B] bg-muted/30 grid place-items-center text-muted-foreground hover:text-[#2A7B7B] transition cursor-pointer"
                title="Ajouter une miniature"
              >
                {uploadingThumb ? (
                  <LoaderCircle size={20} className="animate-spin" />
                ) : (
                  <ImagePlus size={20} />
                )}
              </button>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-3 w-full">
            <input
              type="text"
              value={productName}
              onChange={(e) => {
                setProductName(e.target.value);
                markDirty();
              }}
              placeholder="Nom du produit / dossier..."
              className="w-full font-display text-2xl sm:text-3xl font-black text-foreground bg-transparent outline-none border-b border-transparent focus:border-[#2A7B7B]/40 pb-1"
            />

            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-muted-foreground mb-1">
                  Marché
                </label>
                <select
                  value={targetMarket}
                  onChange={(e) => {
                    setTargetMarket(e.target.value as ResearchTargetMarket);
                    markDirty();
                  }}
                  className="w-full h-9 px-2 rounded-xl border border-border bg-background font-semibold"
                >
                  {RESEARCH_MARKETS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-2">
                <label className="block font-bold text-muted-foreground mb-1">
                  Pilier TefLook
                </label>
                <select
                  value={pillarCategory}
                  onChange={(e) => {
                    setPillarCategory(e.target.value);
                    markDirty();
                  }}
                  className="w-full h-9 px-2 rounded-xl border border-border bg-background font-semibold"
                >
                  {!(TEFLOOK_PILLAR_OPTIONS as readonly string[]).includes(pillarCategory) &&
                    <option value={pillarCategory}>{pillarCategory || "Sans pilier"}</option>}
                  {TEFLOOK_PILLAR_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-muted-foreground mb-1">
                  Âge
                </label>
                <select
                  value={ageGroup}
                  onChange={(e) => {
                    setAgeGroup(e.target.value);
                    markDirty();
                  }}
                  className="w-full h-9 px-2 rounded-xl border border-border bg-background font-semibold"
                >
                  {!(RESEARCH_AGE_GROUPS as readonly string[]).includes(ageGroup) &&
                    <option value={ageGroup}>{ageGroup}</option>}
                  {RESEARCH_AGE_GROUPS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-muted-foreground mb-1">
                  Statut
                </label>
                <select
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value as ResearchEntryStatus);
                    markDirty();
                  }}
                  className="w-full h-9 px-2 rounded-xl border border-border bg-background font-semibold"
                >
                  {RESEARCH_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-muted-foreground mb-1">
                  Score (/10)
                </label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={opportunityScore}
                  onChange={(e) => {
                    setOpportunityScore(e.target.value);
                    markDirty();
                  }}
                  className="w-full h-9 px-2.5 rounded-xl border border-border bg-background font-black text-emerald-700"
                />
              </div>
            </div>
          </div>
        </div>

        {/* COGS & Net Margin Strip + Hooks & Pain Points */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-border text-xs">
          <div className="rounded-xl border border-border bg-muted/25 p-3 space-y-2">
            <span className="font-bold text-foreground block">
              Calculateur COGS &amp; Marge Nette
            </span>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-muted-foreground mb-0.5">
                  COGS estimé (MAD)
                </label>
                <input
                  type="number"
                  min="0"
                  value={cogsMad}
                  onChange={(e) => {
                    setCogsMad(e.target.value);
                    markDirty();
                  }}
                  className="w-full h-8 px-2.5 rounded-lg border border-border bg-background font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] text-muted-foreground mb-0.5">
                  Prix Vente cible (MAD)
                </label>
                <input
                  type="number"
                  min="0"
                  value={sellingPriceMad}
                  onChange={(e) => {
                    setSellingPriceMad(e.target.value);
                    markDirty();
                  }}
                  className="w-full h-8 px-2.5 rounded-lg border border-border bg-background font-bold text-[#2A7B7B]"
                />
              </div>
            </div>
            <div className="pt-1 flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground">Marge unitaire :</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-extrabold",
                  marginPct >= 50
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/15 text-amber-700"
                )}
              >
                +{marginMad} MAD ({marginPct}%)
              </span>
            </div>
          </div>

          <div>
            <label className="block font-bold mb-1">
              Winning Hooks (Angles Vidéo / Ads)
            </label>
            <textarea
              rows={3}
              value={winningHooks}
              onChange={(e) => {
                setWinningHooks(e.target.value);
                markDirty();
              }}
              placeholder="Hooks accrocheurs FR / Darija..."
              className="w-full p-2.5 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
            />
          </div>

          <div>
            <label className="block font-bold mb-1">
              Customer Pain Points (Besoins Parents)
            </label>
            <textarea
              rows={3}
              value={painPoints}
              onChange={(e) => {
                setPainPoints(e.target.value);
                markDirty();
              }}
              placeholder="Problèmes parentaux résolus..."
              className="w-full p-2.5 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
            />
          </div>
        </div>
      </div>

      {/* Google Docs-style Rich Text Editor backed by Project 2 (`research-assets`) */}
      <ResearchRichEditor
        researchId={entryId}
        uploadEndpoint="/api/research/assets"
        valueHtml={richNotesHtml}
        coverImageUrl={thumbnailUrl}
        onChangeHtml={(nextHtml, detectedImgs) => {
          setRichNotesHtml(nextHtml);
          setImageUrls(detectedImgs);
          if (!thumbnailUrl && detectedImgs[0]) {
            setThumbnailUrl(detectedImgs[0]);
          }
          markDirty();
        }}
        onChangeCoverImage={(url) => {
          setThumbnailUrl(url);
          markDirty();
          showToast("Miniature du dossier mise à jour !");
        }}
        onUploadNotify={showToast}
      />

      {/* Structured Reference Links Managers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 items-start gap-3 text-xs">
        {/* Suppliers */}
        <AdminCollapsibleSection title="Liens fournisseurs" icon={Factory} count={String(supplierLinks.length)}
          contentClassName="space-y-3">
          <ul className="space-y-1.5">
            {supplierLinks.map((lnk, idx) => (
              <li
                key={`${lnk.url}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-muted/35 px-2.5 py-1.5"
              >
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#2A7B7B] hover:underline truncate"
                >
                  <span className="truncate">{lnk.label || lnk.url}</span>
                  <ExternalLink size={11} className="shrink-0" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setSupplierLinks((p) => p.filter((_, i) => i !== idx));
                    markDirty();
                  }}
                  className="text-rose-600 hover:opacity-75 cursor-pointer shrink-0"
                >
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => addLinkToList("supplier", e)}
            className="space-y-1.5 pt-2 border-t border-border"
          >
            <input
              type="text"
              value={supInput.label}
              onChange={(e) =>
                setSupInput((p) => ({ ...p, label: e.target.value }))
              }
              placeholder="Nom fournisseur (ex: Alibaba)"
              className="w-full h-8 px-2.5 rounded-lg border border-border bg-background outline-none"
            />
            <div className="flex gap-1.5">
              <input
                type="url"
                required
                value={supInput.url}
                onChange={(e) =>
                  setSupInput((p) => ({ ...p, url: e.target.value }))
                }
                placeholder="https://..."
                className="flex-1 h-8 px-2.5 rounded-lg border border-border bg-background outline-none"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                className="h-8 rounded-lg px-2.5 cursor-pointer"
              >
                <Plus size={13} />
              </Button>
            </div>
          </form>
        </AdminCollapsibleSection>

        {/* Competitors */}
        <AdminCollapsibleSection title="Liens concurrents" icon={Store} tone="ochre" count={String(competitorLinks.length)}
          contentClassName="space-y-3">
          <ul className="space-y-1.5">
            {competitorLinks.map((lnk, idx) => (
              <li
                key={`${lnk.url}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-muted/35 px-2.5 py-1.5"
              >
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline truncate"
                >
                  <span className="truncate">{lnk.label || lnk.url}</span>
                  <ExternalLink size={11} className="shrink-0" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setCompetitorLinks((p) => p.filter((_, i) => i !== idx));
                    markDirty();
                  }}
                  className="text-rose-600 hover:opacity-75 cursor-pointer shrink-0"
                >
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => addLinkToList("competitor", e)}
            className="space-y-1.5 pt-2 border-t border-border"
          >
            <input
              type="text"
              value={compInput.label}
              onChange={(e) =>
                setCompInput((p) => ({ ...p, label: e.target.value }))
              }
              placeholder="Boutique / Marque concurrente"
              className="w-full h-8 px-2.5 rounded-lg border border-border bg-background outline-none"
            />
            <div className="flex gap-1.5">
              <input
                type="url"
                required
                value={compInput.url}
                onChange={(e) =>
                  setCompInput((p) => ({ ...p, url: e.target.value }))
                }
                placeholder="https://..."
                className="flex-1 h-8 px-2.5 rounded-lg border border-border bg-background outline-none"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                className="h-8 rounded-lg px-2.5 cursor-pointer"
              >
                <Plus size={13} />
              </Button>
            </div>
          </form>
        </AdminCollapsibleSection>

        {/* Ad Library */}
        <AdminCollapsibleSection title="Bibliothèque publicitaire Meta / TikTok" icon={Megaphone} tone="coral"
          count={String(adLibraryLinks.length)} contentClassName="space-y-3">
          <ul className="space-y-1.5">
            {adLibraryLinks.map((lnk, idx) => (
              <li
                key={`${lnk.url}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-muted/35 px-2.5 py-1.5"
              >
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#F47B56] hover:underline truncate"
                >
                  <span className="truncate">{lnk.label || lnk.url}</span>
                  <ExternalLink size={11} className="shrink-0" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setAdLibraryLinks((p) => p.filter((_, i) => i !== idx));
                    markDirty();
                  }}
                  className="text-rose-600 hover:opacity-75 cursor-pointer shrink-0"
                >
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => addLinkToList("ad", e)}
            className="space-y-1.5 pt-2 border-t border-border"
          >
            <input
              type="text"
              value={adInput.label}
              onChange={(e) =>
                setAdInput((p) => ({ ...p, label: e.target.value }))
              }
              placeholder="Ex: Meta Ad Library MA"
              className="w-full h-8 px-2.5 rounded-lg border border-border bg-background outline-none"
            />
            <div className="flex gap-1.5">
              <input
                type="url"
                required
                value={adInput.url}
                onChange={(e) =>
                  setAdInput((p) => ({ ...p, url: e.target.value }))
                }
                placeholder="https://..."
                className="flex-1 h-8 px-2.5 rounded-lg border border-border bg-background outline-none"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                className="h-8 rounded-lg px-2.5 cursor-pointer"
              >
                <Plus size={13} />
              </Button>
            </div>
          </form>
        </AdminCollapsibleSection>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="size-10 rounded-full bg-rose-500/15 grid place-items-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">
                  Supprimer ce dossier définitivement ?
                </h3>
                <p className="text-xs text-muted-foreground">
                  &quot;{productName}&quot; et toutes les images associées seront supprimés.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmDeleteOpen(false)}
                className="rounded-xl text-xs cursor-pointer"
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteEntry()}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                {deleting ? "Suppression..." : "Oui, supprimer"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
