"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  HardDriveDownload,
  HelpCircle,
  Loader2,
  Mail,
  MessageSquare,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataImportPanel, type ImportResultSummary } from "@/components/admin/DataImportModal";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import {
  downloadCsvTemplate,
  ENTITY_LABELS,
  exportPayloadToJson,
  exportRowsToCsv,
  type CsvColumnDef,
  type TransferEntity,
} from "@/lib/data-transfer";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

interface SnapshotCounts {
  orders?: number;
  products?: number;
  categories?: number;
  reviews?: number;
  faqs?: number;
  coupons?: number;
  upsell_offers?: number;
  newsletter?: number;
  site_settings?: number;
}

const ORDER_EXPORT_COLUMNS: CsvColumnDef<Record<string, any>>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  {
    key: "short_id",
    header: "Code",
    accessor: (r) => (r.id ? String(r.id).slice(-6).toUpperCase() : ""),
  },
  { key: "created_at", header: "Date", accessor: (r) => r.created_at || "" },
  { key: "customer_name", header: "Client", accessor: (r) => r.customer_name || "" },
  { key: "phone", header: "Téléphone", accessor: (r) => r.phone || "" },
  { key: "city", header: "Ville", accessor: (r) => r.city || "" },
  { key: "address", header: "Adresse", accessor: (r) => r.address || "" },
  {
    key: "items",
    header: "Articles",
    accessor: (r) => {
      const items = Array.isArray(r.items) ? r.items : [];
      return items
        .map((it: any) => `${it?.quantity || 1}x ${it?.name || it?.productName || "Produit"}`)
        .join(" | ");
    },
  },
  { key: "total_amount", header: "Total MAD", accessor: (r) => r.total_amount ?? 0 },
  { key: "status", header: "Statut", accessor: (r) => r.status || "pending" },
  { key: "note", header: "Note", accessor: (r) => r.note || r.courier_note || "" },
];

const PRODUCT_EXPORT_COLUMNS: CsvColumnDef<Record<string, any>>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "sku", header: "SKU", accessor: (r) => r.sku || "" },
  { key: "name", header: "Nom FR", accessor: (r) => r.name || "" },
  { key: "name_ar", header: "Nom AR", accessor: (r) => r.name_ar || "" },
  { key: "slug", header: "Slug", accessor: (r) => r.slug || "" },
  { key: "price", header: "Prix MAD", accessor: (r) => r.price ?? 0 },
  { key: "compare_at_price", header: "Prix Barré MAD", accessor: (r) => r.compare_at_price ?? "" },
  { key: "cost_price", header: "Coût COGS MAD", accessor: (r) => r.cost_price ?? 0 },
  { key: "stock", header: "Stock", accessor: (r) => r.stock ?? 0 },
  { key: "age_range", header: "Âge", accessor: (r) => r.age_range || "" },
  {
    key: "is_active",
    header: "Actif",
    accessor: (r) => (r.is_active === false ? "Non" : "Oui"),
  },
];

const REVIEW_EXPORT_COLUMNS: CsvColumnDef<Record<string, any>>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "product_id", header: "Produit ID", accessor: (r) => r.product_id || "" },
  { key: "author_name", header: "Auteur", accessor: (r) => r.author_name || "" },
  { key: "author_city", header: "Ville", accessor: (r) => r.author_city || "" },
  { key: "rating", header: "Note", accessor: (r) => r.rating ?? 5 },
  { key: "title", header: "Titre", accessor: (r) => r.title || "" },
  { key: "comment", header: "Commentaire", accessor: (r) => r.comment || "" },
  {
    key: "verified",
    header: "Vérifié",
    accessor: (r) => (r.is_verified_purchase === false ? "Non" : "Oui"),
  },
  { key: "status", header: "Statut", accessor: (r) => r.status || "approved" },
];

const FAQ_EXPORT_COLUMNS: CsvColumnDef<Record<string, any>>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "scope", header: "Scope", accessor: (r) => r.scope || "global" },
  { key: "question_fr", header: "Question FR", accessor: (r) => r.question_fr || "" },
  { key: "answer_fr", header: "Réponse FR", accessor: (r) => r.answer_fr || "" },
  { key: "question_ar", header: "Question AR", accessor: (r) => r.question_ar || "" },
  { key: "answer_ar", header: "Réponse AR", accessor: (r) => r.answer_ar || "" },
  { key: "sort_order", header: "Ordre", accessor: (r) => r.sort_order ?? 1 },
  {
    key: "is_active",
    header: "Actif",
    accessor: (r) => (r.is_active === false ? "Non" : "Oui"),
  },
];

const NEWSLETTER_EXPORT_COLUMNS: CsvColumnDef<Record<string, any>>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "email", header: "Email", accessor: (r) => r.email || "" },
  { key: "locale", header: "Langue", accessor: (r) => r.locale || "fr" },
  { key: "source", header: "Source", accessor: (r) => r.source || "" },
  { key: "status", header: "Statut", accessor: (r) => r.status || "active" },
  { key: "created_at", header: "Date inscription", accessor: (r) => r.created_at || "" },
];

export default function AdminDataBackupPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const [counts, setCounts] = useState<SnapshotCounts>({});
  const [loadingCounts, setLoadingCounts] = useState(true);
  const [downloadingSnapshot, setDownloadingSnapshot] = useState(false);
  const [exportingEntity, setExportingEntity] = useState<TransferEntity | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadCounts = async () => {
    setLoadingCounts(true);
    try {
      const res = await fetch("/api/admin/data-backup?format=counts", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.counts) {
          setCounts(data.counts);
          return;
        }
      }
      // Fallback direct counts via snapshot or supabase client
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;
      const [orders, products, reviews, faqs, newsletter] = await Promise.all([
        supabase.from("orders").select("id", { count: "exact", head: true }),
        supabase.from("products").select("id", { count: "exact", head: true }),
        supabase.from("product_reviews").select("id", { count: "exact", head: true }),
        supabase.from("faqs").select("id", { count: "exact", head: true }),
        supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }),
      ]);
      setCounts({
        orders: orders.count ?? 0,
        products: products.count ?? 0,
        reviews: reviews.count ?? 0,
        faqs: faqs.count ?? 0,
        newsletter: newsletter.count ?? 0,
      });
    } catch {
      // Ignore silent count fetch errors
    } finally {
      setLoadingCounts(false);
    }
  };

  useEffect(() => {
    void loadCounts();
  }, []);

  const fetchSnapshot = async () => {
    const res = await fetch("/api/admin/data-backup?format=snapshot", {
      cache: "no-store",
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || "Impossible de récupérer les données de sauvegarde.");
    }
    return res.json();
  };

  const handleDownloadFullJson = async () => {
    setDownloadingSnapshot(true);
    setStatusBanner(null);
    try {
      const snapshot = await fetchSnapshot();
      const stamp = new Date().toISOString().slice(0, 10);
      exportPayloadToJson(`teflook-full-backup-${stamp}.json`, snapshot);
      if (snapshot?.counts) {
        setCounts(snapshot.counts);
      }
      setStatusBanner({
        type: "success",
        text: "Sauvegarde complète (.json) téléchargée avec succès.",
      });
    } catch (err) {
      setStatusBanner({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erreur lors du téléchargement du backup JSON.",
      });
    } finally {
      setDownloadingSnapshot(false);
    }
  };

  const handleQuickExportCsv = async (entity: TransferEntity) => {
    setExportingEntity(entity);
    setStatusBanner(null);
    try {
      const snapshot = await fetchSnapshot();
      const tables = snapshot?.tables || {};
      const stamp = new Date().toISOString().slice(0, 10);

      if (entity === "orders") {
        exportRowsToCsv(
          `teflook-commandes-${stamp}.csv`,
          ORDER_EXPORT_COLUMNS,
          Array.isArray(tables.orders) ? tables.orders : []
        );
      } else if (entity === "products") {
        exportRowsToCsv(
          `teflook-produits-${stamp}.csv`,
          PRODUCT_EXPORT_COLUMNS,
          Array.isArray(tables.products) ? tables.products : []
        );
      } else if (entity === "reviews") {
        exportRowsToCsv(
          `teflook-avis-${stamp}.csv`,
          REVIEW_EXPORT_COLUMNS,
          Array.isArray(tables.reviews) ? tables.reviews : []
        );
      } else if (entity === "faqs") {
        exportRowsToCsv(
          `teflook-faqs-${stamp}.csv`,
          FAQ_EXPORT_COLUMNS,
          Array.isArray(tables.faqs) ? tables.faqs : []
        );
      } else if (entity === "newsletter") {
        exportRowsToCsv(
          `teflook-newsletter-${stamp}.csv`,
          NEWSLETTER_EXPORT_COLUMNS,
          Array.isArray(tables.newsletter) ? tables.newsletter : []
        );
      }

      setStatusBanner({
        type: "success",
        text: `Export CSV UTF-8 (${ENTITY_LABELS[entity]}) téléchargé.`,
      });
    } catch (err) {
      setStatusBanner({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erreur lors de l'export CSV.",
      });
    } finally {
      setExportingEntity(null);
    }
  };

  const handleImported = (summary: ImportResultSummary) => {
    setStatusBanner({
      type: "success",
      text: `${ENTITY_LABELS[summary.entity]} : ${summary.insertedCount} ajouté(s), ${summary.updatedCount} mis à jour, ${summary.skippedCount} ignoré(s).`,
    });
    void loadCounts();
  };

  const canImport =
    isSuperAdmin || permissions.orders.edit || permissions.products.edit;

  const datasetCards: {
    entity: TransferEntity;
    title: string;
    subtitle: string;
    count: number | undefined;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }[] = [
    {
      entity: "orders",
      title: "Commandes COD",
      subtitle: "Clients, villes, montants, statuts et codes colis",
      count: counts.orders,
      icon: Truck,
    },
    {
      entity: "products",
      title: "Catalogue Produits",
      subtitle: "SKU, noms FR/AR, prix MAD, COGS, stock",
      count: counts.products,
      icon: Package,
    },
    {
      entity: "reviews",
      title: "Avis & Témoignages",
      subtitle: "Notes clients, villes, avis vérifiés",
      count: counts.reviews,
      icon: MessageSquare,
    },
    {
      entity: "faqs",
      title: "FAQs Dynamiques",
      subtitle: "Questions / réponses bilingues FR & AR",
      count: counts.faqs,
      icon: HelpCircle,
    },
    {
      entity: "newsletter",
      title: "Abonnés Newsletter",
      subtitle: "Emails, langue préférée, source et statut",
      count: counts.newsletter,
      icon: Mail,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-gray-200/80 rounded-2xl p-5 shadow-xs">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#2A7B7B]/10 text-[#2A7B7B] flex items-center justify-center shrink-0">
            <Database size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-gray-900">
                Import / Export &amp; Centre de Sauvegarde
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-[#2A7B7B]/10 text-[#2A7B7B] text-[11px] font-bold">
                UTF-8 BOM + JSON
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Exportez vos données compatibles Excel / Google Sheets (Français &amp; Arabe),
              téléchargez une sauvegarde complète JSON ou importez des mises à jour transporteur en masse.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadCounts()}
            disabled={loadingCounts}
            className="rounded-xl text-xs gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} className={loadingCounts ? "animate-spin" : ""} />
            Actualiser
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleDownloadFullJson()}
            disabled={downloadingSnapshot}
            className="bg-[#2A7B7B] hover:bg-[#236666] text-white rounded-xl text-xs gap-1.5 cursor-pointer shadow-xs"
          >
            {downloadingSnapshot ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <HardDriveDownload size={14} />
            )}
            Full Store Snapshot (.json)
          </Button>
        </div>
      </div>

      {/* Status Banner */}
      {statusBanner && (
        <div
          className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border text-xs font-medium ${
            statusBanner.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Full Backup Card Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {datasetCards.map((card) => {
          const Icon = card.icon;
          const isExporting = exportingEntity === card.entity;
          return (
            <div
              key={card.entity}
              className="bg-white border border-gray-200/80 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gray-100 text-gray-700 flex items-center justify-center shrink-0">
                    <Icon size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-gray-900">{card.title}</h2>
                    <p className="text-xs text-gray-500 mt-0.5">{card.subtitle}</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-800 text-xs font-bold tabular-nums">
                  {loadingCounts ? "..." : card.count ?? 0}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isExporting}
                  onClick={() => void handleQuickExportCsv(card.entity)}
                  className="flex-1 rounded-xl text-xs gap-1.5 cursor-pointer border-gray-200 hover:border-[#2A7B7B]/40"
                >
                  {isExporting ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <FileSpreadsheet size={13} className="text-[#2A7B7B]" />
                  )}
                  Exporter CSV
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => downloadCsvTemplate(card.entity)}
                  className="rounded-xl text-xs gap-1 text-gray-600 hover:text-gray-900 cursor-pointer"
                  title="Télécharger un modèle CSV vide avec en-têtes"
                >
                  <Download size={13} />
                  Modèle
                </Button>
              </div>
            </div>
          );
        })}

        {/* Full JSON Snapshot Info Card */}
        <div className="bg-gradient-to-br from-[#2A7B7B]/5 to-amber-50/60 border border-[#2A7B7B]/20 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#2A7B7B] text-white flex items-center justify-center shrink-0">
              <FileJson size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-gray-900">
                Sauvegarde Globale JSON
              </h2>
              <p className="text-xs text-gray-600 mt-0.5">
                Inclut commandes, produits, catégories, avis, FAQs, codes promo,
                upsells, newsletter et réglages site.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2A7B7B]/15">
            <span className="text-[11px] font-medium text-gray-600">
              9 tables exportées
            </span>
            <Button
              type="button"
              size="sm"
              disabled={downloadingSnapshot}
              onClick={() => void handleDownloadFullJson()}
              className="bg-[#2A7B7B] hover:bg-[#236666] text-white rounded-xl text-xs gap-1.5 cursor-pointer"
            >
              {downloadingSnapshot ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Download size={13} />
              )}
              Télécharger .JSON
            </Button>
          </div>
        </div>
      </div>

      {/* Upload & Restore Preview Panel */}
      <div className="bg-white border border-gray-200/80 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={20} className="text-[#2A7B7B]" />
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Importer / Mettre à jour un fichier (.CSV ou .JSON)
              </h2>
              <p className="text-xs text-gray-500">
                Sélectionnez le jeu de données cible, prévisualisez chaque ligne et choisissez le mode d&apos;insertion sécurisée.
              </p>
            </div>
          </div>
        </div>

        {!canImport ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
            Votre rôle actuel dispose uniquement d&apos;un accès lecture/export.
            Contactez un Super Admin pour activer les droits d&apos;importation.
          </div>
        ) : (
          <DataImportPanel
            defaultEntity="orders"
            onImported={handleImported}
          />
        )}
      </div>
    </div>
  );
}
