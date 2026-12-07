"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Lightbulb,
  Link2,
  LoaderCircle,
  PackageCheck,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getDocumentCoverImage,
  MARKET_TAGS,
  PIPELINE_STAGES,
  PRIORITY_BADGES,
  RESEARCH_MIGRATION_SQL,
  stripHtmlToText,
  type BrandResearchItem,
  type PipelineStage,
  type PriorityLevel,
  type ResearchTab,
} from "@/lib/research-doc-utils";
import { cn } from "@/lib/utils";

const BASE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS public.brand_research_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tab_type TEXT NOT NULL DEFAULT 'market_research' CHECK (tab_type IN ('market_research', 'product_development')),
  title TEXT NOT NULL,
  category_tag TEXT NOT NULL DEFAULT '',
  pipeline_stage TEXT NOT NULL DEFAULT 'idee' CHECK (pipeline_stage IN ('idee', 'prototype', 'packaging', 'pret_lancement')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  target_cogs_mad NUMERIC(10, 2) NOT NULL DEFAULT 0,
  target_price_mad NUMERIC(10, 2) NOT NULL DEFAULT 0,
  supplier_notes TEXT NOT NULL DEFAULT '',
  content_notes TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL DEFAULT '',
  image_urls TEXT[] NOT NULL DEFAULT '{}'::text[],
  cover_image_url TEXT NOT NULL DEFAULT '',
  references_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

export default function AdminResearchPage() {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<ResearchTab>("market_research");
  const [items, setItems] = useState<BrandResearchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [needsColumnsMigration, setNeedsColumnsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [stageFilter, setStageFilter] = useState<PipelineStage | "all">("all");
  const [tagFilter, setTagFilter] = useState<string>("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<BrandResearchItem | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const [form, setForm] = useState({
    tab_type: "market_research" as ResearchTab,
    title: "",
    category_tag: "Insight Parents",
    pipeline_stage: "idee" as PipelineStage,
    priority: "high" as PriorityLevel,
    target_cogs_mad: "45",
    target_price_mad: "199",
    supplier_notes: "",
    content_notes: "",
    source_url: "",
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      if (t === "product_development" || t === "market_research") {
        setActiveTab(t);
      }
    }
  }, []);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/research", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      setItems(Array.isArray(json?.items) ? json.items : []);
      setNeedsMigration(Boolean(json?.needsMigration));
      setNeedsColumnsMigration(Boolean(json?.needsColumnsMigration));
    } catch {
      showToast("Erreur lors du chargement Brand Lab Research.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  function openCreateModal() {
    setForm({
      tab_type: activeTab,
      title: "",
      category_tag:
        activeTab === "market_research" ? "Insight Parents" : "Discipline",
      pipeline_stage: "idee",
      priority: "high",
      target_cogs_mad: "45",
      target_price_mad: "199",
      supplier_notes: "",
      content_notes: "",
      source_url: "",
    });
    setModalOpen(true);
  }

  async function handleCreateAndOpen(
    e: React.FormEvent,
    openEditorAfterCreate = true
  ) {
    e.preventDefault();
    if (!form.title.trim() || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tab_type: form.tab_type,
          title: form.title.trim(),
          category_tag: form.category_tag.trim(),
          pipeline_stage: form.pipeline_stage,
          priority: form.priority,
          target_cogs_mad: Number(form.target_cogs_mad) || 0,
          target_price_mad: Number(form.target_price_mad) || 0,
          supplier_notes: form.supplier_notes.trim(),
          content_notes: form.content_notes.trim(),
          source_url: form.source_url.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.needsMigration) setNeedsMigration(true);
        throw new Error(json?.error || "Erreur sauvegarde.");
      }

      setModalOpen(false);
      const createdId = json?.item?.id;
      if (openEditorAfterCreate && createdId) {
        router.push(`/tl-k9x4m-control-7v2p/research/${createdId}`);
        return;
      }

      showToast("Nouveau document ajouté au Brand Lab !");
      await loadItems();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors de la création.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAdvanceStage(
    e: React.MouseEvent,
    item: BrandResearchItem
  ) {
    e.preventDefault();
    e.stopPropagation();
    const order: PipelineStage[] = [
      "idee",
      "prototype",
      "packaging",
      "pret_lancement",
    ];
    const nextStage =
      order[Math.min(order.length - 1, order.indexOf(item.pipeline_stage) + 1)];
    if (nextStage === item.pipeline_stage) return;
    try {
      const res = await fetch("/api/admin/research", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, pipeline_stage: nextStage }),
      });
      if (!res.ok) throw new Error("Échec mise à jour étape.");
      showToast("Étape du pipeline mise à jour !");
      await loadItems();
    } catch {
      showToast("Impossible de changer l'étape.", "error");
    }
  }

  async function handleConfirmDelete() {
    if (!itemToDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/admin/research?id=${encodeURIComponent(itemToDelete.id)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Échec suppression.");
      const removedImgs = Array.isArray(json?.deletedStoragePaths)
        ? json.deletedStoragePaths.length
        : 0;
      setItemToDelete(null);
      showToast(
        removedImgs > 0
          ? `Document supprimé (${removedImgs} image(s) effacée(s) du Storage).`
          : "Document supprimé."
      );
      await loadItems();
    } catch {
      showToast("Impossible de supprimer le document.", "error");
    } finally {
      setDeleting(false);
    }
  }

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((it) => {
      if (it.tab_type !== activeTab) return false;
      if (
        activeTab === "product_development" &&
        stageFilter !== "all" &&
        it.pipeline_stage !== stageFilter
      ) {
        return false;
      }
      if (
        activeTab === "market_research" &&
        tagFilter !== "all" &&
        it.category_tag !== tagFilter
      ) {
        return false;
      }
      if (!q) return true;
      const plainExcerpt = stripHtmlToText(
        it.content_html || it.content_notes
      ).toLowerCase();
      return (
        it.title.toLowerCase().includes(q) ||
        it.category_tag.toLowerCase().includes(q) ||
        plainExcerpt.includes(q) ||
        it.supplier_notes.toLowerCase().includes(q)
      );
    });
  }, [items, activeTab, stageFilter, tagFilter, searchTerm]);

  const marketCount = items.filter((i) => i.tab_type === "market_research").length;
  const devCount = items.filter(
    (i) => i.tab_type === "product_development"
  ).length;

  return (
    <div className="space-y-6 max-w-6xl">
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

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
              <FlaskConical size={26} className="text-[#2A7B7B]" />
              <span>Business &amp; Market Research</span>
            </h1>
            <span className="rounded-full bg-amber-400/20 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold">
              Rich Docs Hub
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Ouvrez n&apos;importe quelle fiche en plein écran style Notion / Google Docs pour rédiger, insérer des visuels compressés, lier des sources et exporter en PDF/Word.
          </p>
        </div>

        <Button
          type="button"
          onClick={openCreateModal}
          className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs"
        >
          <Plus size={15} className="mr-1.5" />
          {activeTab === "market_research"
            ? "Nouveau Document Marché"
            : "Nouveau Kit en R&D"}
        </Button>
      </div>

      {(needsMigration || needsColumnsMigration) && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
            <Database size={16} />
            <span>
              {needsMigration ? (
                <>
                  Exécutez{" "}
                  <code className="font-mono font-bold">
                    20261207020000_create_brand_lab_tables.sql
                  </code>{" "}
                  +{" "}
                </>
              ) : (
                "Exécutez la migration "
              )}
              <code className="font-mono font-bold">
                20261207030000_research_rich_docs_and_storage.sql
              </code>{" "}
              dans Supabase pour activer les colonnes rich-doc et le bucket{" "}
              <code className="font-mono font-bold">research-assets</code>.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(
                needsMigration ? BASE_TABLE_SQL : RESEARCH_MIGRATION_SQL
              );
              setCopiedSql(true);
              setTimeout(() => setCopiedSql(false), 2500);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold cursor-pointer"
          >
            <Copy size={12} />
            <span>{copiedSql ? "SQL copié !" : "Copier SQL"}</span>
          </button>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("market_research")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition cursor-pointer",
            activeTab === "market_research"
              ? "bg-[#2A7B7B] text-white shadow-sm"
              : "border border-border bg-card text-muted-foreground hover:text-foreground"
          )}
        >
          <Lightbulb size={15} />
          <span>Market Research ({marketCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("product_development")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition cursor-pointer",
            activeTab === "product_development"
              ? "bg-[#2A7B7B] text-white shadow-sm"
              : "border border-border bg-card text-muted-foreground hover:text-foreground"
          )}
        >
          <PackageCheck size={15} />
          <span>Product Development Pipeline ({devCount})</span>
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              activeTab === "market_research"
                ? "Rechercher un concurrent, besoin parental, document..."
                : "Rechercher un kit R&D, fournisseur, matière..."
            }
            className="w-full h-10 pl-10 pr-4 rounded-xl border border-border bg-card text-xs sm:text-sm outline-none focus:border-[#2A7B7B]"
          />
        </div>

        {activeTab === "market_research" ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {["all", ...MARKET_TAGS].map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter(tag)}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition",
                  tagFilter === tag
                    ? "bg-[#F47B56] text-white"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                {tag === "all" ? "Tout" : tag}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStageFilter("all")}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition",
                stageFilter === "all"
                  ? "bg-[#F47B56] text-white"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              Toutes étapes
            </button>
            {PIPELINE_STAGES.map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => setStageFilter(st.key)}
                className={cn(
                  "px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition",
                  stageFilter === st.key
                    ? "bg-[#2A7B7B] text-white"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                {st.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compact Preview Cards Grid */}
      {loading ? (
        <div className="py-16 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-12 text-center space-y-3">
          <Sparkles size={30} className="mx-auto text-[#2A7B7B]/60" />
          <p className="font-bold text-sm text-foreground">
            {activeTab === "market_research"
              ? "Aucun document d'étude de marché enregistré"
              : "Aucun kit dans votre pipeline R&D"}
          </p>
          <Button
            type="button"
            onClick={openCreateModal}
            className="bg-[#2A7B7B] hover:bg-[#226666] text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            <Plus size={14} className="mr-1.5" />
            Créer le premier document
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const stageCfg =
              PIPELINE_STAGES.find((s) => s.key === item.pipeline_stage) ||
              PIPELINE_STAGES[0];
            const prioCfg =
              PRIORITY_BADGES[item.priority] || PRIORITY_BADGES.medium;
            const coverImg = getDocumentCoverImage(item);
            const excerpt = stripHtmlToText(
              item.content_html || item.content_notes
            );
            const imageCount = Array.isArray(item.image_urls)
              ? item.image_urls.length
              : coverImg
              ? 1
              : 0;
            const refCount =
              (Array.isArray(item.references_json)
                ? item.references_json.length
                : 0) + (item.source_url ? 1 : 0);

            const marginMad = Math.max(
              0,
              (Number(item.target_price_mad) || 0) -
                (Number(item.target_cogs_mad) || 0)
            );
            const marginPct =
              Number(item.target_price_mad) > 0
                ? Math.round((marginMad / Number(item.target_price_mad)) * 100)
                : 0;

            return (
              <div
                key={item.id}
                onClick={() =>
                  router.push(`/tl-k9x4m-control-7v2p/research/${item.id}`)
                }
                className="group rounded-2xl border border-border bg-card overflow-hidden shadow-xs hover:border-[#2A7B7B]/60 hover:shadow-md transition-all flex flex-col justify-between cursor-pointer"
              >
                <div>
                  {/* Cover Thumbnail Preview */}
                  {coverImg ? (
                    <div className="relative aspect-[16/9] w-full overflow-hidden bg-muted/40 border-b border-border/60">
                      <img
                        src={coverImg}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                      {imageCount > 1 && (
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/65 backdrop-blur-xs text-white px-2 py-0.5 text-[10px] font-bold">
                          <ImageIcon size={10} />
                          {imageCount}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="h-2 bg-gradient-to-r from-[#2A7B7B]/70 via-[#2A7B7B]/30 to-amber-300/60" />
                  )}

                  <div className="p-4 space-y-2.5">
                    {/* Badges + Delete Action */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.tab_type === "product_development" ? (
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-extrabold",
                              stageCfg.badgeCls
                            )}
                          >
                            {stageCfg.label}
                          </span>
                        ) : (
                          item.category_tag && (
                            <span className="rounded-full bg-[#2A7B7B]/12 text-[#2A7B7B] px-2 py-0.5 text-[10px] font-extrabold">
                              {item.category_tag}
                            </span>
                          )
                        )}
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold",
                            prioCfg.cls
                          )}
                        >
                          {prioCfg.label}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setItemToDelete(item);
                        }}
                        className="size-7 rounded-lg border border-transparent hover:border-rose-300 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 grid place-items-center transition cursor-pointer shrink-0"
                        title="Supprimer ce document"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    {/* Title */}
                    <div>
                      <h3 className="font-display text-base font-bold text-foreground group-hover:text-[#2A7B7B] transition-colors line-clamp-2">
                        {item.title}
                      </h3>
                      {item.tab_type === "product_development" &&
                        item.category_tag && (
                          <p className="text-[11px] font-semibold text-[#2A7B7B] mt-0.5">
                            Pilier : {item.category_tag}
                          </p>
                        )}
                    </div>

                    {/* Strict 3-line stripped excerpt */}
                    {excerpt ? (
                      <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
                        {excerpt}
                      </p>
                    ) : (
                      <p className="text-xs italic text-muted-foreground/60 line-clamp-3">
                        Document vide — cliquez pour commencer à rédiger.
                      </p>
                    )}

                    {/* Compact COGS / Price Pill Strip for Product Development */}
                    {item.tab_type === "product_development" && (
                      <div className="rounded-xl border border-border bg-muted/30 px-2.5 py-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <span>
                          COGS <strong>{item.target_cogs_mad}</strong>
                        </span>
                        <span>
                          Prix{" "}
                          <strong className="text-[#2A7B7B]">
                            {item.target_price_mad} MAD
                          </strong>
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          +{marginMad} ({marginPct}%)
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Footer with "Lire la suite →" */}
                <div className="px-4 py-2.5 border-t border-border/70 bg-muted/15 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span>
                      {(item.updated_at || item.created_at || "").slice(0, 10)}
                    </span>
                    {refCount > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[#2A7B7B] font-semibold"
                        title={`${refCount} lien(s) source`}
                      >
                        <Link2 size={11} />
                        {refCount}
                      </span>
                    )}
                    {item.source_url && (
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center text-muted-foreground hover:text-[#2A7B7B]"
                        title="Ouvrir la source principale"
                      >
                        <ExternalLink size={11} />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {item.tab_type === "product_development" &&
                      item.pipeline_stage !== "pret_lancement" && (
                        <button
                          type="button"
                          onClick={(e) => void handleAdvanceStage(e, item)}
                          className="rounded-lg bg-[#2A7B7B]/12 text-[#2A7B7B] hover:bg-[#2A7B7B] hover:text-white px-2 py-1 text-[10px] font-bold transition cursor-pointer"
                          title="Passer à l'étape suivante"
                        >
                          Étape +1
                        </button>
                      )}
                    <Link
                      href={`/tl-k9x4m-control-7v2p/research/${item.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 font-bold text-[#2A7B7B] hover:underline text-xs"
                    >
                      <span>Lire la suite</span>
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create New Research Document Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <FileText size={18} className="text-[#2A7B7B]" />
                <h2 className="font-display text-lg font-bold">
                  {form.tab_type === "market_research"
                    ? "Nouveau Document Market Research"
                    : "Nouveau Kit Product Development"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateAndOpen(e, true)}
              className="space-y-4 text-xs"
            >
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["market_research", "Market Research"],
                    ["product_development", "Product Development"],
                  ] as [ResearchTab, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({ ...prev, tab_type: key }))
                    }
                    className={cn(
                      "h-9 rounded-xl font-bold border transition cursor-pointer",
                      form.tab_type === key
                        ? "bg-[#2A7B7B] text-white border-[#2A7B7B]"
                        : "border-border text-muted-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block font-bold mb-1">Titre du document *</label>
                <input
                  required
                  autoFocus
                  type="text"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder={
                    form.tab_type === "market_research"
                      ? "Ex: Étude concurrents Montessori Casablanca 2026"
                      : "Ex: Coffret Routine Islamique & Discipline 5-8 ans"
                  }
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">
                    {form.tab_type === "market_research"
                      ? "Catégorie"
                      : "Pilier visé"}
                  </label>
                  <input
                    type="text"
                    value={form.category_tag}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        category_tag: e.target.value,
                      }))
                    }
                    placeholder="Concurrent / Insight Parents / Autonomie..."
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">Priorité</label>
                  <select
                    value={form.priority}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        priority: e.target.value as PriorityLevel,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-semibold"
                  >
                    <option value="high">Haute</option>
                    <option value="medium">Moyenne</option>
                    <option value="low">Veille / Basse</option>
                  </select>
                </div>
              </div>

              {form.tab_type === "product_development" && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold mb-1">Étape Pipeline</label>
                      <select
                        value={form.pipeline_stage}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            pipeline_stage: e.target.value as PipelineStage,
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-border bg-background font-semibold"
                      >
                        {PIPELINE_STAGES.map((st) => (
                          <option key={st.key} value={st.key}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1">COGS cible (MAD)</label>
                      <input
                        type="number"
                        min="0"
                        value={form.target_cogs_mad}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            target_cogs_mad: e.target.value,
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Prix vente (MAD)</label>
                      <input
                        type="number"
                        min="0"
                        value={form.target_price_mad}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            target_price_mad: e.target.value,
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold mb-1">
                      Notes Fournisseurs / Imprimerie / MOQ
                    </label>
                    <input
                      type="text"
                      value={form.supplier_notes}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          supplier_notes: e.target.value,
                        }))
                      }
                      placeholder="Ex: Atelier bois Salé, MOQ 100 unités..."
                      className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block font-bold mb-1">
                  Introduction rapide (vous pourrez enrichir en plein écran ensuite)
                </label>
                <textarea
                  rows={3}
                  value={form.content_notes}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      content_notes: e.target.value,
                    }))
                  }
                  placeholder="Résumé initial..."
                  className="w-full p-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">
                  Source / Lien principal (Optionnel)
                </label>
                <input
                  type="url"
                  value={form.source_url}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, source_url: e.target.value }))
                  }
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl text-xs cursor-pointer"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs gap-1.5 cursor-pointer"
                >
                  {saving ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    <ArrowRight size={13} />
                  )}
                  Créer &amp; Ouvrir l&apos;éditeur
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="size-10 rounded-full bg-rose-500/15 grid place-items-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-bold text-base text-foreground">
                  Supprimer ce document R&amp;D ?
                </h3>
                <p className="text-xs text-muted-foreground">
                  {itemToDelete.title} — Toutes les images associées dans{" "}
                  <code>research-assets</code> seront aussi supprimées.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setItemToDelete(null)}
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
}
