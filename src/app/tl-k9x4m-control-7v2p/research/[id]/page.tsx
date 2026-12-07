"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode,
  FileText,
  Link2,
  LoaderCircle,
  Plus,
  Printer,
  Save,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResearchRichEditor } from "@/components/admin/ResearchRichEditor";
import {
  exportResearchDocAsHtml,
  exportResearchDocAsWord,
  getDocumentHtmlContent,
  PIPELINE_STAGES,
  printResearchDocAsPdf,
  RESEARCH_MIGRATION_SQL,
  type BrandResearchItem,
  type PipelineStage,
  type PriorityLevel,
  type ResearchReferenceLink,
  type ResearchTab,
} from "@/lib/research-doc-utils";
import { cn } from "@/lib/utils";

export default function AdminResearchDocumentPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const docId = typeof params?.id === "string" ? params.id : "";

  const [item, setItem] = useState<BrandResearchItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [needsColumnsMigration, setNeedsColumnsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Editable fields
  const [title, setTitle] = useState("");
  const [tabType, setTabType] = useState<ResearchTab>("market_research");
  const [categoryTag, setCategoryTag] = useState("");
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>("idee");
  const [priority, setPriority] = useState<PriorityLevel>("medium");
  const [targetCogs, setTargetCogs] = useState("0");
  const [targetPrice, setTargetPrice] = useState("0");
  const [supplierNotes, setSupplierNotes] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [contentHtml, setContentHtml] = useState("");
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [references, setReferences] = useState<ResearchReferenceLink[]>([]);

  // Quick add reference inputs
  const [newRefLabel, setNewRefLabel] = useState("");
  const [newRefUrl, setNewRefUrl] = useState("");

  // Save / Auto-save / Export / Delete states
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string>("");
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingType, setExportingType] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingDoc, setDeletingDoc] = useState(false);

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const hydratedRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  const loadDocument = useCallback(async () => {
    if (!docId) return;
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch(
        `/api/admin/research?id=${encodeURIComponent(docId)}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.item) {
        throw new Error(json?.error || "Document introuvable.");
      }

      const loaded = json.item as BrandResearchItem;
      setItem(loaded);
      setNeedsColumnsMigration(Boolean(json?.needsColumnsMigration));

      setTitle(loaded.title || "");
      setTabType(loaded.tab_type || "market_research");
      setCategoryTag(loaded.category_tag || "");
      setPipelineStage(loaded.pipeline_stage || "idee");
      setPriority(loaded.priority || "medium");
      setTargetCogs(String(loaded.target_cogs_mad ?? 0));
      setTargetPrice(String(loaded.target_price_mad ?? 0));
      setSupplierNotes(loaded.supplier_notes || "");
      setSourceUrl(loaded.source_url || "");
      setContentHtml(getDocumentHtmlContent(loaded));
      setImageUrls(Array.isArray(loaded.image_urls) ? loaded.image_urls : []);
      setCoverImageUrl(loaded.cover_image_url || "");
      setReferences(
        Array.isArray(loaded.references_json) ? loaded.references_json : []
      );
      setDirty(false);
      hydratedRef.current = true;
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Impossible de charger ce document."
      );
    } finally {
      setLoading(false);
    }
  }, [docId]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  const performSave = useCallback(
    async (silentAuto = false) => {
      if (!docId || !title.trim() || saving) return;
      setSaving(true);
      try {
        const res = await fetch("/api/admin/research", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: docId,
            tab_type: tabType,
            title: title.trim(),
            category_tag: categoryTag.trim(),
            pipeline_stage: pipelineStage,
            priority,
            target_cogs_mad: Number(targetCogs) || 0,
            target_price_mad: Number(targetPrice) || 0,
            supplier_notes: supplierNotes.trim(),
            source_url: sourceUrl.trim(),
            content_html: contentHtml,
            image_urls: imageUrls,
            cover_image_url: coverImageUrl,
            references_json: references,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || "Erreur lors de l'enregistrement.");
        }

        if (json?.item) {
          setItem(json.item);
        }
        setNeedsColumnsMigration(Boolean(json?.needsColumnsMigration));
        setDirty(false);
        setLastSavedAt(
          new Date().toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        );
        if (!silentAuto) {
          showToast("Document enregistré dans Supabase !");
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : "Erreur lors de la sauvegarde.",
          "error"
        );
      } finally {
        setSaving(false);
      }
    },
    [
      categoryTag,
      contentHtml,
      coverImageUrl,
      docId,
      imageUrls,
      pipelineStage,
      priority,
      references,
      saving,
      showToast,
      sourceUrl,
      supplierNotes,
      tabType,
      targetCogs,
      targetPrice,
      title,
    ]
  );

  // Debounced auto-save whenever edits pause for 1.8s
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

  const markDirty = () => {
    if (hydratedRef.current) setDirty(true);
  };

  const buildCurrentSnapshotItem = (): BrandResearchItem => ({
    ...(item || {
      id: docId,
      created_at: new Date().toISOString(),
      content_notes: "",
    }),
    id: docId,
    tab_type: tabType,
    title: title.trim() || "Document TefLook",
    category_tag: categoryTag.trim(),
    pipeline_stage: pipelineStage,
    priority,
    target_cogs_mad: Number(targetCogs) || 0,
    target_price_mad: Number(targetPrice) || 0,
    supplier_notes: supplierNotes.trim(),
    source_url: sourceUrl.trim(),
    content_html: contentHtml,
    image_urls: imageUrls,
    cover_image_url: coverImageUrl,
    references_json: references,
    updated_at: new Date().toISOString(),
  });

  const handleExport = async (kind: "pdf" | "html" | "word") => {
    setExportMenuOpen(false);
    setExportingType(kind);
    try {
      const snapshot = buildCurrentSnapshotItem();
      if (kind === "pdf") {
        await printResearchDocAsPdf({
          item: snapshot,
          html: contentHtml,
          references,
        });
      } else if (kind === "html") {
        await exportResearchDocAsHtml({
          item: snapshot,
          html: contentHtml,
          references,
        });
        showToast("Document HTML autonome téléchargé avec ses images !");
      } else {
        await exportResearchDocAsWord({
          item: snapshot,
          html: contentHtml,
          references,
        });
        showToast("Document Word (.doc) téléchargé avec ses images !");
      }
    } catch {
      showToast("Erreur lors de l'exportation du document.", "error");
    } finally {
      setExportingType(null);
    }
  };

  const handleDeleteDocument = async () => {
    if (!docId || deletingDoc) return;
    setDeletingDoc(true);
    try {
      const res = await fetch(
        `/api/admin/research?id=${encodeURIComponent(docId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Échec suppression.");
      router.push(`/tl-k9x4m-control-7v2p/research?tab=${tabType}`);
    } catch {
      showToast("Impossible de supprimer ce document.", "error");
      setDeletingDoc(false);
    }
  };

  const handleAddReference = (e: React.FormEvent) => {
    e.preventDefault();
    const rawUrl = newRefUrl.trim();
    if (!rawUrl) return;
    const normalizedUrl = /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : `https://${rawUrl}`;
    const label = newRefLabel.trim() || normalizedUrl;
    setReferences((prev) => [
      ...prev,
      {
        id: `ref-${Date.now()}`,
        label,
        url: normalizedUrl,
      },
    ]);
    setNewRefLabel("");
    setNewRefUrl("");
    markDirty();
  };

  const marginMad = useMemo(
    () => Math.max(0, (Number(targetPrice) || 0) - (Number(targetCogs) || 0)),
    [targetCogs, targetPrice]
  );
  const marginPct = useMemo(
    () =>
      Number(targetPrice) > 0
        ? Math.round((marginMad / Number(targetPrice)) * 100)
        : 0,
    [marginMad, targetPrice]
  );

  if (loading) {
    return (
      <div className="py-24 grid place-items-center">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
          <p className="text-xs font-medium">Ouverture du document...</p>
        </div>
      </div>
    );
  }

  if (loadError || !item) {
    return (
      <div className="max-w-xl mx-auto py-16 space-y-4 text-center">
        <AlertTriangle size={34} className="mx-auto text-rose-500" />
        <h1 className="font-display text-xl font-bold">
          Document introuvable
        </h1>
        <p className="text-sm text-muted-foreground">
          {loadError || "Cette fiche de recherche n'existe plus."}
        </p>
        <Link href="/tl-k9x4m-control-7v2p/research">
          <Button className="bg-[#2A7B7B] hover:bg-[#226666] text-white rounded-xl text-xs gap-1.5 cursor-pointer">
            <ArrowLeft size={14} />
            Retour aux recherches
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-20">
      {/* Ensure rich font families load smoothly inside the Google Docs paper */}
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

      {/* Top Breadcrumb + Save + Export Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/tl-k9x4m-control-7v2p/research?tab=${tabType}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-[#2A7B7B] hover:text-[#2A7B7B] transition"
          >
            <ArrowLeft size={14} />
            <span>Retour aux recherches</span>
          </Link>

          <span className="text-xs text-muted-foreground">
            {saving ? (
              <span className="inline-flex items-center gap-1 text-[#2A7B7B] font-semibold">
                <LoaderCircle size={12} className="animate-spin" />
                Sauvegarde...
              </span>
            ) : dirty ? (
              <span className="text-amber-600 font-semibold">
                Modifications non enregistrées
              </span>
            ) : lastSavedAt ? (
              <span className="text-emerald-700 font-medium">
                Enregistré à {lastSavedAt}
              </span>
            ) : (
              <span>Document prêt</span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Export Dropdown */}
          <div className="relative">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(exportingType)}
              onClick={() => setExportMenuOpen((v) => !v)}
              className="rounded-xl text-xs gap-1.5 cursor-pointer"
            >
              {exportingType ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Download size={14} className="text-[#2A7B7B]" />
              )}
              <span>Exporter le document</span>
              <ChevronDown size={13} />
            </Button>

            {exportMenuOpen && (
              <div className="absolute right-0 top-10 z-30 w-64 rounded-2xl border border-border bg-card p-1.5 shadow-xl space-y-1 text-xs">
                <button
                  type="button"
                  onClick={() => void handleExport("pdf")}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-muted text-left font-semibold cursor-pointer"
                >
                  <Printer size={15} className="text-[#2A7B7B]" />
                  <div>
                    <p>Imprimer / Sauver en PDF</p>
                    <p className="text-[10px] font-normal text-muted-foreground">
                      Mise en page propre + images préchargées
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
                    <p>Télécharger HTML autonome (.html)</p>
                    <p className="text-[10px] font-normal text-muted-foreground">
                      Images intégrées pour lecture hors-ligne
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
                    <p>Télécharger Document Word (.doc)</p>
                    <p className="text-[10px] font-normal text-muted-foreground">
                      Compatible MS Word / Docs avec images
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
            <span className="hidden sm:inline">Supprimer</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void performSave(false)}
            className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs gap-1.5 cursor-pointer shadow-xs"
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

      {needsColumnsMigration && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <Database size={15} />
            <span>
              Colonnes rich-doc non migrées — exécutez{" "}
              <code className="font-mono font-bold">
                20261207030000_research_rich_docs_and_storage.sql
              </code>{" "}
              dans Supabase pour activer `image_urls`, `references_json` et{" "}
              <code>research-assets</code>.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(RESEARCH_MIGRATION_SQL);
              setCopiedSql(true);
              setTimeout(() => setCopiedSql(false), 2500);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white px-2.5 py-1 font-bold cursor-pointer"
          >
            <Copy size={12} />
            {copiedSql ? "Copié !" : "Copier SQL"}
          </button>
        </div>
      )}

      {/* Document Title & Metadata Card */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
        <input
          type="text"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            markDirty();
          }}
          placeholder="Titre du document..."
          className="w-full font-display text-2xl sm:text-3xl font-black text-foreground bg-transparent outline-none border-b border-transparent focus:border-[#2A7B7B]/40 pb-1"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-bold text-muted-foreground mb-1">
              Espace
            </label>
            <select
              value={tabType}
              onChange={(e) => {
                setTabType(e.target.value as ResearchTab);
                markDirty();
              }}
              className="w-full h-9 px-2.5 rounded-xl border border-border bg-background font-semibold"
            >
              <option value="market_research">Market Research</option>
              <option value="product_development">Product Development</option>
            </select>
          </div>

          <div>
            <label className="block font-bold text-muted-foreground mb-1">
              {tabType === "market_research" ? "Catégorie" : "Pilier visé"}
            </label>
            <input
              type="text"
              value={categoryTag}
              onChange={(e) => {
                setCategoryTag(e.target.value);
                markDirty();
              }}
              className="w-full h-9 px-2.5 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
            />
          </div>

          <div>
            <label className="block font-bold text-muted-foreground mb-1">
              Priorité
            </label>
            <select
              value={priority}
              onChange={(e) => {
                setPriority(e.target.value as PriorityLevel);
                markDirty();
              }}
              className="w-full h-9 px-2.5 rounded-xl border border-border bg-background font-semibold"
            >
              <option value="high">Haute</option>
              <option value="medium">Moyenne</option>
              <option value="low">Veille / Basse</option>
            </select>
          </div>

          <div>
            <label className="block font-bold text-muted-foreground mb-1">
              Source principale
            </label>
            <div className="flex items-center gap-1">
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => {
                  setSourceUrl(e.target.value);
                  markDirty();
                }}
                placeholder="https://..."
                className="w-full h-9 px-2.5 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
              />
              {sourceUrl && (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="size-9 rounded-xl border border-border grid place-items-center text-[#2A7B7B] hover:bg-muted shrink-0"
                  title="Ouvrir la source"
                >
                  <ExternalLink size={14} />
                </a>
              )}
            </div>
          </div>
        </div>

        {tabType === "product_development" && (
          <div className="pt-3 border-t border-border grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-bold text-muted-foreground mb-1">
                Étape Pipeline
              </label>
              <select
                value={pipelineStage}
                onChange={(e) => {
                  setPipelineStage(e.target.value as PipelineStage);
                  markDirty();
                }}
                className="w-full h-9 px-2.5 rounded-xl border border-border bg-background font-semibold"
              >
                {PIPELINE_STAGES.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-muted-foreground mb-1">
                COGS cible (MAD)
              </label>
              <input
                type="number"
                min="0"
                value={targetCogs}
                onChange={(e) => {
                  setTargetCogs(e.target.value);
                  markDirty();
                }}
                className="w-full h-9 px-2.5 rounded-xl border border-border bg-background font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-muted-foreground mb-1">
                Prix vente cible (MAD) — Marge +{marginMad} ({marginPct}%)
              </label>
              <input
                type="number"
                min="0"
                value={targetPrice}
                onChange={(e) => {
                  setTargetPrice(e.target.value);
                  markDirty();
                }}
                className="w-full h-9 px-2.5 rounded-xl border border-border bg-background font-bold text-[#2A7B7B]"
              />
            </div>
            <div>
              <label className="block font-bold text-muted-foreground mb-1">
                Fournisseurs / MOQ / Matériaux
              </label>
              <input
                type="text"
                value={supplierNotes}
                onChange={(e) => {
                  setSupplierNotes(e.target.value);
                  markDirty();
                }}
                placeholder="Ex: Atelier bois Salé..."
                className="w-full h-9 px-2.5 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Google Docs-style Rich Text Document Editor */}
      <ResearchRichEditor
        researchId={docId}
        valueHtml={contentHtml}
        coverImageUrl={coverImageUrl}
        onChangeHtml={(nextHtml, detectedImgs) => {
          setContentHtml(nextHtml);
          setImageUrls(detectedImgs);
          if (coverImageUrl && !detectedImgs.includes(coverImageUrl)) {
            setCoverImageUrl(detectedImgs[0] || "");
          } else if (!coverImageUrl && detectedImgs[0]) {
            setCoverImageUrl(detectedImgs[0]);
          }
          markDirty();
        }}
        onChangeCoverImage={(url) => {
          setCoverImageUrl(url);
          markDirty();
          showToast("Image de couverture sélectionnée !");
        }}
        onUploadNotify={showToast}
      />

      {/* Références & Sources Section */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 size={17} className="text-[#2A7B7B]" />
            <h2 className="font-display text-base font-bold text-foreground">
              Références &amp; Sources ({references.length})
            </h2>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Liens cliquables conservés dans les exports PDF, HTML et Word
          </span>
        </div>

        {references.length > 0 && (
          <ul className="space-y-2">
            {references.map((ref) => (
              <li
                key={ref.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/25 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <a
                    href={ref.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-bold text-[#2A7B7B] hover:underline truncate max-w-full"
                  >
                    <span>{ref.label}</span>
                    <ExternalLink size={12} className="shrink-0" />
                  </a>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {ref.url}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReferences((prev) => prev.filter((r) => r.id !== ref.id));
                    markDirty();
                  }}
                  className="size-7 rounded-lg text-rose-600 hover:bg-rose-50 grid place-items-center cursor-pointer shrink-0"
                  title="Supprimer cette référence"
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={handleAddReference}
          className="flex flex-col sm:flex-row gap-2 text-xs"
        >
          <input
            type="text"
            value={newRefLabel}
            onChange={(e) => setNewRefLabel(e.target.value)}
            placeholder="Nom de la source (ex: Concurrent Instagram / Étude HCP)"
            className="h-9 px-3 rounded-xl border border-border bg-background flex-1 outline-none focus:border-[#2A7B7B]"
          />
          <input
            type="url"
            required
            value={newRefUrl}
            onChange={(e) => setNewRefUrl(e.target.value)}
            placeholder="https://..."
            className="h-9 px-3 rounded-xl border border-border bg-background flex-1 outline-none focus:border-[#2A7B7B]"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className="h-9 rounded-xl text-xs gap-1 border-[#2A7B7B]/40 text-[#2A7B7B] hover:bg-[#2A7B7B]/10 cursor-pointer"
          >
            <Plus size={14} />
            Ajouter lien
          </Button>
        </form>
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
                  Supprimer définitivement ce document ?
                </h3>
                <p className="text-xs text-muted-foreground">
                  &quot;{title}&quot; et toutes ses images dans{" "}
                  <code>research-assets</code> seront supprimés de façon irréversible.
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
                disabled={deletingDoc}
                onClick={() => void handleDeleteDocument()}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                {deletingDoc ? "Suppression..." : "Oui, supprimer"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
