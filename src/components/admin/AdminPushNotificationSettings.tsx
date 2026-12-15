"use client";

import { adminFetch, requireAdminConnection } from "@/lib/admin-offline";
import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Copy,
  Database,
  LoaderCircle,
  MessageSquare,
  Package,
  Send,
  ShoppingBag,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PushPreferences {
  notify_orders: boolean;
  notify_messages: boolean;
  notify_reviews: boolean;
  notify_stock: boolean;
  is_enabled: boolean;
}

const DEFAULT_PREFS: PushPreferences = {
  notify_orders: true,
  notify_messages: true,
  notify_reviews: true,
  notify_stock: true,
  is_enabled: true,
};

const PUSH_SQL_MIGRATION = `CREATE TABLE IF NOT EXISTS public.admin_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  notify_orders BOOLEAN NOT NULL DEFAULT true,
  notify_messages BOOLEAN NOT NULL DEFAULT true,
  notify_reviews BOOLEAN NOT NULL DEFAULT true,
  notify_stock BOOLEAN NOT NULL DEFAULT true,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff manage own push subscriptions" ON public.admin_push_subscriptions;
CREATE POLICY "Staff manage own push subscriptions"
  ON public.admin_push_subscriptions
  FOR ALL
  TO authenticated
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);`;

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const normalized = base64String
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/\s+/g, "");
  const padding = "=".repeat((4 - (normalized.length % 4)) % 4);
  const base64 = (normalized + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function tryDecodeVapidPublicKey(key: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof key !== "string" || !key.trim()) return null;
  try {
    const decoded = urlBase64ToUint8Array(key);
    return decoded.length === 65 && decoded[0] === 0x04 ? decoded : null;
  } catch {
    return null;
  }
}

const PREF_ITEMS: {
  key: keyof Omit<PushPreferences, "is_enabled">;
  label: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}[] = [
  {
    key: "notify_orders",
    label: "Nouvelles commandes COD",
    description: "Alerte instantanée dès qu'un client passe une commande Cash on Delivery.",
    icon: ShoppingBag,
  },
  {
    key: "notify_messages",
    label: "Nouveaux messages WhatsApp / Contact",
    description: "Alerte lors d'un nouveau message envoyé depuis la page Contact.",
    icon: MessageSquare,
  },
  {
    key: "notify_reviews",
    label: "Nouveaux avis & témoignages",
    description: "Alerte lorsqu'un parent soumet un nouvel avis produit.",
    icon: Star,
  },
  {
    key: "notify_stock",
    label: "Alertes stock / produits",
    description: "Alerte lorsqu'un produit passe en rupture de stock ou est mis à jour.",
    icon: Package,
  },
];

export function AdminPushNotificationSettings() {
  const [supported, setSupported] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null
  );
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [isSubscribed, setIsSubscribed] = useState(false);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<PushPreferences>(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const showFeedback = (message: string, type: "success" | "error" = "success") => {
    setFeedback({ message, type });
    setTimeout(() => setFeedback(null), 4500);
  };

  const loadPushState = useCallback(async () => {
    setLoading(true);
    try {
      const hasPushSupport =
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window;
      setSupported(hasPushSupport);

      const res = await fetch("/api/admin/push", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setConfigured(Boolean(json.configured));
        setPublicKey(
          typeof json.publicKey === "string" && json.publicKey.trim()
            ? json.publicKey
            : process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null
        );
        setNeedsMigration(Boolean(json.needsMigration));
        if (json.preferences) {
          setPrefs({ ...DEFAULT_PREFS, ...json.preferences });
        }
      }

      if (hasPushSupport) {
        const reg = await navigator.serviceWorker.register("/admin-sw.js", {
          scope: "/tl-k9x4m-control-7v2p",
        });
        const existingSub = await reg.pushManager.getSubscription();
        const browserKey = existingSub?.options.applicationServerKey;
        const expectedKey = tryDecodeVapidPublicKey(json.publicKey);
        const savedOnServer = existingSub && res.ok && json.subscriptions?.some(
          (sub: { endpoint: string; is_enabled: boolean }) =>
            sub.endpoint === existingSub.endpoint && sub.is_enabled
        );
        if (existingSub && savedOnServer && browserKey && expectedKey &&
            browserKey.byteLength === expectedKey.length &&
            new Uint8Array(browserKey).every((byte, index) => byte === expectedKey[index])) {
          setIsSubscribed(true);
          setCurrentEndpoint(existingSub.endpoint);
        } else {
          setIsSubscribed(false);
          setCurrentEndpoint(null);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPushState();
  }, [loadPushState]);

  async function handleEnablePush() {
    if (!requireAdminConnection()) return;
    const activePublicKey =
      publicKey || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
    if (!supported || !activePublicKey || busy) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        showFeedback(
          "Autorisation de notification refusée par le navigateur.",
          "error"
        );
        return;
      }

      const reg = await navigator.serviceWorker.register("/admin-sw.js", {
        scope: "/tl-k9x4m-control-7v2p",
      });
      await navigator.serviceWorker.ready;

      const applicationServerKey = tryDecodeVapidPublicKey(activePublicKey);
      if (!applicationServerKey) {
        showFeedback(
          "Clé publique VAPID invalide (NEXT_PUBLIC_VAPID_PUBLIC_KEY doit décoder en 65 octets).",
          "error"
        );
        return;
      }
      let existingSub = await reg.pushManager.getSubscription();
      const currentKey = existingSub?.options.applicationServerKey;
      if (existingSub && (!currentKey ||
          currentKey.byteLength !== applicationServerKey.length ||
          !new Uint8Array(currentKey).every((byte, index) => byte === applicationServerKey[index]))) {
        await existingSub.unsubscribe();
        existingSub = null;
      }

      const subscription = existingSub ?? await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });

      const res = await adminFetch("/api/admin/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          subscription: subscription.toJSON(),
          preferences: { ...prefs, is_enabled: true },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.needsMigration) setNeedsMigration(true);
        showFeedback(
          json?.error || "Impossible d'enregistrer la souscription push.",
          "error"
        );
        return;
      }

      setIsSubscribed(true);
      setCurrentEndpoint(subscription.endpoint);
      setPrefs((prev) => ({ ...prev, is_enabled: true }));
      showFeedback("Notifications Web Push activées sur cet appareil !");
    } catch (err) {
      showFeedback(
        err instanceof Error
          ? err.message
          : "Erreur lors de l'activation des notifications.",
        "error"
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisablePush() {
    if (!requireAdminConnection()) return;
    if (busy) return;
    setBusy(true);
    try {
      if (supported) {
        const reg = await navigator.serviceWorker.getRegistration(
          "/tl-k9x4m-control-7v2p"
        );
        const existingSub = await reg?.pushManager.getSubscription();
        if (existingSub) {
          await existingSub.unsubscribe().catch(() => {});
        }
      }

      const url = currentEndpoint
        ? `/api/admin/push?endpoint=${encodeURIComponent(currentEndpoint)}`
        : "/api/admin/push";
      await adminFetch(url, { method: "DELETE", credentials: "same-origin" });

      setIsSubscribed(false);
      setCurrentEndpoint(null);
      showFeedback("Notifications Web Push désactivées sur cet appareil.");
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePreference(
    key: keyof Omit<PushPreferences, "is_enabled">
  ) {
    if (!requireAdminConnection()) return;
    const nextPrefs = { ...prefs, [key]: !prefs[key] };
    setPrefs(nextPrefs);

    const res = await adminFetch("/api/admin/push", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ preferences: nextPrefs }),
    });

    if (res.ok) {
      showFeedback("Préférences de notification mises à jour.");
    }
  }

  async function handleSendTest() {
    if (!requireAdminConnection()) return;
    if (!currentEndpoint || testing) return;
    setTesting(true);
    try {
      const res = await adminFetch("/api/admin/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "test", endpoint: currentEndpoint }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showFeedback(json?.error || "Échec du test push.", "error");
        return;
      }
      showFeedback("Notification test envoyée ! Vérifiez votre appareil.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="rounded-2xl sm:rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-xs space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-[#3D998A]/15 text-[#3D998A]">
            <BellRing size={22} />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">
              Notifications push
            </h2>
          </div>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border",
            isSubscribed
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-muted text-muted-foreground border-border"
          )}
        >
          <span
            className={cn(
              "size-2 rounded-full",
              isSubscribed ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground"
            )}
          />
          {isSubscribed ? "Appareil abonné" : "Non activé sur cet appareil"}
        </span>
      </div>

      {feedback && (
        <div
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold",
            feedback.type === "error"
              ? "border-[#F47B56]/40 bg-[#F47B56]/10 text-[#D65A32]"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          )}
        >
          <CheckCircle2 size={15} className="shrink-0" />
          <span>{feedback.message}</span>
        </div>
      )}

      {needsMigration && (
        <div className="rounded-2xl border border-[#3D998A]/25 bg-[#F3EFE6] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1A3C34]">
              <Database size={15} className="text-[#3D998A]" />
              <span>
                Table Supabase <code>admin_push_subscriptions</code> requise
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(PUSH_SQL_MIGRATION);
                setCopiedSql(true);
                setTimeout(() => setCopiedSql(false), 2500);
              }}
              className="h-7 rounded-lg bg-[#3D998A] text-white text-[11px] font-bold cursor-pointer"
            >
              <Copy size={12} className="me-1" />
              {copiedSql ? "SQL copié !" : "Copier le SQL"}
            </Button>
          </div>
        </div>
      )}

      {!loading && !configured && (
        <div className="rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <strong>Configuration VAPID requise :</strong> Ajoutez{" "}
          <code>NEXT_PUBLIC_VAPID_PUBLIC_KEY</code> et{" "}
          <code>VAPID_PRIVATE_KEY</code> dans vos variables d&apos;environnement (Vercel /{" "}
          <code>.env.local</code>) pour activer l&apos;envoi Web Push.
        </div>
      )}

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <LoaderCircle size={18} className="animate-spin text-[#3D998A]" />
          <span>Vérification de l&apos;état Web Push...</span>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {!isSubscribed ? (
              <Button
                type="button"
                disabled={!supported || !configured || busy}
                onClick={() => void handleEnablePush()}
                className="rounded-xl bg-[#3D998A] hover:bg-[#2E7D70] text-white text-xs font-bold px-5 cursor-pointer disabled:opacity-50"
              >
                {busy ? (
                  <LoaderCircle size={15} className="animate-spin me-2" />
                ) : (
                  <Bell size={15} className="me-2" />
                )}
                Activer les notifications sur cet appareil
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing}
                  onClick={() => void handleSendTest()}
                  className="rounded-xl border-[#3D998A]/35 text-xs font-bold cursor-pointer"
                >
                  {testing ? (
                    <LoaderCircle size={14} className="animate-spin me-1.5" />
                  ) : (
                    <Send size={14} className="me-1.5 text-[#3D998A]" />
                  )}
                  Tester la notification
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleDisablePush()}
                  className="rounded-xl border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold cursor-pointer"
                >
                  <BellOff size={14} className="me-1.5" />
                  Désactiver sur cet appareil
                </Button>
              </>
            )}
          </div>

          {/* Granular Event Checkboxes */}
          <div className="space-y-2.5 pt-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Types d’alertes
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {PREF_ITEMS.map((item) => {
                const Icon = item.icon;
                const enabled = prefs[item.key];
                return (
                  <label
                    key={item.key}
                    className={cn(
                      "flex items-start justify-between gap-3 rounded-2xl border p-3.5 transition-colors cursor-pointer",
                      enabled
                        ? "border-[#3D998A]/40 bg-[#3D998A]/8"
                        : "border-border bg-muted/20 opacity-75"
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <Icon
                        size={17}
                        className={cn(
                          "mt-0.5 shrink-0",
                          enabled ? "text-[#3D998A]" : "text-muted-foreground"
                        )}
                      />
                      <div>
                        <span className="block text-xs font-bold text-foreground">
                          {item.label}
                        </span>
                        <span className="block text-[11px] text-muted-foreground leading-snug mt-0.5">
                          {item.description}
                        </span>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => void handleTogglePreference(item.key)}
                      className="accent-[#3D998A] size-4 mt-0.5 shrink-0 cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
