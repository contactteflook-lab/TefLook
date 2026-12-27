"use client";

import { useTefLookLanguage } from "@/lib/teflook-language";
import { startVisiblePolling } from "@/lib/visible-polling";
import { useAdminPermissions } from "./AdminPermissionsContext";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check, CheckCheck, MessageCircle, ShoppingBag, Star, X } from "lucide-react";
import {
  formatNotificationTime,
  mapOrderToNotification,
  mapReviewToNotification,
  type AdminNotificationItem,
  type AdminNotificationSummary,
} from "@/lib/admin-notifications";
import {
  listenForNotificationAudioUnlock,
  playNotificationSound,
  playPushNotificationSound,
} from "@/lib/notification-sound";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { cn } from "@/lib/utils";

const notificationTypes = {
  order: { fr: "Nouvelle commande", ar: "طلب جديد", Icon: ShoppingBag },
  whatsapp: { fr: "Message WhatsApp", ar: "رسالة واتساب", Icon: MessageCircle },
  review: { fr: "Nouvel avis client", ar: "تقييم جديد", Icon: Star },
};

const filters = [
  { id: "all", fr: "Tout", ar: "الكل" },
  { id: "unread", fr: "Non lues", ar: "غير المقروءة" },
] as const;

const panelActionClass = "grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)] aria-disabled:cursor-default aria-disabled:opacity-40 md:size-8";
const seenIdLimit = 256;
type ReadChange = { ids: Set<string>; allWhatsApp: boolean };

function rememberIds(knownIds: Set<string>, items: AdminNotificationItem[]) {
  for (const { id } of items) {
    knownIds.delete(id);
    knownIds.add(id);
  }
  for (const id of knownIds) {
    if (knownIds.size <= seenIdLimit) break;
    knownIds.delete(id);
  }
}

function playItemSound(item: AdminNotificationItem) {
  if (!document.hasFocus()) return;
  if (item.type === "order") {
    playNotificationSound({ soundProfile: "order", orderId: item.id.slice("order:".length) });
  } else {
    playNotificationSound({ soundProfile: "default", notificationId: item.id });
  }
}

export function AdminNotificationsBell({ onPendingOrdersChange }: { onPendingOrdersChange: (count: number) => void }) {
  const router = useRouter();
  const { locale, direction } = useTefLookLanguage();
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const panelTitle = t("Notifications", "الإشعارات");
  const staleLabel = t("Notifications · Mise à jour indisponible", "الإشعارات · التحديث غير متاح");
  const readLabel = t("Marquer comme lue", "تحديد كمقروءة");
  const alreadyReadLabel = t("Notification lue", "إشعار مقروء");
  const markAllLabel = t("Tout marquer comme lu", "تحديد الكل كمقروء");
  const closeLabel = t("Fermer les notifications", "إغلاق الإشعارات");
  const { permissions, isSuperAdmin } = useAdminPermissions();
  const canReadOrders = isSuperAdmin || permissions.orders.view;
  const canReadReviews = isSuperAdmin || permissions.reviews.view;
  const [notifications, setNotifications] = useState<AdminNotificationItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const [liveToast, setLiveToast] = useState<AdminNotificationItem | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [whatsappUnread, setWhatsappUnread] = useState(0);
  const [isStale, setIsStale] = useState(false);
  const [pendingRead, setPendingRead] = useState<ReadChange | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const markingRead = useRef(false);
  const readVersion = useRef(0);
  const readIds = useRef(new Set<string>());

  const dropdownRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const isInitializedRef = useRef(false);
  const syncRequestRef = useRef<{ arrivals: Set<string> } | null>(null);
  const refreshNotifications = useRef<(() => void) | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showLiveAlert = useCallback((item: AdminNotificationItem) => {
    setLiveToast(item);
    playItemSound(item);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setLiveToast(null);
    }, 6000);
  }, []);

  const pushIncomingNotification = useCallback(
    (incoming: AdminNotificationItem) => {
      if (!incoming.id) return;
      const isBrandNew = !knownIdsRef.current.has(incoming.id);
      rememberIds(knownIdsRef.current, [incoming]);
      const arrivals = syncRequestRef.current?.arrivals;
      if (arrivals) rememberIds(arrivals, [incoming]);

      setNotifications((prev) => {
        const filtered = prev.filter((item) => item.id !== incoming.id);
        return [incoming, ...filtered].slice(0, 36);
      });

      if (isBrandNew && !incoming.isRead) {
        showLiveAlert(incoming);
      }
    },
    [showLiveAlert]
  );

  const syncNotifications = useCallback(async (signal: AbortSignal) => {
    const request = { arrivals: new Set<string>() };
    const version = readVersion.current;
    syncRequestRef.current = request;
    try {
      const response = await fetch("/api/admin/notifications/summary", { cache: "no-store", signal });
      if (!response.ok || response.headers.has("X-Teflook-Admin-Offline")) throw new Error("Notification summary unavailable");
      const { orders, reviews, whatsapp, pendingOrders, reads }: AdminNotificationSummary = await response.json();
      if (signal.aborted || version !== readVersion.current) return;
      const receipts = new Map((reads ?? []).filter((row) => row.is_read)
        .map((row) => [row.notification_id, row.read_at]));
      readIds.current = new Set(receipts.keys());
      setIsStale(!navigator.onLine);
      setWhatsappUnread(whatsapp.unread);
      onPendingOrdersChange(pendingOrders);

      const newestFirst = (a: AdminNotificationItem, b: AdminNotificationItem) =>
        Date.parse(b.createdAt) - Date.parse(a.createdAt);
      const latest = [
        ...orders.map((order) => mapOrderToNotification(order, readIds.current)),
        ...reviews.map((review) => mapReviewToNotification(review, readIds.current)),
        ...whatsapp.items,
      ]
        .map((item) => ({ ...item, readAt: receipts.get(item.id) ?? item.readAt }))
        .sort((a, b) => Number(a.isRead) - Number(b.isRead) || newestFirst(a, b));
      const newUnread = isInitializedRef.current
        ? latest.filter((item) => !knownIdsRef.current.has(item.id) && !item.isRead)
        : [];
      const firstNewUnread = newUnread[0];

      rememberIds(knownIdsRef.current, latest);
      isInitializedRef.current = true;
      const latestIds = new Set(latest.map(({ id }) => id));
      setNotifications((previous) => {
        const retained = previous.filter(({ id }) => !latestIds.has(id) && request.arrivals.has(id));
        return [...latest, ...retained]
          .sort((a, b) => Number(a.isRead) - Number(b.isRead) || newestFirst(a, b));
      });

      if (firstNewUnread) {
        showLiveAlert(firstNewUnread);
        const otherProfile = newUnread.find((item) => (item.type === "order") !== (firstNewUnread.type === "order"));
        if (otherProfile) playItemSound(otherProfile);
      }
    } catch (error) {
      if (!signal.aborted) setIsStale(true);
      throw error;
    } finally {
      if (syncRequestRef.current === request) syncRequestRef.current = null;
    }
  }, [onPendingOrdersChange, showLiveAlert]);

  useEffect(() => {
    const poll = startVisiblePolling(syncNotifications, {
      delay: 120_000,
      failureDelays: [120_000, 240_000, 600_000],
      initialOfflineRead: true,
    });
    refreshNotifications.current = poll.refresh;

    // Keep relative timestamps fresh every minute while mounted
    const tickInterval = setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);

    const handleOffline = () => {
      setIsStale(true);
    };

    const handleCustomOrder = (e: Event) => {
      if (!canReadOrders) return;
      const order = (e as CustomEvent).detail;
      if (order?.id) {
        pushIncomingNotification(mapOrderToNotification(order, readIds.current));
        poll.refresh();
      }
    };

    const stopListeningForAudioUnlock = listenForNotificationAudioUnlock();
    const handlePushSound = (event: MessageEvent) => {
      if (event.source !== navigator.serviceWorker?.controller ||
          event.data?.type !== "teflook-admin-push-sound") return;
      const data = event.data.notification;
      if (data?.soundProfile === "order" && !canReadOrders) return;
      playPushNotificationSound(data);
      event.ports[0]?.postMessage(true);
    };

    navigator.serviceWorker?.addEventListener("message", handlePushSound);
    window.addEventListener("teflook:cod-order-created", handleCustomOrder);
    window.addEventListener("offline", handleOffline);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("teflook_sync");
      channel.onmessage = (event) => {
        if (canReadOrders && event.data?.type === "cod-order-created" && event.data.order?.id) {
          pushIncomingNotification(
            mapOrderToNotification(event.data.order, readIds.current)
          );
        }
      };
    }

    // Supabase Realtime subscription on orders & product_reviews INSERT events
    const supabase = getSupabaseBrowserClient();
    const realtimeChannel = canReadOrders || canReadReviews
      ? supabase?.channel("teflook-admin-notifications")
      : undefined;
    if (canReadOrders) {
      realtimeChannel?.on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "orders" },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row?.id) return;
          pushIncomingNotification(mapOrderToNotification(row, readIds.current));
        }
      );
    }
    if (canReadReviews) {
      realtimeChannel?.on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "product_reviews" },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined;
          if (!row?.id) return;
          pushIncomingNotification(mapReviewToNotification(row, readIds.current));
        }
      );
    }
    realtimeChannel?.subscribe();

    return () => {
      poll.stop();
      refreshNotifications.current = null;
      clearInterval(tickInterval);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      stopListeningForAudioUnlock();
      navigator.serviceWorker?.removeEventListener("message", handlePushSound);
      window.removeEventListener("teflook:cod-order-created", handleCustomOrder);
      window.removeEventListener("offline", handleOffline);
      if (channel) channel.close();
      if (supabase && realtimeChannel) {
        void supabase.removeChannel(realtimeChannel);
      }
    };
  }, [canReadOrders, canReadReviews, pushIncomingNotification, syncNotifications]);

  const closePanel = useCallback(() => {
    setIsOpen(false);
    bellRef.current?.focus();
  }, []);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;

    function handleOutsideClick(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") closePanel();
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [closePanel, isOpen]);

  const isPending = (item: AdminNotificationItem) =>
    pendingRead?.ids.has(item.id) || (pendingRead?.allWhatsApp && item.type === "whatsapp");
  const pendingWhatsApp = notifications.filter((item) => item.type === "whatsapp" && !item.isRead && isPending(item)).length;
  const unreadCount = (pendingRead?.allWhatsApp ? 0 : Math.max(0, whatsappUnread - pendingWhatsApp))
    + notifications.filter((item) => item.type !== "whatsapp" && !item.isRead && !isPending(item)).length;
  const visibleNotifications = filter === "unread"
    ? notifications.filter((item) => !item.isRead && !isPending(item))
    : notifications;

  async function markRead(item?: AdminNotificationItem) {
    if (markingRead.current || (item ? item.isRead : unreadCount === 0)) return;
    markingRead.current = true;
    const items = item ? [item] : notifications.filter((entry) => !entry.isRead);
    const allWhatsApp = !item && whatsappUnread > 0;
    const ids = items.filter((entry) => entry.type !== "whatsapp").map((entry) => entry.id);
    const whatsappId = item?.type === "whatsapp" ? item.id : undefined;
    setReadFailed(false);
    setPendingRead({ ids: new Set(items.map((entry) => entry.id)), allWhatsApp });

    async function acknowledge(path: string, payload: object) {
      const response = await fetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error("Notification acknowledgement failed");
    }

    const [activity, whatsapp] = await Promise.allSettled([
      ids.length ? acknowledge("/api/admin/notifications/summary", { ids }) : null,
      allWhatsApp || whatsappId ? acknowledge("/api/admin/whatsapp-notifications",
        whatsappId ? { id: whatsappId.slice("whatsapp:".length) } : {}) : null,
    ]);
    readVersion.current += 1;
    const acknowledged = new Set(activity.status === "fulfilled" ? ids : []);
    for (const id of acknowledged) readIds.current.add(id);
    const whatsappSaved = whatsapp.status === "fulfilled";
    if (whatsappSaved && whatsappId) acknowledged.add(whatsappId);
    if (whatsappSaved && (allWhatsApp || whatsappId)) {
      setWhatsappUnread((count) => allWhatsApp ? 0 : Math.max(0, count - 1));
    }

    setNotifications((previous) => previous.map((entry) =>
      acknowledged.has(entry.id) || (whatsappSaved && allWhatsApp && entry.type === "whatsapp")
        ? { ...entry, isRead: true }
        : entry
    ));
    setReadFailed(activity.status === "rejected" || whatsapp.status === "rejected");
    setPendingRead(null);
    markingRead.current = false;
    refreshNotifications.current?.();
  }

  function handleNotificationClick(item: AdminNotificationItem) {
    void markRead(item);
    setIsOpen(false);
    setLiveToast(null);
    router.push(item.href);
  }

  return (
    <>
      <div ref={dropdownRef} className="relative shrink-0">
        <button
          ref={bellRef}
          type="button"
          onClick={() => {
            setNowMs(Date.now());
            setIsOpen((prev) => !prev);
          }}
          aria-expanded={isOpen}
          aria-controls={isOpen ? "admin-notification-panel" : undefined}
          aria-label={isStale ? staleLabel : panelTitle}
          title={isStale ? staleLabel : panelTitle}
          className="admin-icon-button relative inline-flex"
        >
          <Bell size={18} />
          {isStale && <span aria-hidden="true" className="absolute -bottom-0.5 -start-0.5 size-2 rounded-full bg-[var(--admin-warning)] ring-2 ring-[var(--card)]" />}
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -end-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] text-[10px] font-extrabold flex items-center justify-center shadow-xs tabular-nums leading-none">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        {isOpen && (
          <section
            id="admin-notification-panel"
            dir={direction} lang={locale}
            aria-labelledby="admin-notification-title"
            className="admin-notification-panel flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-card shadow-lg"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 md:py-3">
              <div className="flex items-center gap-2 whitespace-nowrap">
                <h2 id="admin-notification-title" className="text-base font-semibold">
                  {panelTitle}
                </h2>
                {unreadCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center whitespace-nowrap rounded-full bg-[var(--admin-accent-soft)] px-1.5 text-xs font-semibold tabular-nums text-[var(--admin-accent)]">
                    {unreadCount}
                    <span className="sr-only"> {t("non lues", "غير مقروءة")}</span>
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-disabled={unreadCount === 0 || !!pendingRead}
                  aria-label={markAllLabel}
                  title={markAllLabel}
                  onClick={() => void markRead()}
                  className={panelActionClass}
                >
                  <CheckCheck size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={closeLabel}
                  title={closeLabel}
                  onClick={closePanel}
                  className={panelActionClass}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
            </header>

            <div
              role="group"
              aria-label={t("Filtrer les notifications", "تصفية الإشعارات")}
              className="flex shrink-0 gap-4 border-b border-[var(--border)] px-4"
            >
              {filters.map(({ id, [locale]: label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => {
                    setFilter(id);
                    if (listRef.current) listRef.current.scrollTop = 0;
                  }}
                  className="min-h-11 cursor-pointer whitespace-nowrap border-b-2 border-transparent px-1 text-sm font-medium text-muted-foreground transition-colors hover:text-[var(--foreground)] aria-pressed:border-[var(--admin-accent)] aria-pressed:text-[var(--admin-accent)]"
                >
                  {label}
                </button>
              ))}
            </div>

            {readFailed && <p role="alert" className="px-4 py-2 text-sm text-red-600">
              {t("Le marquage a échoué. Réessayez.", "تعذر تحديد الإشعارات كمقروءة. حاول مجددًا.")}
            </p>}
            <div ref={listRef} className="min-h-0 max-h-96 overflow-y-auto overscroll-contain motion-safe:scroll-smooth">
              {visibleNotifications.length === 0 ? (
                <div className="space-y-3 px-4 py-9 text-center text-muted-foreground">
                  <div className="mx-auto grid size-10 place-items-center rounded-full bg-[var(--muted)]">
                    <Bell size={18} aria-hidden="true" />
                  </div>
                  <p className="text-sm">
                    {filter === "unread" ? t("Aucune notification non lue", "لا إشعارات غير مقروءة") : t("Aucune notification", "لا إشعارات")}
                  </p>
                </div>
              ) : (
                <ul className="space-y-0.5 p-2">
                  {visibleNotifications.map((item) => {
                    const { [locale]: title, Icon } = notificationTypes[item.type];
                    const isRead = item.isRead || isPending(item);
                    return (
                      <li key={item.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleNotificationClick(item)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-2 py-2.5 text-start transition-colors hover:bg-[var(--muted)] focus-visible:bg-[var(--muted)]"
                        >
                          <span className="relative grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--admin-accent-soft)] text-[var(--admin-accent)]">
                            <Icon size={17} aria-hidden="true" />
                            {!isRead && (
                              <>
                                <span aria-hidden="true" className="absolute -top-0.5 -start-0.5 size-2.5 rounded-full bg-[#F67D56] ring-2 ring-[var(--card)]" />
                                <span className="sr-only">{t("Non lue", "غير مقروءة")}</span>
                              </>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-semibold leading-5">{title}</span>
                              <time dateTime={item.createdAt} className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                                {formatNotificationTime(item.createdAt, nowMs, locale)}
                              </time>
                            </span>
                            <span dir="auto" className="block truncate text-xs leading-5 text-muted-foreground">
                              {item.preview || item.meta || item.summary}
                            </span>
                          </span>
                        </button>
                        <button type="button" aria-disabled={isRead || !!pendingRead}
                          aria-label={isRead ? alreadyReadLabel : readLabel}
                          title={isRead ? alreadyReadLabel : readLabel}
                          onClick={() => { if (!isRead) void markRead(item); }}
                          className={panelActionClass + " shrink-0 text-[#2E6F65]"}>
                          <Check size={17} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Non-intrusive Real-Time Arrival Toast */}
      {liveToast && (
        <div
          role="status" dir={direction} lang={locale}
          className="fixed bottom-4 left-4 right-4 z-50 max-w-none w-auto sm:bottom-6 sm:right-6 sm:left-auto sm:max-w-sm sm:w-full rounded-2xl border border-[#4B9393]/25 bg-white p-4 shadow-2xl flex items-start gap-3 animate-in fade-in slide-in-from-bottom-4 duration-200"
        >
          <div
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-xl",
              liveToast.type === "order"
                ? "bg-[#F67D56] text-white"
                : "bg-[#4B9393] text-white"
            )}
          >
            {liveToast.type === "order" ? (
              <ShoppingBag size={16} />
            ) : (
              <Star size={16} />
            )}
          </div>

          <button
            type="button"
            onClick={() => handleNotificationClick(liveToast)}
            className="min-w-0 flex-1 text-start cursor-pointer"
          >
            <p className="text-xs font-bold text-[#1A3C34] leading-snug break-words">
              {notificationTypes[liveToast.type][locale]}
            </p>
            <p className="text-[11px] text-[#4B9393] font-medium mt-0.5 truncate">
              {liveToast.preview || liveToast.meta}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label={t("Fermer la notification", "إغلاق الإشعار")}
            className="grid size-7 shrink-0 place-items-center rounded-lg text-[#1A3C34]/50 hover:bg-[#F3EFE6] hover:text-[#1A3C34] cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}
