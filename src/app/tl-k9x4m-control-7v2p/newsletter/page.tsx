"use client";

import { adminFetch } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileUp,
  LoaderCircle,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  NEWSLETTER_SQL_MIGRATION,
  type NewsletterSource,
  type NewsletterStatus,
  type NewsletterSubscriber,
} from "@/lib/community-submissions";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { DataImportModal } from "@/components/admin/DataImportModal";

type DatePreset = "all" | "today" | "7d" | "30d" | "this_month" | "custom";
type SourceFilter = "all" | NewsletterSource;

const SOURCE_META: Record<
  NewsletterSource,
  { label: string; badgeClass: string; Icon: React.ComponentType<{ size?: number }> }
> = {
  checkout: {
    label: "Checkout",
    badgeClass: "bg-amber-50 border-amber-200 text-amber-800",
    Icon: ShoppingBag,
  },
  footer: {
    label: "Footer",
    badgeClass: "bg-[#4B9393]/12 border-[#4B9393]/30 text-[#4B9393]",
    Icon: Mail,
  },
  contact: {
    label: "Contact Us",
    badgeClass: "bg-[#F67D56]/12 border-[#F67D56]/30 text-[#F67D56]",
    Icon: MessageSquare,
  },
};

export default function AdminNewsletterPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEditNewsletter = isSuperAdmin || permissions.newsletter.edit;
  const canDeleteMessages = isSuperAdmin || permissions.newsletter.delete;

  const [subscribers, setSubscribers] = useState<NewsletterSubscriber[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedEmails, setCopiedEmails] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Combined Filters
  const [statusFilter, setStatusFilter] = useState<"all" | NewsletterStatus>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 3500);
    },
    []
  );

  const loadSubscribers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/newsletter", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setSubscribers(Array.isArray(json.subscribers) ? json.subscribers : []);
        setNeedsMigration(Boolean(json.needsMigration));
      }
    } catch (e) {
      console.error("Failed to fetch subscribers:", e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSubscribers();

    const channel = supabase
      .channel("teflook-admin-newsletter")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "newsletter_subscribers" },
        () => {
          void loadSubscribers();
        }
      )
      .subscribe();

    const handleSync = () => {
      void loadSubscribers();
    };
    window.addEventListener("teflook:newsletter-subscribed", handleSync);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("teflook_sync");
      bc.onmessage = (event) => {
        if (event.data?.type === "newsletter-subscribed") {
          void loadSubscribers();
        }
      };
    }

    return () => {
      window.removeEventListener("teflook:newsletter-subscribed", handleSync);
      if (bc) bc.close();
      void supabase.removeChannel(channel);
    };
  }, [loadSubscribers]);

  async function handleToggleStatus(sub: NewsletterSubscriber) {
    if (!canEditNewsletter) return;
    const nextStatus: NewsletterStatus =
      sub.status === "active" ? "unsubscribed" : "active";

    setSubscribers((prev) =>
      prev.map((s) => (s.id === sub.id ? { ...s, status: nextStatus } : s))
    );

    const res = await adminFetch("/api/newsletter", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: sub.id, status: nextStatus }),
    });

    if (!res.ok) {
      setSubscribers((prev) => prev.map((s) => (s.id === sub.id ? sub : s)));
      showToast("Impossible de modifier le statut.", "error");
    } else {
      showToast(
        nextStatus === "active"
          ? `${sub.email} marqué comme actif.`
          : `${sub.email} marqué comme désabonné.`
      );
    }
  }

  async function handleDelete(sub: NewsletterSubscriber) {
    if (!canDeleteMessages) return;
    if (!window.confirm(`Supprimer l'abonné ${sub.email} ?`)) return;

    const res = await adminFetch(`/api/newsletter?id=${encodeURIComponent(sub.id)}`, {
      method: "DELETE",
    });

    if (res.ok) {
      setSubscribers((prev) => prev.filter((s) => s.id !== sub.id));
      showToast("Abonné supprimé.");
    } else {
      showToast("Erreur lors de la suppression.", "error");
    }
  }

  function handleSelectPreset(preset: Exclude<DatePreset, "custom">) {
    setDatePreset(preset);
    setDateFrom("");
    setDateTo("");
  }

  function handleResetFilters() {
    setStatusFilter("all");
    setSourceFilter("all");
    setDatePreset("all");
    setDateFrom("");
    setDateTo("");
    setSearchTerm("");
  }

  const hasActiveFilters =
    statusFilter !== "all" ||
    sourceFilter !== "all" ||
    datePreset !== "all" ||
    dateFrom.trim() !== "" ||
    dateTo.trim() !== "" ||
    searchTerm.trim() !== "";

  const filtered = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0,
      0,
      0,
      0
    ).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
    const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;

    const customFromMs = dateFrom ? new Date(dateFrom).getTime() : null;
    const customToMs = dateTo ? new Date(dateTo).getTime() : null;
    const q = searchTerm.trim().toLowerCase();

    return subscribers.filter((sub) => {
      if (statusFilter !== "all" && sub.status !== statusFilter) {
        return false;
      }

      const subSource: NewsletterSource = sub.source || "footer";
      if (sourceFilter !== "all" && subSource !== sourceFilter) {
        return false;
      }

      if (q && !sub.email.toLowerCase().includes(q)) {
        return false;
      }

      const createdMs = new Date(sub.created_at).getTime();
      if (Number.isFinite(createdMs)) {
        if (datePreset === "today" && createdMs < startOfToday) return false;
        if (datePreset === "7d" && createdMs < sevenDaysAgo) return false;
        if (datePreset === "30d" && createdMs < thirtyDaysAgo) return false;
        if (datePreset === "this_month" && createdMs < startOfMonth) return false;

        if (customFromMs !== null && Number.isFinite(customFromMs) && createdMs < customFromMs) {
          return false;
        }
        if (customToMs !== null && Number.isFinite(customToMs) && createdMs > customToMs) {
          return false;
        }
      }

      return true;
    });
  }, [subscribers, statusFilter, sourceFilter, datePreset, dateFrom, dateTo, searchTerm]);

  function handleExportCsv() {
    if (filtered.length === 0) {
      showToast("Aucun inscrit à exporter.", "error");
      return;
    }

    const header = "email,source,status,created_at";
    const rows = filtered.map((s) => {
      const safeEmail = `"${s.email.replace(/"/g, '""')}"`;
      const sourceLabel = SOURCE_META[s.source || "footer"]?.label || s.source || "Footer";
      const safeSource = `"${sourceLabel.replace(/"/g, '""')}"`;
      const safeStatus = `"${s.status}"`;
      const safeDate = `"${s.created_at}"`;
      return `${safeEmail},${safeSource},${safeStatus},${safeDate}`;
    });

    const csv = [header, ...rows].join("\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const today = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `teflook-newsletter-${today}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`${filtered.length} adresse(s) filtrée(s) exportée(s) en CSV.`);
  }

  async function handleCopyEmails() {
    if (filtered.length === 0) return;
    try {
      await navigator.clipboard.writeText(filtered.map((s) => s.email).join(", "));
      setCopiedEmails(true);
      showToast(`${filtered.length} e-mail(s) copiés dans le presse-papiers.`);
      setTimeout(() => setCopiedEmails(false), 2500);
    } catch {}
  }

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(NEWSLETTER_SQL_MIGRATION);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {}
  }

  const activeCount = subscribers.filter((s) => s.status === "active").length;
  const nowMonth = new Date().toISOString().slice(0, 7);
  const thisMonthCount = subscribers.filter((s) =>
    s.created_at.startsWith(nowMonth)
  ).length;
  const checkoutCount = subscribers.filter((s) => s.source === "checkout").length;
  const footerCount = subscribers.filter((s) => (s.source || "footer") === "footer").length;
  const contactCount = subscribers.filter((s) => s.source === "contact").length;

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={cn(
            "fixed top-5 end-5 z-50 flex items-center gap-2.5 px-5 py-3.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white animate-in fade-in slide-in-from-top-4",
            toast.type === "error" ? "bg-[#F67D56]" : "bg-[#4B9393]"
          )}
        >
          <CheckCircle2 size={17} />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#4B9393]/15">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-[#4B9393]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#4B9393] mb-2">
            <Mail size={13} />
            <span>Base E-mailing TefLook</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1A3C34]">
            Newsletter
          </h1>
        </div>

        <div className="admin-page-actions flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            onClick={() => void loadSubscribers()}
            className="rounded-2xl border-[#4B9393]/25 bg-white text-[#1A3C34] hover:bg-[#F3EFE6] text-xs font-semibold cursor-pointer"
          >
            {isLoading ? (
              <LoaderCircle size={14} className="animate-spin me-1.5" />
            ) : (
              <RefreshCw size={14} className="me-1.5" />
            )}
            Actualiser
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={filtered.length === 0}
            onClick={() => void handleCopyEmails()}
            className="rounded-2xl border-[#4B9393]/25 bg-[#F3EFE6]/60 text-[#1A3C34] hover:bg-[#F3EFE6] text-xs font-semibold cursor-pointer"
          >
            <Copy size={14} className="me-1.5" />
            {copiedEmails ? "E-mails copiés !" : "Copier la liste"}
          </Button>
          {canEditNewsletter && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportModalOpen(true)}
              className="rounded-2xl border-[#2A7B7B]/35 bg-white text-[#2A7B7B] hover:bg-[#2A7B7B]/10 text-xs font-semibold cursor-pointer"
            >
              <FileUp size={14} className="me-1.5" />
              Importer CSV
            </Button>
          )}
          <Button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="rounded-2xl bg-[#F67D56] hover:bg-[#e56c45] text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer"
          >
            <Download size={14} className="me-1.5" />
            Exporter CSV ({filtered.length})
          </Button>
        </div>
      </div>

      {!canEditNewsletter && <AdminReadOnlyBanner />}

      {/* Migration Banner if needed */}
      {needsMigration && (
        <div className="rounded-3xl border border-[#4B9393]/25 bg-[#F3EFE6] p-5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#1A3C34]">
              <Database size={18} className="text-[#4B9393]" />
              <span>
                Table <code className="text-[#F67D56]">newsletter_subscribers</code> absente dans Supabase
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#4B9393]/25 px-3 py-1 text-xs font-bold text-[#4B9393] hover:bg-[#4B9393] hover:text-white transition-colors cursor-pointer"
            >
              <Copy size={13} />
              <span>{copiedSql ? "SQL copié !" : "Copier le SQL Supabase"}</span>
            </button>
          </div>
          <p className="text-xs text-[#1A3C34]/75">
            Exécutez ce script dans votre éditeur SQL Supabase pour activer l&apos;enregistrement des abonnés à la newsletter.
          </p>
        </div>
      )}

      {/* Subscriber Counts Row */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#4B9393]/15 bg-white min-w-0 p-3 sm:p-4 shadow-2xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="admin-kpi-label block text-[11px] font-bold uppercase tracking-wider text-[#1A3C34]/65">
              Total Inscrits
            </span>
            <p className="mt-1 admin-kpi-value font-display text-2xl font-extrabold text-[#1A3C34] tabular-nums">
              {subscribers.length.toLocaleString("fr-FR")}
            </p>
          </div>
          <div className="hidden shrink-0 place-items-center sm:grid sm:size-10 rounded-xl bg-[#F3EFE6] text-[#4B9393]">
            <Users size={18} />
          </div>
        </div>

        <div className="rounded-2xl border border-[#4B9393]/15 bg-white min-w-0 p-3 sm:p-4 shadow-2xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="admin-kpi-label block text-[11px] font-bold uppercase tracking-wider text-[#1A3C34]/65">
              Abonnés Actifs
            </span>
            <p className="mt-1 admin-kpi-value font-display text-2xl font-extrabold text-[#4B9393] tabular-nums">
              {activeCount.toLocaleString("fr-FR")}
            </p>
          </div>
          <div className="hidden shrink-0 place-items-center sm:grid sm:size-10 rounded-xl bg-[#4B9393]/12 text-[#4B9393]">
            <CheckCircle2 size={18} />
          </div>
        </div>

        <div className="rounded-2xl border border-[#4B9393]/15 bg-white min-w-0 p-3 sm:p-4 shadow-2xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="admin-kpi-label block text-[11px] font-bold uppercase tracking-wider text-[#1A3C34]/65">
              Nouveaux du mois
            </span>
            <p className="mt-1 admin-kpi-value font-display text-2xl font-extrabold text-[#F67D56] tabular-nums">
              {thisMonthCount.toLocaleString("fr-FR")}
            </p>
          </div>
          <div className="hidden shrink-0 place-items-center sm:grid sm:size-10 rounded-xl bg-[#F67D56]/12 text-[#F67D56]">
            <Mail size={18} />
          </div>
        </div>
      </div>

      {/* Advanced Filtering Bar: Date/Time Range, Source Type, Status & Search */}
      <div className="rounded-2xl border border-[#4B9393]/20 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
        {/* Row 1: Date & Time Presets + Custom Range */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#4B9393]/10">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1A3C34]/70">
              <Calendar size={13} className="text-[#4B9393]" />
              Période d&apos;inscription
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Toutes" },
                  { id: "today", label: "Aujourd'hui" },
                  { id: "7d", label: "7 derniers jours" },
                  { id: "30d", label: "30 derniers jours" },
                  { id: "this_month", label: "Ce mois" },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                    datePreset === preset.id
                      ? "bg-[#4B9393] text-white border-[#4B9393] shadow-xs"
                      : "bg-[#F3EFE6]/50 text-[#1A3C34]/80 border-[#4B9393]/15 hover:border-[#4B9393]/40"
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 shrink-0">
            <div>
              <label
                htmlFor="newsletter-date-from"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#1A3C34]/65 mb-1"
              >
                Date début
              </label>
              <input
                id="newsletter-date-from"
                type="datetime-local"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setDatePreset("custom");
                }}
                className="h-9 px-3 rounded-xl border border-[#4B9393]/25 bg-[#FBF9F5] text-xs font-medium text-[#1A3C34] outline-none focus:border-[#4B9393]"
              />
            </div>

            <div>
              <label
                htmlFor="newsletter-date-to"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#1A3C34]/65 mb-1"
              >
                Date fin
              </label>
              <input
                id="newsletter-date-to"
                type="datetime-local"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setDatePreset("custom");
                }}
                className="h-9 px-3 rounded-xl border border-[#4B9393]/25 bg-[#FBF9F5] text-xs font-medium text-[#1A3C34] outline-none focus:border-[#4B9393]"
              />
            </div>
          </div>
        </div>

        {/* Row 2: Source / Type Pills + Status + Search */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Source Type Filter Pills */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1A3C34]/65">
              Source / Provenance
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: `Tous les types (${subscribers.length})` },
                  { id: "checkout", label: `Checkout (Commandes) (${checkoutCount})` },
                  { id: "footer", label: `Footer (Newsletter) (${footerCount})` },
                  { id: "contact", label: `Contact Us (${contactCount})` },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSourceFilter(src.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                    sourceFilter === src.id
                      ? "bg-[#1A3C34] text-white border-[#1A3C34] shadow-xs"
                      : "bg-white text-[#1A3C34]/80 border-[#4B9393]/20 hover:border-[#4B9393]/50"
                  )}
                >
                  {src.label}
                </button>
              ))}
            </div>
          </div>

          {/* Status + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="inline-flex rounded-xl border border-[#4B9393]/20 bg-[#F3EFE6]/70 p-1 text-xs font-bold self-start sm:self-auto">
              {[
                { id: "all" as const, label: `Tous (${subscribers.length})` },
                { id: "active" as const, label: `Actifs (${activeCount})` },
                {
                  id: "unsubscribed" as const,
                  label: `Désabonnés (${subscribers.length - activeCount})`,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg transition-all cursor-pointer",
                    statusFilter === tab.id
                      ? "bg-[#4B9393] text-white shadow-xs"
                      : "text-[#1A3C34]/75 hover:text-[#1A3C34]"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                size={15}
                className="absolute inset-y-0 left-3 my-auto text-[#1A3C34]/45 pointer-events-none"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Rechercher un e-mail..."
                className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#4B9393]/20 bg-[#FBF9F5] text-xs text-[#1A3C34] outline-none focus:bg-white focus:border-[#4B9393]"
              />
            </div>
          </div>
        </div>

        {/* Live Summary Counter & Reset */}
        <div className="pt-2 border-t border-[#4B9393]/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#1A3C34]/80 tabular-nums">
            Affichage de <strong className="text-[#1A3C34]">{filtered.length}</strong> sur{" "}
            <strong className="text-[#1A3C34]">{subscribers.length}</strong> inscrit
            {subscribers.length > 1 ? "s" : ""}
          </span>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F67D56] hover:text-[#e56c45] cursor-pointer"
            >
              <RotateCcw size={13} />
              Réinitialiser les filtres
            </button>
          )}
        </div>
      </div>

      {/* Subscribers Table */}
      <div className="rounded-2xl border border-[#4B9393]/20 bg-white overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table role="table" className="admin-responsive-table w-full text-left border-collapse text-xs">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-[#4B9393]/15 bg-[#F3EFE6]/60 text-[11px] uppercase tracking-wider text-[#1A3C34]/70 font-bold">
                <th role="columnheader" className="py-3.5 px-5">Adresse E-mail</th>
                <th role="columnheader" className="py-3.5 px-4">Source</th>
                <th role="columnheader" className="py-3.5 px-4">Statut</th>
                <th role="columnheader" className="py-3.5 px-4">Date d&apos;inscription</th>
                <th role="columnheader" className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-[#4B9393]/10">
              {isLoading && subscribers.length === 0 ? (
                <tr role="row">
                  <td role="cell" colSpan={5} className="py-12 text-center text-[#1A3C34]/60">
                    <div className="inline-flex items-center gap-2">
                      <LoaderCircle size={16} className="animate-spin text-[#4B9393]" />
                      <span>Chargement des abonnés...</span>
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr role="row">
                  <td role="cell" colSpan={5} className="py-12 text-center text-[#1A3C34]/60">
                    Aucun inscrit trouvé pour ces critères.
                  </td>
                </tr>
              ) : (
                filtered.map((sub) => {
                  const sourceInfo = SOURCE_META[sub.source || "footer"] || SOURCE_META.footer;
                  const SourceIcon = sourceInfo.Icon;

                  return (
                    <tr role="row"
                      key={sub.id}
                      className="hover:bg-[#F3EFE6]/30 transition-colors"
                    >
                      <td role="cell" data-label="E-mail" className="py-3.5 px-5 font-semibold text-[#1A3C34]">
                        <a
                          href={`mailto:${sub.email}`}
                          className="hover:text-[#4B9393] transition-colors"
                        >
                          {sub.email}
                        </a>
                      </td>
                      <td role="cell" data-label="Source" className="py-3.5 px-4">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold border",
                            sourceInfo.badgeClass
                          )}
                        >
                          <SourceIcon size={11} />
                          {sourceInfo.label}
                        </span>
                      </td>
                      <td role="cell" data-label="Statut" className="py-3.5 px-4">
                        <button
                          type="button"
                          disabled={!canEditNewsletter}
                          onClick={() => void handleToggleStatus(sub)}
                          title={
                            canEditNewsletter
                              ? "Cliquer pour changer le statut"
                              : "Mode lecture seule : permission Modifier requise"
                          }
                          className={cn(
                            "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition-colors",
                            canEditNewsletter
                              ? "cursor-pointer"
                              : "cursor-not-allowed pointer-events-none opacity-55",
                            sub.status === "active"
                              ? canEditNewsletter
                                ? "bg-[#4B9393]/12 border-[#4B9393]/30 text-[#4B9393]"
                                : "bg-slate-100 border-slate-200 text-slate-500"
                              : "bg-slate-100 border-slate-200 text-slate-500"
                          )}
                        >
                          {sub.status === "active" ? "Actif" : "Désabonné"}
                        </button>
                      </td>
                      <td role="cell" data-label="Inscription" className="py-3.5 px-4 text-[#1A3C34]/75">
                        {new Date(sub.created_at).toLocaleString("fr-FR", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td role="cell" data-label="Actions" className="py-3.5 px-5 text-right">
                        {canDeleteMessages && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(sub)}
                            aria-label={`Supprimer ${sub.email}`}
                            className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50/70 size-8 text-red-500 hover:bg-red-100 hover:text-red-700 transition-colors cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DataImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        lockedEntity="newsletter"
        onImported={(summary) => {
          void loadSubscribers();
          showToast(
            `Newsletter : ${summary.insertedCount} ajouté(s), ${summary.updatedCount} mis à jour.`
          );
        }}
      />
    </div>
  );
}
