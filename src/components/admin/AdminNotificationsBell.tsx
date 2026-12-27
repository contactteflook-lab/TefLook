"use client";

import { adminFetch } from "@/lib/admin-offline";
import { startVisiblePolling } from "@/lib/visible-polling";
import { useAdminPermissions } from "./AdminPermissionsContext";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, MessageCircle, ShoppingBag, Star, X } from "lucide-react";
import {
  formatRelativeTimeFr,
  getReadNotificationIds,
  mapOrderToNotification,
  mapReviewToNotification,
  markAllNotificationsRead,
  markNotificationRead,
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
  order: { title: "Nouvelle commande", Icon: ShoppingBag },
  whatsapp: { title: "Message WhatsApp", Icon: MessageCircle },
  review: { title: "Nouvel avis client", Icon: Star },
};

const filters = [
  { id: "all", label: "Tout" },
  { id: "unread", label: "Non lues" },
] as const;

const panelActionClass = "grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)] aria-disabled:cursor-default aria-disabled:opacity-40 md:size-8";
const seenIdLimit = 256;
const staleLabel = "Notifications · Mise à jour indisponible";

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
    syncRequestRef.current = request;
    try {
      const response = await fetch("/api/admin/notifications/summary", { cache: "no-store", signal });
      if (!response.ok || response.headers.has("X-Teflook-Admin-Offline")) throw new Error("Notification summary unavailable");
      const { orders, reviews, whatsapp, pendingOrders }: AdminNotificationSummary = await response.json();
      if (signal.aborted) return;
      const readIds = new Set(getReadNotificationIds());
      setIsStale(!navigator.onLine);
      setWhatsappUnread(whatsapp.unread);
      onPendingOrdersChange(pendingOrders);

      const newestFirst = (a: AdminNotificationItem, b: AdminNotificationItem) =>
        Date.parse(b.createdAt) - Date.parse(a.createdAt);
      const latest = [
        ...orders.map((order) => mapOrderToNotification(order, readIds)),
        ...reviews.map((review) => mapReviewToNotification(review, readIds)),
        ...whatsapp.items,
      ]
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

    const syncReadFromStorage = () => {
      const readSet = new Set(getReadNotificationIds());
      setNotifications((prev) =>
        prev.map((item) => item.type === "whatsapp" ? item : { ...item, isRead: readSet.has(item.id) })
      );
    };

    const handleCustomOrder = (e: Event) => {
      if (!canReadOrders) return;
      const order = (e as CustomEvent).detail;
      if (order?.id) {
        const readSet = new Set(getReadNotificationIds());
        pushIncomingNotification(mapOrderToNotification(order, readSet));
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
    window.addEventListener("teflook:notifications-read-updated", syncReadFromStorage);
    window.addEventListener("storage", syncReadFromStorage);
    window.addEventListener("offline", handleOffline);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("teflook_sync");
      channel.onmessage = (event) => {
        if (canReadOrders && event.data?.type === "cod-order-created" && event.data.order?.id) {
          const readSet = new Set(getReadNotificationIds());
          pushIncomingNotification(
            mapOrderToNotification(event.data.order, readSet)
          );
        } else if (event.data?.type === "notifications-read-updated") {
          syncReadFromStorage();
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
          const readSet = new Set(getReadNotificationIds());
          pushIncomingNotification(mapOrderToNotification(row, readSet));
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
          const readSet = new Set(getReadNotificationIds());
          pushIncomingNotification(mapReviewToNotification(row, readSet));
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
      window.removeEventListener(
        "teflook:notifications-read-updated",
        syncReadFromStorage
      );
      window.removeEventListener("storage", syncReadFromStorage);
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

  const unreadCount = whatsappUnread + notifications.filter((n) => n.type !== "whatsapp" && !n.isRead).length;
  const visibleNotifications = filter === "unread"
    ? notifications.filter((item) => !item.isRead)
    : notifications;

  function acknowledgeWhatsApp(id?: string) {
    void adminFetch("/api/admin/whatsapp-notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(id ? { id: id.slice("whatsapp:".length) } : {}),
    }).then(() => refreshNotifications.current?.()).catch(() => {});
  }

  function handleMarkAllRead() {
    if (unreadCount === 0) return;
    const allIds = notifications.filter((n) => n.type !== "whatsapp").map((n) => n.id);
    const updatedReadSet = new Set(markAllNotificationsRead(allIds));
    setNotifications((prev) =>
      prev.map((item) => item.type === "whatsapp" ? item : { ...item, isRead: updatedReadSet.has(item.id) })
    );
    if (whatsappUnread) acknowledgeWhatsApp();
  }

  function handleNotificationClick(item: AdminNotificationItem) {
    if (item.type === "whatsapp") {
      if (!item.isRead) acknowledgeWhatsApp(item.id);
    } else {
      markNotificationRead(item.id);
    }
    setNotifications((prev) =>
      prev.map((entry) =>
        entry.id === item.id ? { ...entry, isRead: true } : entry
      )
    );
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
          aria-label={isStale ? staleLabel : "Notifications"}
          title={isStale ? staleLabel : "Notifications"}
          className="admin-icon-button relative inline-flex"
        >
          <Bell size={18} />
          {isStale && <span aria-hidden="true" className="absolute -bottom-0.5 -left-0.5 size-2 rounded-full bg-[var(--admin-warning)] ring-2 ring-[var(--card)]" />}
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] text-[10px] font-extrabold flex items-center justify-center shadow-xs tabular-nums leading-none">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        {isOpen && (
          <section
            id="admin-notification-panel"
            aria-labelledby="admin-notification-title"
            className="admin-notification-panel flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-card shadow-lg"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 md:py-3">
              <div className="flex items-center gap-2 whitespace-nowrap">
                <h2 id="admin-notification-title" className="text-base font-semibold">
                  Notifications
                </h2>
                {unreadCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center whitespace-nowrap rounded-full bg-[var(--admin-accent-soft)] px-1.5 text-xs font-semibold tabular-nums text-[var(--admin-accent)]">
                    {unreadCount}
                    <span className="sr-only"> non {unreadCount === 1 ? "lue" : "lues"}</span>
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-disabled={unreadCount === 0}
                  aria-label="Tout marquer comme lu"
                  title="Tout marquer comme lu"
                  onClick={handleMarkAllRead}
                  className={panelActionClass}
                >
                  <CheckCheck size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Fermer les notifications"
                  title="Fermer les notifications"
                  onClick={closePanel}
                  className={panelActionClass}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
            </header>

            <div
              role="group"
              aria-label="Filtrer les notifications"
              className="flex shrink-0 gap-4 border-b border-[var(--border)] px-4"
            >
              {filters.map(({ id, label }) => (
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

            <div ref={listRef} className="min-h-0 max-h-96 overflow-y-auto overscroll-contain motion-safe:scroll-smooth">
              {visibleNotifications.length === 0 ? (
                <div className="space-y-3 px-4 py-9 text-center text-muted-foreground">
                  <div className="mx-auto grid size-10 place-items-center rounded-full bg-[var(--muted)]">
                    <Bell size={18} aria-hidden="true" />
                  </div>
                  <p className="text-sm">
                    {filter === "unread" ? "Aucune notification non lue" : "Aucune notification"}
                  </p>
                </div>
              ) : (
                <ul className="space-y-0.5 p-2">
                  {visibleNotifications.map((item) => {
                    const { title, Icon } = notificationTypes[item.type];
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleNotificationClick(item)}
                          className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[var(--muted)] focus-visible:bg-[var(--muted)]"
                        >
                          <span className="relative grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--admin-accent-soft)] text-[var(--admin-accent)]">
                            <Icon size={17} aria-hidden="true" />
                            {!item.isRead && (
                              <>
                                <span aria-hidden="true" className="absolute -top-0.5 -left-0.5 size-2.5 rounded-full bg-[#F67D56] ring-2 ring-[var(--card)]" />
                                <span className="sr-only">Non lue</span>
                              </>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-semibold leading-5">{title}</span>
                              <time dateTime={item.createdAt} className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                                {formatRelativeTimeFr(item.createdAt, nowMs)}
                              </time>
                            </span>
                            <span dir="auto" className="block truncate text-xs leading-5 text-muted-foreground">
                              {item.preview || item.meta || item.summary}
                            </span>
                          </span>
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
          role="status"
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
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <p className="text-xs font-bold text-[#1A3C34] leading-snug break-words">
              {liveToast.summary}
            </p>
            <p className="text-[11px] text-[#4B9393] font-medium mt-0.5 truncate">
              {liveToast.meta} — Cliquer pour voir
            </p>
          </button>

          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="Fermer la notification"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-[#1A3C34]/50 hover:bg-[#F3EFE6] hover:text-[#1A3C34] cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}
