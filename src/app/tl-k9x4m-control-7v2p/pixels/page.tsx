"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Eye,
  EyeOff,
  LoaderCircle,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { useResetConfirm } from "@/components/admin/ResetConfirmBanner";
import {
  DEFAULT_TRACKING_PIXELS,
  normalizeTrackingPixelsConfig,
  type TrackingPixelsConfig,
} from "@/lib/tracking-pixels";
import { cn } from "@/lib/utils";

const PIXELS_SQL_MIGRATION = `ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS tracking_pixels JSONB NOT NULL DEFAULT '{
    "meta_pixel_id": "",
    "meta_enabled": false,
    "meta_capi_token": "",
    "tiktok_pixel_id": "",
    "tiktok_enabled": false,
    "google_ads_id": "",
    "google_ads_conversion_label": "",
    "google_enabled": false,
    "ga4_measurement_id": "",
    "ga4_enabled": false,
    "snapchat_pixel_id": "",
    "snapchat_enabled": false,
    "custom_head_scripts": ""
  }'::jsonb;`;

const STANDARD_EVENTS = [
  { key: "PageView", label: "PageView (Visites & Navigation)" },
  { key: "ViewContent", label: "ViewContent (Fiche Produit)" },
  { key: "AddToCart", label: "AddToCart (Panier & Upsells)" },
  { key: "InitiateCheckout", label: "InitiateCheckout (Ouverture COD)" },
  { key: "Purchase", label: "Purchase (Commande COD validée)" },
];

export default function AdminPixelsPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const { requestReset } = useResetConfirm();

  const canEdit =
    isSuperAdmin ||
    permissions.funnel_analytics.edit ||
    permissions.whatsapp_support.edit ||
    permissions.orders.edit;

  const [config, setConfig] = useState<TrackingPixelsConfig>(
    DEFAULT_TRACKING_PIXELS
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showCapiToken, setShowCapiToken] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4500);
    },
    []
  );

  const loadPixels = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/pixels?includePrivate=true", {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (json?.pixels) {
        setConfig(normalizeTrackingPixelsConfig(json.pixels));
      }
      setNeedsMigration(Boolean(json?.needsMigration));
    } catch {
      showToast("Erreur lors du chargement des pixels.", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadPixels();
  }, [loadPixels]);

  async function savePixelsConfig(nextConfig: TrackingPixelsConfig) {
    const cleaned = normalizeTrackingPixelsConfig(nextConfig);
    setConfig(cleaned);
    setSaving(true);
    try {
      const res = await fetch("/api/pixels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cleaned),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.error) {
        if (json?.needsMigration) setNeedsMigration(true);
        throw new Error(json?.error || "Échec lors de la sauvegarde des pixels.");
      }
      if (json?.pixels) {
        setConfig(normalizeTrackingPixelsConfig(json.pixels));
      }
      setNeedsMigration(false);
      showToast("Pixels & Tracking enregistrés et activés sur teflook.com !");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur de sauvegarde.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }

  function handleSaveSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || saving) return;
    void savePixelsConfig(config);
  }

  function handleResetDefaults() {
    requestReset({
      message:
        "Voulez-vous vraiment réinitialiser tous les Pixels & Scripts par défaut ? Vos IDs Meta, TikTok, Google et Snapchat actuels seront effacés.",
      confirmLabel: "Oui, réinitialiser",
      successMessage: "Paramètres réinitialisés par défaut",
      onConfirm: async () => {
        await savePixelsConfig(DEFAULT_TRACKING_PIXELS);
      },
    });
  }

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(PIXELS_SQL_MIGRATION);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {}
  }

  const metaValid =
    !config.meta_pixel_id || /^\d{6,24}$/.test(config.meta_pixel_id.trim());
  const ga4Valid =
    !config.ga4_measurement_id ||
    /^G-[A-Z0-9]{4,}$/i.test(config.ga4_measurement_id.trim());
  const googleAdsValid =
    !config.google_ads_id ||
    /^AW-\d{5,}$/i.test(config.google_ads_id.trim());

  const activeCount = [
    config.meta_enabled && config.meta_pixel_id.trim(),
    config.tiktok_enabled && config.tiktok_pixel_id.trim(),
    config.google_enabled && config.google_ads_id.trim(),
    config.ga4_enabled && config.ga4_measurement_id.trim(),
    config.snapchat_enabled && config.snapchat_pixel_id.trim(),
  ].filter(Boolean).length;

  return (
    <div className="space-y-6 max-w-6xl">
      {toast && (
        <div
          className={cn(
            "fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold text-white",
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          )}
        >
          {toast.type === "error" ? (
            <AlertTriangle size={16} />
          ) : (
            <CheckCircle2 size={16} />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
              <Activity size={26} className="text-[#2A7B7B]" />
              <span>Pixels &amp; Tracking Marketing</span>
            </h1>
            <span className="rounded-full bg-[#F67D56]/15 text-[#C8532F] px-2.5 py-0.5 text-[11px] font-extrabold">
              {activeCount} actif{activeCount > 1 ? "s" : ""} sur teflook.com
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Connectez Meta Pixel, TikTok Ads, Google Ads, GA4 et Snapchat pour optimiser vos campagnes sur vos vraies commandes COD.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={handleResetDefaults}
              disabled={saving || loading}
              className="rounded-xl text-xs font-semibold cursor-pointer"
            >
              <RotateCcw size={14} className="mr-1.5" />
              Réinitialiser par défaut
            </Button>
            <Button
              type="button"
              onClick={() => void savePixelsConfig(config)}
              disabled={saving || loading}
              className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs px-5 cursor-pointer"
            >
              {saving ? (
                <LoaderCircle size={15} className="animate-spin mr-1.5" />
              ) : (
                <Save size={15} className="mr-1.5" />
              )}
              Enregistrer les Pixels
            </Button>
          </div>
        )}
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      {needsMigration && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/30 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-800 dark:text-amber-300">
              <Database size={16} />
              <span>
                Colonne <code className="font-mono">tracking_pixels</code> à ajouter sur{" "}
                <code className="font-mono">public.site_settings</code>
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 cursor-pointer"
            >
              <Copy size={12} />
              <span>{copiedSql ? "SQL copié !" : "Copier la migration SQL"}</span>
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-16 grid place-items-center">
          <LoaderCircle size={28} className="animate-spin text-[#2A7B7B]" />
        </div>
      ) : (
        <form onSubmit={handleSaveSubmit} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 1. Meta / Facebook Ads */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid size-11 place-items-center rounded-2xl bg-[#1877F2]/12 text-[#1877F2] font-black text-lg">
                    f
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-foreground">
                      Meta / Facebook &amp; Instagram Ads
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Retargeting dynamique, achats COD et Conversions API
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-extrabold",
                      config.meta_enabled && config.meta_pixel_id.trim()
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {config.meta_enabled && config.meta_pixel_id.trim()
                      ? "Actif sur la boutique"
                      : "Inactif"}
                  </span>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={config.meta_enabled}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          meta_enabled: e.target.checked,
                        }))
                      }
                      className="sr-only peer"
                    />
                    <div className="w-10 h-5.5 bg-muted rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-[#2A7B7B]" />
                  </label>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Meta Pixel ID (Dataset ID)
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    placeholder="Ex: 123456789012345"
                    value={config.meta_pixel_id}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        meta_pixel_id: e.target.value.replace(/\s+/g, ""),
                      }))
                    }
                    className={cn(
                      "w-full h-10 px-3 rounded-xl border bg-background font-mono text-xs outline-none focus:border-[#2A7B7B]",
                      metaValid ? "border-border" : "border-rose-500"
                    )}
                  />
                  {!metaValid && (
                    <p className="mt-1 text-[11px] text-rose-600 font-medium">
                      Un Meta Pixel ID contient uniquement des chiffres (6 à 24 chiffres).
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    Token Conversions API / Test Code (Optionnel)
                  </label>
                  <div className="relative">
                    <input
                      type={showCapiToken ? "text" : "password"}
                      disabled={!canEdit}
                      placeholder="EAA..."
                      value={config.meta_capi_token || ""}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          meta_capi_token: e.target.value.trim(),
                        }))
                      }
                      className="w-full h-10 pl-3 pr-10 rounded-xl border border-border bg-background font-mono text-xs outline-none focus:border-[#2A7B7B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCapiToken((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                      aria-label="Afficher / masquer le token"
                    >
                      {showCapiToken ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-border/70">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Événements suivis automatiquement
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {STANDARD_EVENTS.map((ev) => (
                    <div
                      key={ev.key}
                      className="flex items-center gap-1.5 text-[11px] text-foreground/85"
                    >
                      <Check
                        size={12}
                        className={
                          config.meta_enabled && config.meta_pixel_id.trim()
                            ? "text-emerald-600"
                            : "text-muted-foreground/50"
                        }
                      />
                      <span>{ev.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 2. TikTok Ads */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid size-11 place-items-center rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-black text-base">
                    TT
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-foreground">
                      TikTok Ads Pixel
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Suivi CompletePayment sur vos commandes COD Maroc
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-extrabold",
                      config.tiktok_enabled && config.tiktok_pixel_id.trim()
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {config.tiktok_enabled && config.tiktok_pixel_id.trim()
                      ? "Actif sur la boutique"
                      : "Inactif"}
                  </span>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={config.tiktok_enabled}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          tiktok_enabled: e.target.checked,
                        }))
                      }
                      className="sr-only peer"
                    />
                    <div className="w-10 h-5.5 bg-muted rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-[#2A7B7B]" />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  TikTok Pixel Code / ID
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  placeholder="Ex: C1234567890ABCDEF"
                  value={config.tiktok_pixel_id}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      tiktok_pixel_id: e.target.value.replace(/\s+/g, ""),
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background font-mono text-xs outline-none focus:border-[#2A7B7B]"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  L&apos;événement <code className="font-mono font-bold">Purchase</code> déclenche automatiquement <code className="font-mono font-bold">CompletePayment</code> avec la valeur exacte en MAD.
                </p>
              </div>

              <div className="pt-2 border-t border-border/70">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Événements suivis automatiquement
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {STANDARD_EVENTS.map((ev) => (
                    <div
                      key={ev.key}
                      className="flex items-center gap-1.5 text-[11px] text-foreground/85"
                    >
                      <Check
                        size={12}
                        className={
                          config.tiktok_enabled && config.tiktok_pixel_id.trim()
                            ? "text-emerald-600"
                            : "text-muted-foreground/50"
                        }
                      />
                      <span>{ev.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 3. Google Ads & Google Analytics 4 */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid size-11 place-items-center rounded-2xl bg-[#4285F4]/12 text-[#4285F4]">
                    <BarChart3 size={22} />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-foreground">
                      Google Ads &amp; Google Analytics 4
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Suivi e-commerce GA4 et conversions Google Ads COD
                    </p>
                  </div>
                </div>
              </div>

              {/* Google Ads */}
              <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-foreground">
                    Google Ads Conversion Tracking
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                        config.google_enabled && config.google_ads_id.trim()
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {config.google_enabled && config.google_ads_id.trim()
                        ? "Actif"
                        : "Inactif"}
                    </span>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={config.google_enabled}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            google_enabled: e.target.checked,
                          }))
                        }
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-muted rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#2A7B7B]" />
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      Google Ads ID
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      placeholder="AW-123456789"
                      value={config.google_ads_id}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          google_ads_id: e.target.value
                            .replace(/\s+/g, "")
                            .toUpperCase(),
                        }))
                      }
                      className={cn(
                        "w-full h-9 px-3 rounded-xl border bg-background font-mono text-xs outline-none focus:border-[#2A7B7B]",
                        googleAdsValid ? "border-border" : "border-rose-500"
                      )}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      Label Conversion Achat COD
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      placeholder="AbCdEfGhIjK..."
                      value={config.google_ads_conversion_label}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          google_ads_conversion_label: e.target.value.replace(
                            /\s+/g,
                            ""
                          ),
                        }))
                      }
                      className="w-full h-9 px-3 rounded-xl border border-border bg-background font-mono text-xs outline-none focus:border-[#2A7B7B]"
                    />
                  </div>
                </div>
              </div>

              {/* GA4 */}
              <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-foreground">
                    Google Analytics 4 (GA4)
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                        config.ga4_enabled && config.ga4_measurement_id.trim()
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {config.ga4_enabled && config.ga4_measurement_id.trim()
                        ? "Actif"
                        : "Inactif"}
                    </span>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={config.ga4_enabled}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            ga4_enabled: e.target.checked,
                          }))
                        }
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-muted rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#2A7B7B]" />
                    </label>
                  </div>
                </div>
                <input
                  type="text"
                  disabled={!canEdit}
                  placeholder="G-XXXXXXXXXX"
                  value={config.ga4_measurement_id}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      ga4_measurement_id: e.target.value
                        .replace(/\s+/g, "")
                        .toUpperCase(),
                    }))
                  }
                  className={cn(
                    "w-full h-9 px-3 rounded-xl border bg-background font-mono text-xs outline-none focus:border-[#2A7B7B]",
                    ga4Valid ? "border-border" : "border-rose-500"
                  )}
                />
              </div>

              <div className="pt-1 border-t border-border/70 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {STANDARD_EVENTS.map((ev) => (
                  <div
                    key={ev.key}
                    className="flex items-center gap-1.5 text-[11px] text-foreground/85"
                  >
                    <Check
                      size={12}
                      className={
                        (config.ga4_enabled && config.ga4_measurement_id.trim()) ||
                        (config.google_enabled && config.google_ads_id.trim())
                          ? "text-emerald-600"
                          : "text-muted-foreground/50"
                      }
                    />
                    <span>{ev.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 4. Snapchat Ads */}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid size-11 place-items-center rounded-2xl bg-[#FFFC00] text-slate-950 font-black text-base border border-amber-300">
                    S
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-foreground">
                      Snapchat Ads Pixel
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Suivi Snap Pixel (VIEW_CONTENT, ADD_CART, PURCHASE)
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-extrabold",
                      config.snapchat_enabled && config.snapchat_pixel_id.trim()
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {config.snapchat_enabled && config.snapchat_pixel_id.trim()
                      ? "Actif sur la boutique"
                      : "Inactif"}
                  </span>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={config.snapchat_enabled}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          snapchat_enabled: e.target.checked,
                        }))
                      }
                      className="sr-only peer"
                    />
                    <div className="w-10 h-5.5 bg-muted rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-[#2A7B7B]" />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  Snap Pixel ID (UUID)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  placeholder="Ex: a1b2c3d4-e5f6-7890-abcd-ef1234567890"
                  value={config.snapchat_pixel_id}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      snapchat_pixel_id: e.target.value.replace(/\s+/g, ""),
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background font-mono text-xs outline-none focus:border-[#2A7B7B]"
                />
              </div>

              <div className="pt-2 border-t border-border/70">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Événements suivis automatiquement
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {STANDARD_EVENTS.map((ev) => (
                    <div
                      key={ev.key}
                      className="flex items-center gap-1.5 text-[11px] text-foreground/85"
                    >
                      <Check
                        size={12}
                        className={
                          config.snapchat_enabled &&
                          config.snapchat_pixel_id.trim()
                            ? "text-emerald-600"
                            : "text-muted-foreground/50"
                        }
                      />
                      <span>{ev.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 5. Domain Verification & Custom Head Scripts */}
          <div className="rounded-2xl border border-border bg-card p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl bg-[#2A7B7B]/12 text-[#2A7B7B]">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-foreground">
                    Vérification de Domaine &amp; Scripts Head
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Balise Meta Domain Verification (<code className="font-mono">&lt;meta name=&quot;facebook-domain-verification&quot; ... /&gt;</code>) ou snippet GTM
                  </p>
                </div>
              </div>

              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      custom_head_scripts: prev.custom_head_scripts
                        ? `${prev.custom_head_scripts}\n<meta name="facebook-domain-verification" content="VOTRE_CODE_META" />`
                        : `<meta name="facebook-domain-verification" content="VOTRE_CODE_META" />`,
                    }))
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-bold hover:border-[#2A7B7B] hover:text-[#2A7B7B] transition cursor-pointer"
                >
                  <Sparkles size={13} />
                  Insérer exemple Meta Domain Verification
                </button>
              )}
            </div>

            <textarea
              rows={4}
              disabled={!canEdit}
              placeholder={'<meta name="facebook-domain-verification" content="abc123..." />\n<!-- ou Google Tag Manager / script head personnalisé -->'}
              value={config.custom_head_scripts}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  custom_head_scripts: e.target.value,
                }))
              }
              className="w-full rounded-xl border border-border bg-background p-3.5 font-mono text-xs outline-none focus:border-[#2A7B7B]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Code2 size={14} className="text-[#2A7B7B]" />
                Les balises <code className="font-mono">&lt;meta&gt;</code> sont injectées côté serveur dans le <code className="font-mono">&lt;head&gt;</code> HTML pour Meta Business Suite, avec cache ISR 5 minutes.
              </p>

              {canEdit && (
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold rounded-xl text-xs px-6 cursor-pointer"
                >
                  {saving ? (
                    <LoaderCircle size={14} className="animate-spin mr-1.5" />
                  ) : (
                    <Zap size={14} className="mr-1.5" />
                  )}
                  Enregistrer &amp; Publier
                </Button>
              )}
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
