"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Database,
  Edit2,
  ExternalLink,
  FlaskConical,
  Lightbulb,
  LoaderCircle,
  PackageCheck,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ResearchTab = "market_research" | "product_development";
type PipelineStage = "idee" | "prototype" | "packaging" | "pret_lancement";
type PriorityLevel = "high" | "medium" | "low";

interface BrandResearchItem {
  id: string;
  tab_type: ResearchTab;
  title: string;
  category_tag: string;
  pipeline_stage: PipelineStage;
  priority: PriorityLevel;
  target_cogs_mad: number;
  target_price_mad: number;
  supplier_notes: string;
  content_notes: string;
  source_url: string;
  created_at: string;
}

const PIPELINE_STAGES: {
  key: PipelineStage;
  label: string;
  badgeCls: string;
}[] = [
  {
    key: "idee",
    label: "1. Idée",
    badgeCls: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  },
  {
    key: "prototype",
    label: "2. Prototype",
    badgeCls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  {
    key: "packaging",
    label: "3. Packaging",
    badgeCls: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  {
    key: "pret_lancement",
    label: "4. Prêt au lancement",
    badgeCls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
];

const MARKET_TAGS = ["Concurrent", "Insight Parents", "Idée Demande", "Tendances Maroc"];

const PRIORITY_BADGES: Record<PriorityLevel, { label: string; cls: string }> = {
  high: {
    label: "Priorité Haute",
    cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  medium: {
    label: "Priorité Moyenne",
    cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  low: {
    label: "Veille / Basse",
    cls: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  },
};

const RESEARCH_SQL = `CREATE TABLE IF NOT EXISTS public.brand_research_items (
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
  source_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

export default function AdminResearchPage() {
  const [activeTab, setActiveTab] = useState<ResearchTab>("market_research");
  const [items, setItems] = useState<BrandResearchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [stageFilter, setStageFilter] = useState<PipelineStage | "all">("all");
  const [tagFilter, setTagFilter] = useState<string>("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<BrandResearchItem | null>(null);
  const [itemToDelete, setItemToDelete] = useState<BrandResearchItem | null>(null);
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
    setEditingItem(null);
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

  function openEditModal(item: BrandResearchItem) {
    setEditingItem(item);
    setForm({
      tab_type: item.tab_type,
      title: item.title,
      category_tag: item.category_tag || "",
      pipeline_stage: item.pipeline_stage || "idee",
      priority: item.priority || "medium",
      target_cogs_mad: String(item.target_cogs_mad ?? 0),
      target_price_mad: String(item.target_price_mad ?? 0),
      supplier_notes: item.supplier_notes || "",
      content_notes: item.content_notes || "",
      source_url: item.source_url || "",
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || saving) return;
    setSaving(true);
    try {
      const method = editingItem ? "PATCH" : "POST";
      const res = await fetch("/api/admin/research", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingItem ? { id: editingItem.id } : {}),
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
      showToast(
        editingItem
          ? "Fiche mise à jour avec succès."
          : "Nouvelle fiche ajoutée au Brand Lab !"
      );
      await loadItems();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors de l'enregistrement.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAdvanceStage(item: BrandResearchItem) {
    const order: PipelineStage[] = [
      "idee",
      "prototype",
      "packaging",
      "pret_lancement",
    ];
    const nextStage = order[Math.min(order.length - 1, order.indexOf(item.pipeline_stage) + 1)];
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
      if (!res.ok) throw new Error("Échec suppression.");
      setItemToDelete(null);
      showToast("Fiche supprimée.");
      await loadItems();
    } catch {
      showToast("Impossible de supprimer la fiche.", "error");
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
      return (
        it.title.toLowerCase().includes(q) ||
        it.category_tag.toLowerCase().includes(q) ||
        it.content_notes.toLowerCase().includes(q) ||
        it.supplier_notes.toLowerCase().includes(q)
      );
    });
  }, [items, activeTab, stageFilter, tagFilter, searchTerm]);

  const marketCount = items.filter((i) => i.tab_type === "market_research").length;
  const devCount = items.filter((i) => i.tab_type === "product_development").length;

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
              Brand Lab R&amp;D
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Centralisez votre veille concurrentielle au Maroc, insights parents et pipeline de création des nouveaux kits TefLook.
          </p>
        </div>

        <Button
          type="button"
          onClick={openCreateModal}
          className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
        >
          <Plus size={15} className="mr-1.5" />
          {activeTab === "market_research"
            ? "Nouvelle Analyse / Insight"
            : "Nouveau Kit en R&D"}
        </Button>
      </div>

      {needsMigration && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
            <Database size={16} />
            <span>
              Exécutez <code className="font-mono font-bold">20261207020000_create_brand_lab_tables.sql</code> dans Supabase pour activer la persistance.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(RESEARCH_SQL);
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
                ? "Rechercher un concurrent, besoin parental, idée..."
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

      {/* Content Grid */}
      {loading ? (
        <div className="py-16 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card p-12 text-center space-y-3">
          <Sparkles size={30} className="mx-auto text-[#2A7B7B]/60" />
          <p className="font-bold text-sm text-foreground">
            {activeTab === "market_research"
              ? "Aucune note d'étude de marché enregistrée"
              : "Aucun kit dans votre pipeline R&D"}
          </p>
          <Button
            type="button"
            onClick={openCreateModal}
            className="bg-[#2A7B7B] hover:bg-[#226666] text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            <Plus size={14} className="mr-1.5" />
            Ajouter la première fiche
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const stageCfg =
              PIPELINE_STAGES.find((s) => s.key === item.pipeline_stage) ||
              PIPELINE_STAGES[0];
            const prioCfg = PRIORITY_BADGES[item.priority] || PRIORITY_BADGES.medium;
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
                className="rounded-2xl border border-border bg-card p-5 shadow-xs flex flex-col justify-between gap-4 hover:border-[#2A7B7B]/40 transition"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.tab_type === "product_development" ? (
                        <span
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold",
                            stageCfg.badgeCls
                          )}
                        >
                          {stageCfg.label}
                        </span>
                      ) : (
                        item.category_tag && (
                          <span className="rounded-full bg-[#2A7B7B]/12 text-[#2A7B7B] px-2.5 py-0.5 text-[10px] font-extrabold">
                            {item.category_tag}
                          </span>
                        )
                      )}
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                          prioCfg.cls
                        )}
                      >
                        {prioCfg.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="size-8 rounded-lg border border-border grid place-items-center hover:border-[#2A7B7B] cursor-pointer"
                        title="Modifier"
                      >
                        <Edit2 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setItemToDelete(item)}
                        className="size-8 rounded-lg border border-rose-500/30 text-rose-600 grid place-items-center hover:bg-rose-500/10 cursor-pointer"
                        title="Supprimer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-base font-bold text-foreground">
                      {item.title}
                    </h3>
                    {item.tab_type === "product_development" &&
                      item.category_tag && (
                        <p className="text-[11px] font-semibold text-[#2A7B7B] mt-0.5">
                          Pilier visé : {item.category_tag}
                        </p>
                      )}
                  </div>

                  {item.content_notes && (
                    <p className="text-xs text-muted-foreground whitespace-pre-line leading-relaxed">
                      {item.content_notes}
                    </p>
                  )}

                  {item.tab_type === "product_development" && (
                    <div className="rounded-xl border border-border bg-muted/25 p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          COGS cible :{" "}
                          <strong className="text-foreground">
                            {item.target_cogs_mad} MAD
                          </strong>
                        </span>
                        <span>
                          Prix vente :{" "}
                          <strong className="text-[#2A7B7B]">
                            {item.target_price_mad} MAD
                          </strong>
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          Marge est. : +{marginMad} MAD ({marginPct}%)
                        </span>
                      </div>
                      {item.supplier_notes && (
                        <p className="text-[11px] text-muted-foreground border-t border-border/60 pt-1.5">
                          <strong>Fournisseur / Matériaux :</strong>{" "}
                          {item.supplier_notes}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-border/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                  {item.source_url ? (
                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[#2A7B7B] hover:underline"
                    >
                      <span>Lien référence</span>
                      <ExternalLink size={12} />
                    </a>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      {item.created_at ? item.created_at.slice(0, 10) : ""}
                    </span>
                  )}

                  {item.tab_type === "product_development" &&
                    item.pipeline_stage !== "pret_lancement" && (
                      <button
                        type="button"
                        onClick={() => void handleAdvanceStage(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#2A7B7B]/12 text-[#2A7B7B] hover:bg-[#2A7B7B] hover:text-white px-2.5 py-1 text-[11px] font-bold transition cursor-pointer"
                      >
                        <span>Étape suivante</span>
                        <ArrowRight size={12} />
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-display text-lg font-bold">
                {editingItem
                  ? "Modifier la fiche R&D"
                  : form.tab_type === "market_research"
                  ? "Nouvelle Analyse Marché / Insight"
                  : "Nouveau Kit en Développement"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-xl border border-border grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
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
                <label className="block font-bold mb-1">Titre *</label>
                <input
                  required
                  type="text"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder={
                    form.tab_type === "market_research"
                      ? "Ex: Analyse concurrent Montessori Casablanca / Besoin routines matin..."
                      : "Ex: Coffret Routine Islamique & Discipline 5-8 ans"
                  }
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">
                    {form.tab_type === "market_research"
                      ? "Type d'analyse"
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
                      placeholder="Ex: Atelier bois Salé, MOQ 100 unités, carton rigide 350g..."
                      className="w-full h-10 px-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block font-bold mb-1">
                  Analyse détaillée / Notes produit
                </label>
                <textarea
                  rows={4}
                  value={form.content_notes}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      content_notes: e.target.value,
                    }))
                  }
                  placeholder="Points forts, retours parents marocains, contenu du coffret, différenciation..."
                  className="w-full p-3 rounded-xl border border-border bg-background outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">
                  Lien concurrent / Référence (Optionnel)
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

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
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
                  className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  {saving && <LoaderCircle size={13} className="animate-spin mr-1.5" />}
                  Enregistrer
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
                  Supprimer cette fiche R&amp;D ?
                </h3>
                <p className="text-xs text-muted-foreground">
                  {itemToDelete.title}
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
                {deleting ? "Suppression..." : "Oui, supprimer"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
