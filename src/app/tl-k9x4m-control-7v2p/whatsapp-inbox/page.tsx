"use client";

import { ADMIN_CONNECTION_REQUIRED, adminFetch, requireAdminConnection } from "@/lib/admin-offline";
import { type FormEvent, type ReactNode, Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, FileText, MessageCircle, MoreVertical, Pencil, Plus, RefreshCw, Reply, Search, Send, SlidersHorizontal, SmilePlus, Tag, Trash2, X } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { ADMIN_ORDERS_PATH, ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import { useTefLookLanguage } from "@/lib/teflook-language";
import {
  ORDER_TEMPLATES, WHATSAPP_CLASSIFICATION_FILTERS, WHATSAPP_FUNNEL_STAGES, WHATSAPP_SITUATIONS,
  isLegacyWhatsAppReaction, WHATSAPP_QUICK_REACTIONS, whatsAppReactionPreview, whatsAppReplyPreview,
  type OrderTemplate, type WhatsAppConversation, type WhatsAppCustomList, type WhatsAppInboxOrder, type WhatsAppLocale,
  type WhatsAppMessage, type WhatsAppMessageReaction,
} from "@/lib/whatsapp-types";
import { contrastText, inboxChipKeys, inboxChips, type InboxChip, type InboxChipColors } from "./filter-chips";
import { AUDIO_PREVIEW, isWhatsAppAudioMessage, type WhatsAppAudioFields } from "./audio-message";
import { VoiceNotePlayer } from "./voice-note-player";
import { ConversationRow, ListColor, QuickListAssignment, type QuickListTarget, type ThreadSummary } from "./quick-list-assignment";
import { startVisiblePolling } from "@/lib/visible-polling";
import { LOCAL_LISTS_KEY, localListsWithCounts, readLocalLists, writeLocalLists } from "./local-lists";

const API = "/api/admin/whatsapp-inbox";
const timeLabel = (time: string) => new Date(time).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const shortTime = new Intl.DateTimeFormat("fr-FR", { timeStyle: "short" });
const messageDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const senderLabels = { customer: "Client", bot: "Bot", admin: "Conseiller", template: "Modèle" };
const templateLabels: Record<OrderTemplate, string> = { confirmation: "Confirmation", reminder: "Rappel", shipped: "Expédition" };
const quoteStyle = "min-w-0 rounded-md border-s-4 border-emerald-600 bg-emerald-500/10 px-2.5 py-1.5";
const templateSelectStyle = "mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm";
const listColors = [
  ...new Set(["#2E6F65", "#E7B84B", "#4C8F8B", "#2563EB", "#7C3AED", "#DB2777", "#DC2626", "#B45309", "#15803D", "#475569",
    ...inboxChipKeys.map((key) => inboxChips[key].color)]),
];
const chipColors = (active: boolean) => active
  ? "border-primary bg-primary/10 text-foreground"
  : "border-border bg-background text-muted-foreground hover:bg-secondary";

type InboxMessage = WhatsAppMessage & WhatsAppAudioFields;
type ThreadPage = { thread: WhatsAppConversation; messages: InboxMessage[]; hasOlder: boolean; orders: WhatsAppInboxOrder[] };
type ClassificationField = (typeof WHATSAPP_CLASSIFICATION_FILTERS)[number]["field"];
type ReactionRow = { message_id: string; reactions: WhatsAppMessageReaction[]; reaction_error?: string | null };
type MutationResult = { success: boolean; source?: "gemini" | "fallback"; list?: WhatsAppCustomList; color?: string; reaction?: ReactionRow };
type EditorTarget = { type: "list"; list: WhatsAppCustomList | null; initialName?: string; initialColor?: string } | { type: "chip"; chip: InboxChip; color: string };

function QuoteText({ label, preview }: { label: string; preview: string }) {
  return (
    <>
      <span className="block text-xs font-semibold">{label}</span>
      <span dir="auto" className="line-clamp-2 break-words text-xs opacity-80">{preview}</span>
    </>
  );
}

const contactName = (thread: WhatsAppConversation) =>
  thread.manual_contact_name ?? thread.ai_contact_name ?? "Contact sans nom";

function ThreadBadges({ thread }: { thread: WhatsAppConversation }) {
  const colors: Record<ClassificationField, string> = {
    situation: "bg-emerald-100 text-emerald-950",
    funnel_stage: "bg-sky-100 text-sky-950",
    matched_persona_type: "bg-violet-100 text-violet-950",
  };
  return (
    <span className="flex flex-wrap gap-1 has-[span]:mt-1 md:has-[span]:mt-1.5">
      {WHATSAPP_CLASSIFICATION_FILTERS.map(({ field, label }) => {
        const value = thread[field];
        return value && (
          <span key={field} title={label}
            className={`max-w-full break-words rounded-md px-1.5 py-0.5 text-[10px] leading-tight font-medium md:text-[11px] ${colors[field]}`}>
            <span className="sr-only">{label} </span>{value}
          </span>
        );
      })}
    </span>
  );
}

async function request<T>(path = "", options?: RequestInit): Promise<T> {
  const res = await adminFetch(`${API}${path}`, { cache: "no-store", ...options });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Le service WhatsApp est indisponible.");
  return data;
}

function mutate(body: object) {
  return request<MutationResult>("", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

type QueueInboxRequest = (work: () => Promise<void>) => Promise<void>;

function startInboxPolling(queue: QueueInboxRequest, refresh: (signal: AbortSignal) => Promise<void>, initialDelay = 0) {
  return startVisiblePolling((signal) => queue(async () => {
    if (!signal.aborted && !document.hidden) await refresh(signal);
  }), {
    delay: 60_000,
    failureDelays: [60_000, 120_000, 300_000],
    initialDelay,
    initialOfflineRead: true,
  });
}

function FilterChipStrip({ children }: { children: ReactNode }) {
  const { direction, locale } = useTefLookLanguage();
  const strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const viewport = strip.current;
    const content = viewport?.firstElementChild;
    const wrapper = viewport?.parentElement;
    if (!viewport || !content || !wrapper) return;

    const desktopPointer = window.matchMedia("(min-width: 48rem) and (any-pointer: fine)");

    const updateEdges = () => {
      const { clientWidth, scrollLeft, scrollWidth } = viewport;
      const position = direction === "rtl" ? scrollWidth - clientWidth + scrollLeft : scrollLeft;
      const left = position > 1;
      const right = scrollWidth - clientWidth - position > 1;
      setEdges((current) => current.left === left && current.right === right ? current : { left, right });
    };

    // React's wheel listener is passive, so use a native listener to cancel page scrolling.
    const onWheel = (event: WheelEvent) => {
      const { deltaMode, deltaX, deltaY } = event;
      if (!desktopPointer.matches || !event.cancelable || event.ctrlKey || event.shiftKey ||
        Math.abs(deltaY) <= Math.abs(deltaX) || viewport.scrollWidth <= viewport.clientWidth) return;

      event.preventDefault();
      const unit = deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : deltaMode === WheelEvent.DOM_DELTA_PAGE ? viewport.clientWidth : 1;
      viewport.scrollLeft += deltaY * unit * (direction === "rtl" ? -1 : 1);
    };

    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(viewport);
    observer.observe(content);
    viewport.addEventListener("scroll", updateEdges);
    wrapper.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", updateEdges);
      wrapper.removeEventListener("wheel", onWheel);
    };
  }, [direction]);

  const arrowStyle = "absolute top-1/2 z-10 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-sm hover:bg-secondary hover:text-foreground md:flex";

  return (
    <div className="relative min-w-0 flex-1 max-md:contents">
      <div ref={strip} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        <div className="contents md:flex md:w-max md:shrink-0 md:items-center md:gap-1.5">
          {children}
        </div>
      </div>
      {edges.left && (
        <button type="button" aria-label={locale === "ar" ? "تمرير عوامل التصفية لليسار" : "Faire défiler les filtres vers la gauche"} className={`${arrowStyle} left-0`}
          onClick={() => strip.current?.scrollBy({ left: -160, behavior: "smooth" })}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      )}
      {edges.right && (
        <button type="button" aria-label={locale === "ar" ? "تمرير عوامل التصفية لليمين" : "Faire défiler les filtres vers la droite"} className={`${arrowStyle} right-0`}
          onClick={() => strip.current?.scrollBy({ left: 160, behavior: "smooth" })}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function ListEditor({ target, localLists, onClose, onSaved, onDeleted, onChipColorSaved, onCreateConfirmedList }: {
  target: EditorTarget;
  localLists: boolean;
  onClose: () => void;
  onSaved: (list: WhatsAppCustomList) => void;
  onDeleted: (id: string) => void;
  onChipColorSaved: (chip: InboxChip, color: string) => void;
  onCreateConfirmedList: (name: string, color: string) => void;
}) {
  const { locale } = useTefLookLanguage();
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const list = target.type === "list" ? target.list : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(list?.name ?? (target.type === "list" ? target.initialName ?? "" : ""));
  const [color, setColor] = useState(target.type === "chip" ? target.color : list?.color ?? target.initialColor ?? listColors[0]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const validColor = /^#[0-9a-f]{6}$/i.test(color.trim());
  const validFields = validColor && (target.type === "chip" || Boolean(name.trim()));

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || ((target.type === "chip" || !localLists) && !requireAdminConnection())) return;
    if (!confirmDelete && !validFields) return;
    setBusy(true);
    setError("");
    try {
      if (target.type === "chip") {
        const result = await mutate({ action: "update_chip_color", chip: target.chip, color: color.trim() });
        if (!result.color) throw new Error("La couleur enregistrée est indisponible.");
        onChipColorSaved(target.chip, result.color);
      } else if (confirmDelete && list) {
        if (localLists) {
          writeLocalLists((state) => {
            state.lists = state.lists.filter(({ id }) => id !== list.id);
            for (const [conversationId, ids] of Object.entries(state.memberships)) {
              const remaining = ids.filter((id) => id !== list.id);
              if (remaining.length) state.memberships[conversationId] = remaining;
              else delete state.memberships[conversationId];
            }
          });
        } else await mutate({ action: "delete_list", listId: list.id });
        onDeleted(list.id);
      } else {
        const fields = { name: name.trim(), color: color.trim().toUpperCase() };
        if (localLists) {
          const saved = { ...list, id: list?.id ?? crypto.randomUUID(), ...fields };
          writeLocalLists((state) => {
            state.lists = list ? state.lists.map((item) => item.id === list.id ? saved : item) : [...state.lists, saved];
          });
          onSaved(saved);
          return;
        }
        const result = await mutate(list
          ? { action: "update_list", listId: list.id, ...fields }
          : { action: "create_list", ...fields });
        if (!result.list) throw new Error("La liste enregistrée est indisponible.");
        onSaved(result.list);
      }
    } catch (err) {
      setError(locale === "ar" ? "تعذر حفظ التغيير." : err instanceof Error ? err.message : "Action impossible.");
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="whatsapp-list-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-border bg-card p-4 text-foreground shadow-xl backdrop:bg-black/55">
      <form onSubmit={submit} noValidate>
        <div className="flex items-center justify-between gap-3">
          <h2 id="whatsapp-list-title" className="font-semibold">
            {target.type === "chip" ? `${t("Couleur du filtre", "لون عامل التصفية")} · ${t(inboxChips[target.chip].label, inboxChips[target.chip].ar)}`
              : confirmDelete ? t("Supprimer la liste", "حذف القائمة") : list ? t("Modifier la liste", "تعديل القائمة") : t("Nouvelle liste", "قائمة جديدة")}
          </h2>
          <button type="button" aria-label={t("Fermer", "إغلاق")} disabled={busy} onClick={onClose} className="rounded-lg p-2 hover:bg-secondary disabled:opacity-50">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {confirmDelete ? (
          <p className="mt-3 text-sm text-muted-foreground">{t(`Supprimer « ${list?.name} » et retirer ses assignations ?`, `حذف «${list?.name}» وإلغاء إسناداتها؟`)}</p>
        ) : (
          <fieldset disabled={busy} className="mt-3 space-y-4">
            {target.type === "list" && (
              <label className="block text-sm font-medium">
                {t("Nom", "الاسم")}
                <input autoFocus required value={name} maxLength={60} dir="auto"
                  onChange={(event) => setName(event.target.value)}
                  className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2" />
              </label>
            )}
            <fieldset>
              <legend className="text-sm font-medium">{t("Couleur", "اللون")}</legend>
              <div className="my-2 flex flex-wrap gap-2">
                {listColors.map((swatch) => (
                  <button key={swatch} type="button" aria-label={swatch} aria-pressed={color.toUpperCase() === swatch}
                    className="grid size-9 place-items-center rounded-full border border-foreground/20"
                    style={{ backgroundColor: swatch, color: contrastText(swatch) }} onClick={() => setColor(swatch)}>
                    {color.toUpperCase() === swatch && <Check size={17} aria-hidden="true" />}
                  </button>
                ))}
              </div>
              <label className="block text-xs text-muted-foreground">
                {t("Code hexadécimal", "رمز اللون السداسي")}
                <input autoFocus={target.type === "chip"} value={color} onChange={(event) => setColor(event.target.value)} maxLength={7}
                  dir="ltr" aria-invalid={!validColor}
                  className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground" />
              </label>
            </fieldset>
          </fieldset>
        )}
        {target.type === "chip" && target.chip === "confirmed" && (
          <button type="button" disabled={busy} onClick={() => onCreateConfirmedList(t(inboxChips.confirmed.label, inboxChips.confirmed.ar), validColor ? color.trim().toUpperCase() : target.color)}
            className="mt-3 text-sm font-medium text-primary underline">
            {t("Créer une liste assignable « Confirmées »", "إنشاء قائمة قابلة للإسناد باسم «المؤكدة»")}
          </button>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {list && !confirmDelete && (
            <button type="button" disabled={busy} onClick={() => { setError(""); setConfirmDelete(true); }}
              className="me-auto inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm text-destructive hover:bg-secondary disabled:opacity-50">
              <Trash2 size={15} aria-hidden="true" /> {t("Supprimer", "حذف")}
            </button>
          )}
          <button type="button" disabled={busy} onClick={confirmDelete ? () => { setError(""); setConfirmDelete(false); } : onClose}
            className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">{t("Annuler", "إلغاء")}</button>
          <button type="submit" disabled={busy || (!confirmDelete && !validFields)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${confirmDelete ? "bg-red-700 text-white" : "bg-primary text-primary-foreground"}`}>
            {confirmDelete ? t("Supprimer", "حذف") : t("Enregistrer", "حفظ")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function ConversationPanel({ id, refreshList, onAssignment, assignmentOpen, onBack, queue }: {
  id: string; refreshList: () => void; onBack: () => void; queue: QueueInboxRequest;
  onAssignment: (target: QuickListTarget, listIds: string[] | undefined) => void; assignmentOpen: boolean;
}) {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const { locale } = useTefLookLanguage();
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const editable = isSuperAdmin || permissions.whatsapp_support.edit;
  const [page, setPage] = useState<(ThreadPage & { loadedAt: number }) | null>(null);
  const [older, setOlder] = useState<InboxMessage[]>([]);
  const olderIds = useRef<string[]>([]);
  const [hasOlder, setHasOlder] = useState<boolean>();
  const [draft, setDraft] = useState("");
  const [quotedMessage, setQuotedMessage] = useState<WhatsAppMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [reactionPicker, setReactionPicker] = useState<string | null>(null);
  const [pendingReactions, setPendingReactions] = useState<Record<string, string>>({});
  const savingReactions = useRef(new Set<string>());
  const [moreOpen, setMoreOpen] = useState(false);
  const [templateDraft, setTemplateDraft] = useState<{ orderId: string; kind: OrderTemplate; locale: WhatsAppLocale } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const lastRead = useRef<number | null>(null);
  const lifetime = useRef<AbortController | null>(null);
  const refreshThread = useRef<(() => void) | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    if (signal.aborted) return;
    const data = await request<ThreadPage>(`?id=${encodeURIComponent(id)}`, { signal });
    if (signal.aborted) return;
    setPage({ ...data, loadedAt: Date.now() });
    const revision = data.thread.inbound_revision;
    if (navigator.onLine && data.thread.unread_count > 0 && lastRead.current !== revision) {
      await mutate({ action: "read", id, revision });
      lastRead.current = revision;
      refreshList();
    }
  }, [id, refreshList]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const poll = startInboxPolling(queue, async (signal) => {
      try {
        await load(signal);
      } catch (err) {
        if (!signal.aborted) setError(err instanceof Error ? err.message : "Actualisation indisponible.");
        throw err;
      }
    });
    refreshThread.current = poll.refresh;
    return () => { controller.abort(); poll.stop(); refreshThread.current = null; };
  }, [load, queue]);

  const reactionRevision = page?.thread.reaction_revision;
  useEffect(() => {
    const ids = olderIds.current;
    if (!reactionRevision || ids.length === 0) return;
    const controller = new AbortController();
    const requests: URLSearchParams[] = [];
    for (let offset = 0; offset < ids.length; offset += 50) {
      const params = new URLSearchParams({ id, reactionMessageIds: ids.slice(offset, offset + 50).join(",") });
      requests.push(params);
    }
    void queue(async () => {
      if (controller.signal.aborted) return;
      const responses = await Promise.all(requests.map((params) =>
        request<{ reactions: ReactionRow[] }>(`?${params}`, { signal: controller.signal })));
      if (controller.signal.aborted) return;
      const updated = new Map(responses.flatMap(({ reactions }) => reactions.map((row) => [row.message_id, row] as const)));
      setOlder((previous) => previous.map((message) => {
        const row = updated.get(message.id);
        return row ? { ...message, reactions: row.reactions, reaction_error: row.reaction_error } : message;
      }));
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [id, queue, reactionRevision]);

  async function reactToMessage(messageId: string, emoji: string) {
    if (savingReactions.current.has(messageId) || !requireAdminConnection()) return;
    savingReactions.current.add(messageId);
    setPendingReactions((current) => ({ ...current, [messageId]: emoji }));
    setReactionPicker(null);
    setError("");
    try {
      await queue(async () => {
        const { reaction } = await mutate({ action: "react", id, messageId, emoji });
        if (!reaction) throw new Error(t("Impossible de lire la réaction enregistrée.", "تعذرت قراءة التفاعل المحفوظ."));
        const update = (message: InboxMessage) => message.id === messageId
          ? { ...message, reactions: reaction.reactions, reaction_error: reaction.reaction_error } : message;
        setPage((current) => current && { ...current, messages: current.messages.map(update) });
        setOlder((current) => current.map(update));
      });
    } catch (err) {
      setError(locale === "ar" ? "تعذر إرسال التفاعل عبر واتساب." : err instanceof Error ? err.message : "Impossible d’envoyer la réaction.");
    } finally {
      savingReactions.current.delete(messageId);
      setPendingReactions((current) => {
        const next = { ...current };
        delete next[messageId];
        return next;
      });
      refreshThread.current?.();
      refreshList();
    }
  }

  const lastMessageId = page?.messages.at(-1)?.id;
  useEffect(() => {
    const element = feed.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lastMessageId]);

  async function perform(action: { action: string } & Record<string, unknown>) {
    if (!requireAdminConnection()) return;
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return;
    setBusy(true);
    setError("");
    setNotice("");
    setAnalyzing(action.action === "reanalyze");
    try {
      const result = await mutate({ ...action, id });
      if (action.action === "reply") {
        setDraft("");
        setQuotedMessage(null);
      }
      if (action.action === "contact_name") setNameDraft(null);
      if (action.action === "send_template") {
        setTemplateDraft(null);
        setNotice("Modèle envoyé.");
      }
      if (result.source) {
        setNotice(result.source === "gemini" ? "Analyse mise à jour." : "Analyse limitée mise à jour. Relancez l’analyse pour obtenir des résultats plus complets.");
      }
      refreshList();
      await queue(() => load(signal));
    } catch (err) {
      if (action.action === "send_template") {
        await queue(() => load(signal)).catch(() => undefined);
        refreshList();
      }
      setError(err instanceof Error ? err.message : "Action impossible.");
    } finally {
      setBusy(false);
      setAnalyzing(false);
    }
  }

  async function loadOlder() {
    const oldest = older[0] ?? page?.messages[0];
    if (!oldest) return;
    const params = new URLSearchParams({ id, before: oldest.created_at, beforeId: oldest.id });
    setBusy(true);
    try {
      const result = await request<ThreadPage>(`?${params}`);
      olderIds.current = [...result.messages.map((message) => message.id), ...olderIds.current];
      setOlder((previous) => [...result.messages, ...previous]);
      setHasOlder(result.hasOlder);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Historique indisponible.");
    } finally {
      setBusy(false);
    }
  }

  const mobileBack = (
    <button type="button" onClick={onBack} aria-label="Retour aux conversations"
      className="col-start-1 row-start-1 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary md:hidden">
      <ChevronLeft size={20} aria-hidden="true" />
    </button>
  );
  const refreshButton = (
    <button type="button" title="Actualiser la conversation" aria-label="Actualiser la conversation"
      onClick={() => { setError(""); refreshThread.current?.(); }}
      className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-secondary">
      <RefreshCw size={15} aria-hidden="true" />
    </button>
  );
  if (!page) return (
    <div className="flex items-center gap-1 p-2 md:p-6">
      {mobileBack}
      <p className="text-sm text-muted-foreground" role="status">{error || "Chargement de la conversation…"}</p>
      {refreshButton}
    </div>
  );
  const { thread, messages, orders } = page;
  const linkedOrder = thread.pending_order_id || thread.order_id;
  const defaultOrder = orders.find((order) => order.id === linkedOrder)
    ?? orders.find((order) => order.id === thread.order_id) ?? orders[0];
  const canReply = thread.last_inbound_at && page.loadedAt - Date.parse(thread.last_inbound_at) < 24 * 60 * 60_000;
  const canViewOrder = isSuperAdmin || permissions.orders.view;
  const history = new Map([...older, ...messages].map((message) => [message.id, message]));
  const today = new Date(page.loadedAt);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const todayKey = today.toDateString();
  const yesterdayKey = yesterday.toDateString();
  const timeline = [...history.values()].map((message) => {
    const date = new Date(message.created_at);
    return { message, date, day: date.toDateString() };
  });
  const orderLink = linkedOrder && canViewOrder && (
    <Link prefetch={false} className="truncate underline" title={`#${linkedOrder}`}
      href={`${ADMIN_ORDERS_PATH}?orderId=${encodeURIComponent(linkedOrder)}`}>#{linkedOrder}</Link>
  );

  function send(event: FormEvent) {
    event.preventDefault();
    if (draft.trim() && !busy && canReply && thread.mode === "human") {
      void perform({ action: "reply", text: draft.trim(), replyToMessageId: quotedMessage?.id });
    }
  }

  function jumpToMessage(messageId: string) {
    const original = document.getElementById(`whatsapp-message-${messageId}`);
    original?.focus({ preventScroll: true });
    original?.scrollIntoView({ block: "center" });
  }

  return (
    <>
      <div className="grid max-h-[45%] shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-1 overflow-y-auto overscroll-contain border-b border-border px-1.5 py-1.5 md:flex md:flex-wrap md:items-center md:justify-between md:gap-3 md:p-3 lg:max-h-[55%] lg:p-4">
        <div className="contents md:block md:min-w-0">
          {mobileBack}
          <div className="contents md:block">
            <h2 dir="auto" title={contactName(thread)} className="col-start-2 row-start-1 self-center truncate text-[13px] leading-tight font-semibold md:whitespace-normal md:break-words md:text-base md:leading-normal">{contactName(thread)}</h2>
            <p className="col-span-2 col-start-2 row-start-2 flex items-baseline gap-1 text-[11px] leading-tight text-muted-foreground md:block md:text-xs md:leading-normal">
              <span className="shrink-0">+{thread.phone}</span>
              {orderLink && <span className="flex min-w-0 gap-1 md:hidden"><span aria-hidden="true">·</span>{orderLink}</span>}
            </p>
            <p className="hidden text-xs text-muted-foreground md:block">
              {thread.mode === "human" ? "Conseiller" : "Bot"}{orderLink && <> · {orderLink}</>}
            </p>
            <div className="col-span-2 col-start-2 row-start-3"><ThreadBadges thread={thread} /></div>
          </div>
        </div>
        {!editable && <div className="col-start-3 row-start-1">{refreshButton}</div>}
        {editable && (
          <div className="contents md:flex md:flex-wrap md:gap-2">
            <div className="col-start-3 row-start-1 flex items-center gap-0.5 md:contents">
              {refreshButton}
              <button type="button" aria-expanded={assignmentOpen} aria-haspopup="dialog"
                aria-label={t("Assigner à une liste", "الإسناد إلى قائمة")} title={t("Assigner à une liste", "الإسناد إلى قائمة")}
                onClick={(event) => onAssignment({
                  id, name: contactName(thread), anchor: event.currentTarget,
                  presentation: window.matchMedia("(min-width: 48rem)").matches ? "popover" : "sheet",
                }, thread.list_ids)}
                className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-secondary aria-expanded:bg-secondary md:inline-flex md:size-auto md:gap-1.5 md:rounded-lg md:border md:border-border md:px-3 md:py-2 md:text-sm md:font-semibold">
                <Tag size={16} aria-hidden="true" /> <span className="hidden md:inline">{t("Assigner à une liste", "الإسناد إلى قائمة")}</span>
              </button>
              <button type="button" disabled={busy} aria-expanded={templateDraft !== null} aria-label="Envoyer un modèle"
                title="Envoyer un modèle" onClick={() => {
                setTemplateDraft(templateDraft ? null : {
                  orderId: defaultOrder?.id ?? "", kind: "confirmation", locale: defaultOrder?.locale ?? thread.locale,
                });
              }} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-secondary aria-expanded:bg-secondary disabled:opacity-50 md:block md:size-auto md:rounded-lg md:border md:border-border md:px-3 md:py-2 md:text-sm md:font-semibold">
                <FileText size={16} aria-hidden="true" className="md:hidden" />
                <span className="hidden md:inline">Envoyer un modèle</span>
              </button>
              <button type="button" aria-label="Plus d’actions" aria-expanded={moreOpen}
                aria-controls="whatsapp-more-actions" onClick={() => setMoreOpen((open) => !open)}
                className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-secondary aria-expanded:bg-secondary md:hidden">
                <MoreVertical size={18} aria-hidden="true" />
              </button>
            </div>
            <div id="whatsapp-more-actions" className={`col-span-full flex-wrap gap-1 px-1.5 pt-1.5 md:contents ${moreOpen ? "flex" : "hidden"}`}>
              <button type="button" disabled={busy} onClick={() => void perform({ action: "reanalyze" })}
                className="rounded-lg border border-border px-2 py-1.5 text-xs font-semibold hover:bg-secondary disabled:opacity-50 md:px-3 md:py-2 md:text-sm">
                {analyzing ? "Analyse en cours…" : "Re-analyser"}
              </button>
              <button type="button" disabled={busy} aria-expanded={nameDraft !== null}
                onClick={() => setNameDraft(thread.manual_contact_name ?? thread.ai_contact_name ?? "")}
                className="rounded-lg border border-border px-2 py-1.5 text-xs font-semibold hover:bg-secondary disabled:opacity-50 md:px-3 md:py-2 md:text-sm">
                Modifier le nom
              </button>
              <button type="button" disabled={busy}
                onClick={() => void perform({ action: "mode", mode: thread.mode === "bot" ? "human" : "bot" })}
                className="rounded-lg border border-border px-2 py-1.5 text-xs font-semibold hover:bg-secondary disabled:opacity-50 md:px-3 md:py-2 md:text-sm">
                {thread.mode === "bot" ? "Prendre le relais" : "Réactiver le bot"}
              </button>
            </div>
          </div>
        )}
        {editable && templateDraft && (orders.length ? (
          <form className="col-span-full w-full min-w-0 px-1.5 pt-1.5 md:p-0" onSubmit={(event) => {
            event.preventDefault();
            if (!busy && orders.some((order) => order.id === templateDraft.orderId)) {
              void perform({ action: "send_template", ...templateDraft });
            }
          }}>
            <fieldset disabled={busy} className="grid grid-cols-1 gap-2 disabled:opacity-60 md:flex md:flex-wrap md:items-end">
              <label className="flex-1 text-xs font-medium">
                Commande
                <select required value={templateDraft.orderId} className={templateSelectStyle} onChange={(event) => {
                  const order = orders.find(({ id }) => id === event.target.value);
                  if (order) setTemplateDraft({ ...templateDraft, orderId: order.id, locale: order.locale });
                }}>
                  {!orders.some((order) => order.id === templateDraft.orderId) && <option value="">Sélectionner une commande</option>}
                  {orders.map((order) => <option key={order.id} value={order.id}>#{order.id} · {timeLabel(order.createdAt)}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium">
                Modèle
                <select value={templateDraft.kind} className={templateSelectStyle}
                  onChange={(event) => setTemplateDraft({ ...templateDraft, kind: event.target.value as OrderTemplate })}>
                  {ORDER_TEMPLATES.map((kind) => <option key={kind} value={kind}>{templateLabels[kind]}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium">
                Langue
                <select value={templateDraft.locale} className={templateSelectStyle}
                  onChange={(event) => setTemplateDraft({ ...templateDraft, locale: event.target.value as WhatsAppLocale })}>
                  <option value="fr">Français</option>
                  <option value="ar">Arabe</option>
                </select>
              </label>
              <button type="submit" className="rounded-lg bg-[#2A7B7B] px-3 py-1.5 text-sm font-semibold text-white">
                Envoyer
              </button>
            </fieldset>
          </form>
        ) : <p className="col-span-full w-full px-1.5 pt-1.5 text-xs text-muted-foreground md:p-0" role="status">Aucune commande COD.</p>)}
        {editable && nameDraft !== null && (
          <form className="col-span-full grid w-full min-w-0 grid-cols-1 gap-2 px-1.5 pt-1.5 md:flex md:flex-wrap md:items-end md:p-0" onSubmit={(event) => {
            event.preventDefault();
            if (nameDraft.trim() && !busy) void perform({ action: "contact_name", name: nameDraft.trim() });
          }}>
            <label className="flex-1 text-xs font-medium">
              Nom du contact
              <input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)}
                dir="auto" maxLength={120} required disabled={busy}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            </label>
            <button type="submit" disabled={busy || !nameDraft.trim()}
              className="rounded-lg bg-[#2A7B7B] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
              Enregistrer
            </button>
            {thread.manual_contact_name && (
              <button type="button" disabled={busy} onClick={() => void perform({ action: "contact_name", name: null })}
                className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">
                Rétablir le nom automatique
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setNameDraft(null)}
              className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">Annuler</button>
          </form>
        )}
        {notice && <p className="col-span-full w-full px-1.5 pt-1.5 text-xs text-muted-foreground md:p-0" role="status">{notice}</p>}
      </div>
      <div ref={feed} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain bg-secondary/25 p-2 md:gap-3 md:p-3 lg:p-4" aria-label="Messages">
        {(hasOlder ?? page.hasOlder) && (
          <button type="button" disabled={busy} onClick={() => void loadOlder()} className="mx-auto block text-xs underline disabled:opacity-50">
            Charger les messages précédents
          </button>
        )}
        {history.size === 0 && <p className="text-sm text-muted-foreground">Aucun message.</p>}
        {timeline.map(({ message, date, day }, index) => {
          const divider = timeline[index - 1]?.day !== day && (
            <div className="my-1 flex shrink-0 justify-center md:hidden">
              <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {day === todayKey ? "Aujourd'hui" : day === yesterdayKey ? "Hier" : messageDate.format(date)}
              </span>
            </div>
          );
          const isAudio = isWhatsAppAudioMessage(message);
          if (!isAudio && isLegacyWhatsAppReaction(message.body)) {
            return (
              <Fragment key={message.id}>
                {divider}
                <div id={`whatsapp-message-${message.id}`} tabIndex={-1} className="flex justify-center">
                  <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs text-muted-foreground">
                    {whatsAppReactionPreview(message.reaction_emoji)}
                  </span>
                </div>
              </Fragment>
            );
          }
          const savedReactions = message.reactions?.filter(({ emoji }) => emoji) ?? [];
          const pending = pendingReactions[message.id];
          const reactions = pending === undefined ? savedReactions : [
            ...savedReactions.filter(({ actor }) => actor !== "admin"),
            ...(pending ? [{ actor: "admin" as const, emoji: pending, reactor_phone: "", reacted_at: "" }] : []),
          ];
          const ownEmoji = reactions.find(({ actor }) => actor === "admin")?.emoji;
          const canReact = editable && message.direction === "inbound" && message.meta_message_id
            && page.loadedAt - date.getTime() < 30 * 24 * 60 * 60_000;
          const original = message.reply_to_message_id ? history.get(message.reply_to_message_id) : undefined;
          const hasQuote = message.reply_to_message_id || message.reply_to_wamid || message.reply_to_preview;
          const quote = hasQuote && (
            <QuoteText
              label={original ? senderLabels[original.sender_type] : "Message cité"}
              preview={message.reply_to_preview || (original && whatsAppReplyPreview(original.body)) || "Message d’origine indisponible"}
            />
          );
          return (
            <Fragment key={message.id}>
              {divider}
              <article id={`whatsapp-message-${message.id}`} tabIndex={-1}
                className={`relative max-w-[85%] shrink-0 rounded-2xl border border-border px-3 py-2 text-[13px] leading-snug focus:ring-2 focus:ring-primary md:px-3.5 md:py-2.5 md:text-sm ${message.direction === "inbound" ? "me-auto bg-card" : "ms-auto bg-(--admin-accent-soft) text-foreground"}`}>
                {quote && (original ? (
                  <button type="button" onClick={() => jumpToMessage(original.id)} title="Voir le message d’origine"
                    className={`${quoteStyle} mb-2 block w-full text-start hover:bg-emerald-500/20`}>
                    {quote}
                  </button>
                ) : <div className={`${quoteStyle} mb-2`}>{quote}</div>)}
                {isAudio && (
                  <VoiceNotePlayer key={message.audio_metadata?.media_id ?? "missing"} mediaId={message.audio_metadata?.media_id}
                    label={message.audio_metadata?.is_voice === false ? "Message audio" : AUDIO_PREVIEW} />
                )}
                {(!isAudio || message.persona_source === "audio") && (
                  <div dir="auto" className={`whitespace-pre-wrap [overflow-wrap:anywhere]${isAudio ? " mt-2" : ""}`}>{message.body}</div>
                )}
                <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-1.5 text-[10px] md:mt-1 md:justify-between md:gap-x-3 md:gap-y-1 md:text-[11px]">
                  <time dateTime={message.created_at} title={timeLabel(message.created_at)} className="tabular-nums opacity-70">
                    <span className="md:hidden">{shortTime.format(date)}</span>
                    <span className="hidden md:inline">{senderLabels[message.sender_type]} · {timeLabel(message.created_at)}</span>
                    {message.delivery_state === "failed" && " · Échec"}
                  </time>
                  {canReact && (
                    <button type="button" aria-label={t("Réagir au message", "التفاعل مع الرسالة")} title={t("Réagir au message", "التفاعل مع الرسالة")}
                      aria-expanded={reactionPicker === message.id} disabled={pending !== undefined}
                      onClick={() => setReactionPicker((current) => current === message.id ? null : message.id)}
                      className="grid size-7 place-items-center rounded-md text-primary hover:bg-primary/10 disabled:opacity-50">
                      <SmilePlus size={16} aria-hidden="true" />
                    </button>
                  )}
                  {editable && (
                    <button type="button" aria-label="Répondre" title="Répondre" disabled={busy || !canReply || thread.mode !== "human"} onClick={() => {
                      setQuotedMessage(message);
                      composer.current?.focus();
                    }} className="inline-flex min-h-5 items-center gap-1 rounded px-1 py-0.5 font-medium opacity-75 hover:bg-current/10 hover:opacity-100 disabled:opacity-45 md:opacity-100 md:hover:underline">
                      <Reply size={13} aria-hidden="true" /> <span className="hidden md:inline">Répondre</span>
                    </button>
                  )}
                </div>
                {message.delivery_state === "failed" && message.delivery_error && (
                  <p dir="auto" className="mt-1 break-words text-xs text-destructive">{message.delivery_error}</p>
                )}
                {reactions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">
                  {reactions.map(({ emoji, actor, reactor_phone, reacted_at }) => {
                    const admin = actor === "admin";
                    const label = admin ? t("TefLook", "تيف لوك") : t("Contact", "جهة الاتصال");
                    return <span key={`${actor ?? "contact"}:${reactor_phone}:${reacted_at}:${emoji}`}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${admin ? "border-[#4C8F8B] bg-primary/10" : "border-[#E7B84B] bg-[#E7B84B]/15"}`}>
                      <span className="text-sm">{emoji}</span>{label}
                    </span>;
                  })}
                </div>}
                {canReact && reactionPicker === message.id && (
                  <div role="group" aria-label={t("Choisir un emoji", "اختيار رمز تعبيري")}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setReactionPicker(null);
                        event.currentTarget.parentElement?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus();
                      }
                    }}
                    className="mt-1 flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1">
                    {WHATSAPP_QUICK_REACTIONS.map((emoji) => (
                      <button key={emoji} type="button" aria-pressed={ownEmoji === emoji}
                        onClick={() => void reactToMessage(message.id, ownEmoji === emoji ? "" : emoji)}
                        className="grid size-9 place-items-center rounded-md text-lg hover:bg-secondary aria-pressed:bg-primary/15">{emoji}</button>
                    ))}
                    {ownEmoji && <button type="button" onClick={() => void reactToMessage(message.id, "")}
                      className="min-h-9 rounded-md px-2 text-xs hover:bg-secondary">{t("Retirer", "إزالة")}</button>}
                  </div>
                )}
                {message.reaction_error && pending === undefined && <p dir="auto" role="status" className="mt-1 text-xs text-destructive">
                  {t(`Échec de la réaction · ${message.reaction_error}`, "تعذر إرسال التفاعل عبر واتساب.")}
                </p>}
              </article>
            </Fragment>
          );
        })}
      </div>
      {error && <p className="px-4 pt-2 text-sm text-rose-600" role="alert">{error}</p>}
      {editable && (
        <form onSubmit={send} className="shrink-0 border-t border-border px-2 py-1.5 md:p-3 lg:p-4">
          {quotedMessage && (
            <div className={`${quoteStyle} mb-2 flex items-start justify-between gap-2`}>
              <div className="min-w-0 flex-1">
                <QuoteText label={`Réponse à ${senderLabels[quotedMessage.sender_type]}`}
                  preview={whatsAppReplyPreview(quotedMessage.body) || "Message d’origine indisponible"} />
              </div>
              <button type="button" aria-label="Retirer la citation" disabled={busy} onClick={() => {
                setQuotedMessage(null);
                composer.current?.focus();
              }} className="rounded p-1 hover:bg-emerald-500/20 disabled:opacity-50">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="flex items-center gap-1.5 md:items-end md:gap-2">
            <textarea ref={composer} aria-label="Votre réponse" placeholder="Écrire une réponse…" rows={2} maxLength={4096}
              value={draft} onChange={(event) => setDraft(event.target.value)} readOnly={busy}
              disabled={!canReply || thread.mode !== "human"}
              className="h-9 min-w-0 flex-1 resize-none border border-border bg-background px-3.5 py-2 text-[13px] leading-snug disabled:opacity-55 max-md:rounded-full! md:h-auto md:max-h-[20dvh] md:min-h-11 md:rounded-lg md:p-2.5 md:text-sm lg:resize-y" />
            <button type="submit" aria-label="Envoyer" disabled={!draft.trim() || busy || !canReply || thread.mode !== "human"}
              className="flex size-9 shrink-0 items-center justify-center gap-2 rounded-full bg-[#2A7B7B] text-white disabled:opacity-50 md:size-auto md:rounded-lg md:px-3 md:py-2.5 md:text-sm md:font-semibold">
              <Send size={15} aria-hidden="true" /> <span className="hidden md:inline">Envoyer</span>
            </button>
          </div>
          {(!canReply || thread.mode !== "human") && (
            <p className="mt-1 text-[11px] text-muted-foreground md:mt-2 md:text-xs">
              {canReply ? "Relais requis pour répondre." : "Fenêtre WhatsApp de 24 h fermée."}
            </p>
          )}
        </form>
      )}
    </>
  );
}

function Inbox() {
  const router = useRouter();
  const { locale, direction } = useTefLookLanguage();
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const editable = isSuperAdmin || permissions.whatsapp_support.edit;
  const selected = useSearchParams().get("conversation") ?? "";
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [personaTypes, setPersonaTypes] = useState<string[]>([]);
  const [customLists, setCustomLists] = useState<WhatsAppCustomList[]>([]);
  const [listsReady, setListsReady] = useState(false);
  const [localLists, setLocalLists] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [threadTotal, setThreadTotal] = useState(0);
  const [reactedCount, setReactedCount] = useState(0);
  const [chipColorOverrides, setChipColorOverrides] = useState<InboxChipColors>({});
  const [chip, setChip] = useState<InboxChip>("all");
  const [listId, setListId] = useState("");
  const [listEditor, setListEditor] = useState<EditorTarget | null>(null);
  const [quickListTarget, setQuickListTarget] = useState<QuickListTarget | null>(null);
  const [memberships, setMemberships] = useState<Record<string, string[]>>({});
  const [pendingAssignments, setPendingAssignments] = useState<Record<string, boolean>>({});
  const savingAssignments = useRef(new Set<string>());
  const [membershipError, setMembershipError] = useState("");
  const [assignmentError, setAssignmentError] = useState<{ id: string; message: string } | null>(null);
  const [filters, setFilters] = useState<Partial<Record<ClassificationField, string>>>({});
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const listNavigation = useRef(false);
  const stopListPolling = useRef<(() => void) | null>(null);
  const inboxRequests = useRef(Promise.resolve());
  const queue = useCallback<QueueInboxRequest>((work) => {
    const request = inboxRequests.current.then(work);
    inboxRequests.current = request.catch(() => undefined);
    return request;
  }, []);
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const refreshList = useCallback(() => setRefreshRevision((revision) => revision + 1), []);
  const closeQuickLists = useCallback(() => setQuickListTarget(null), []);
  const assignmentId = quickListTarget?.id;

  useEffect(() => {
    if (!localLists) return;
    const sync = (event: StorageEvent) => { if (event.key === LOCAL_LISTS_KEY) refreshList(); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [localLists, refreshList]);

  useEffect(() => {
    const params = new URLSearchParams({ phone, chip, page: String(pageIndex) });
    if (listId) params.set("listId", listId);
    if (assignmentId) params.set("assignmentId", assignmentId);
    for (const { field } of WHATSAPP_CLASSIFICATION_FILTERS) {
      const value = filters[field];
      if (value) params.set(field, value);
    }
    async function refresh(signal: AbortSignal) {
      const data = await request<{
        threads: ThreadSummary[]; personaTypes: string[]; customLists: WhatsAppCustomList[];
        chipColors: InboxChipColors; memberships: Record<string, string[]> | null;
        localLists: boolean; total: number; reactedCount: number;
      }>(`?${params}`, { signal }).catch((err) => {
        if (!signal.aborted) setError(err instanceof Error ? err.message : "Actualisation indisponible.");
        throw err;
      }).finally(() => {
        if (!signal.aborted) setLoading(false);
      });
      if (signal.aborted) return;
      let local: ReturnType<typeof readLocalLists> | null = null;
      if (data.localLists) {
        try {
          local = readLocalLists();
        } catch (error) {
          setError("Impossible d’accéder aux listes enregistrées dans ce navigateur.");
          throw error;
        }
      }
      const lists = local ? localListsWithCounts(local) : data.customLists;
      setThreads(data.threads);
      setThreadTotal(data.total);
      setReactedCount(data.reactedCount);
      if (pageIndex && pageIndex * 100 >= data.total) setPageIndex(Math.max(0, Math.ceil(data.total / 100) - 1));
      setQuickListTarget((current) => current && !current.anchor.isConnected ? null : current);
      setPersonaTypes(data.personaTypes);
      setCustomLists(lists);
      setLocalLists(data.localLists);
      setListsReady(true);
      setChipColorOverrides(data.chipColors ?? {});
      if (listId && !lists.some((list) => list.id === listId)) { setListId(""); setPageIndex(0); }
      setError("");
      if (!data.memberships && data.threads.length && data.customLists.length) {
        setMembershipError(navigator.onLine ? "Impossible de charger les assignations aux listes." : ADMIN_CONNECTION_REQUIRED);
        throw new Error("List memberships unavailable");
      }
      if (local) setMemberships(local.memberships);
      else setMemberships((current) => ({ ...current, ...data.memberships }));
      setMembershipError("");
    }
    const poll = startInboxPolling(queue, refresh, 200);
    stopListPolling.current = poll.stop;
    return poll.stop;
  }, [assignmentId, chip, filters, listId, pageIndex, phone, queue, refreshRevision]);

  function assignedListIds(id: string) {
    const saved = memberships[id] ?? (localLists ? [] : undefined);
    if (!saved) return undefined;
    return customLists.filter((list) => pendingAssignments[`${id}:${list.id}`] ?? saved.includes(list.id)).map((list) => list.id);
  }

  async function toggleAssignment(id: string, listId: string, assigned: boolean) {
    const key = `${id}:${listId}`;
    if (savingAssignments.current.has(key)) return;
    if (!localLists && !requireAdminConnection()) {
      setAssignmentError({ id, message: ADMIN_CONNECTION_REQUIRED });
      return;
    }
    savingAssignments.current.add(key);
    setPendingAssignments((current) => ({ ...current, [key]: assigned }));
    setAssignmentError(null);
    try {
      if (localLists) {
        writeLocalLists((state) => {
          if (!state.lists.some((list) => list.id === listId)) throw new Error(t("Cette liste a été supprimée.", "حُذفت هذه القائمة."));
          const ids = (state.memberships[id] ?? []).filter((existing) => existing !== listId);
          if (assigned) ids.push(listId);
          if (ids.length) state.memberships[id] = ids;
          else delete state.memberships[id];
        });
      } else await mutate({ action: "toggle_conversation_list", id, listId, assigned });
      // A poll started before this write completed may still contain the previous membership.
      stopListPolling.current?.();
      setMemberships((current) => {
        const ids = (current[id] ?? []).filter((existing) => existing !== listId);
        return { ...current, [id]: assigned ? [...ids, listId] : ids };
      });
      setCustomLists((current) => current.map((list) => list.id === listId
        ? { ...list, count: Math.max(0, (list.count ?? 0) + (assigned ? 1 : -1)) } : list));
      refreshList();
    } catch (err) {
      setAssignmentError({ id, message: err instanceof Error ? err.message : "Impossible de modifier cette assignation." });
    } finally {
      savingAssignments.current.delete(key);
      setPendingAssignments((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  }

  function saveChipColor(key: InboxChip, color: string) {
    stopListPolling.current?.();
    setChipColorOverrides((current) => ({ ...current, [key]: color }));
    setListEditor(null);
    refreshList();
  }

  function saveList(list: WhatsAppCustomList) {
    stopListPolling.current?.();
    setCustomLists((current) => current.some(({ id }) => id === list.id)
      ? current.map((item) => item.id === list.id ? { ...item, ...list } : item)
      : [...current, { ...list, count: 0 }]);
    setChip("all");
    setListId(list.id);
    setPageIndex(0);
    setListEditor(null);
    refreshList();
  }

  function deleteList(id: string) {
    stopListPolling.current?.();
    setCustomLists((current) => current.filter((list) => list.id !== id));
    setListId((current) => current === id ? "" : current);
    setListEditor(null);
    setPageIndex(0);
    refreshList();
  }

  function returnToList() {
    if (listNavigation.current) {
      listNavigation.current = false;
      router.back();
    } else {
      router.replace(ADMIN_WHATSAPP_INBOX_PATH, { scroll: false });
    }
  }

  const visibleThreads = listId ? threads.filter(({ id }) => assignedListIds(id)?.includes(listId) ?? !localLists) : threads;
  const lastPage = Math.max(0, Math.ceil(threadTotal / 100) - 1);
  const pendingCounts = new Map<string, number>();
  for (const [key, assigned] of Object.entries(pendingAssignments)) {
    const [conversationId, customListId] = key.split(":");
    if (assigned === (memberships[conversationId]?.includes(customListId) ?? false)) continue;
    pendingCounts.set(customListId, (pendingCounts.get(customListId) ?? 0) + (assigned ? 1 : -1));
  }
  return (
    <div lang={locale} dir={direction} className="admin-inbox-layout gap-4 md:gap-2 lg:gap-4">
      {editable && quickListTarget && (
        <QuickListAssignment key={`${quickListTarget.id}:${quickListTarget.presentation}`} target={quickListTarget}
          lists={customLists} assignedIds={assignedListIds(quickListTarget.id)} loadError={membershipError}
          listsReady={listsReady} listError={error}
          pending={(id) => `${quickListTarget.id}:${id}` in pendingAssignments}
          error={assignmentError?.id === quickListTarget.id ? assignmentError.message : ""}
          onToggle={(id, assigned) => void toggleAssignment(quickListTarget.id, id, assigned)}
          onRetry={refreshList} onClose={closeQuickLists}
          onEdit={(list) => { closeQuickLists(); setListEditor({ type: "list", list }); }} />
      )}
      {editable && listEditor && (
        <ListEditor key={listEditor.type} target={listEditor} localLists={localLists} onClose={() => setListEditor(null)}
          onCreateConfirmedList={(initialName, initialColor) => setListEditor({ type: "list", list: null, initialName, initialColor })}
          onSaved={saveList} onDeleted={deleteList} onChipColorSaved={saveChipColor} />
      )}
      <h1 className={selected ? "sr-only lg:not-sr-only" : "md:px-2 lg:px-0"}>WhatsApp Inbox</h1>
      <div className="admin-inbox-panes grid min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden rounded-xl border border-border bg-card max-md:rounded-2xl lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
        <aside aria-label={t("Conversations", "المحادثات")} className={`relative min-h-0 min-w-0 flex-col border-border lg:flex lg:border-e ${selected ? "hidden" : "flex"}`}>
          <div className="flex shrink-0 items-center gap-2.5 px-3 pb-2 pt-3 md:gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Rechercher un numéro</span>
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="search" inputMode="tel" placeholder="Numéro"
                value={phone} dir="ltr" onChange={(event) => { setPhone(event.target.value); setPageIndex(0); }}
                className="h-10 w-full rounded-lg border border-border bg-background pe-2 ps-9 text-sm" />
            </label>
            <button type="button" title="Actualiser les conversations" aria-label="Actualiser les conversations"
              onClick={refreshList} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-secondary">
              <RefreshCw size={15} aria-hidden="true" />
            </button>
            <button type="button" aria-expanded={filtersOpen} aria-controls="whatsapp-filters"
              onClick={() => setFiltersOpen((open) => !open)}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm font-medium hover:bg-secondary">
              <SlidersHorizontal size={15} aria-hidden="true" />
              Filtres
              {activeFilters > 0 && (
                <span className="rounded-full bg-secondary px-1.5 text-xs font-semibold tabular-nums">
                  {activeFilters}<span className="sr-only"> actifs</span>
                </span>
              )}
            </button>
          </div>
          <div role="group" aria-label="Filtres rapides et listes" className="flex min-w-0 shrink-0 items-center gap-2 border-b border-border px-3 pb-2">
            <FilterChipStrip>
              {inboxChipKeys.map((key) => {
                const { label: fr, ar, color: defaultColor } = inboxChips[key];
                const label = t(fr, ar);
                const color = chipColorOverrides[key] ?? defaultColor;
                const active = !listId && chip === key;
                const activeText = active ? contrastText(color) : undefined;
                return (
                  <div key={key} className="flex shrink-0 items-center rounded-full border text-foreground"
                    style={{
                      backgroundColor: active ? color : `color-mix(in srgb, ${color} 10%, var(--card))`,
                      borderColor: active ? color : `color-mix(in srgb, ${color} 54%, var(--card))`,
                      color: activeText,
                    }}>
                    <button type="button" aria-pressed={active} onClick={() => { setListId(""); setChip(key); setPageIndex(0); }}
                      className="flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2">
                      <ListColor color={activeText ?? color} />
                      {label}
                      {key === "reacted" && <span className="tabular-nums">{reactedCount}</span>}
                    </button>
                    {editable && (
                      <button type="button" aria-label={t(`Modifier la couleur de « ${label} »`, `تعديل لون «${label}»`)} aria-haspopup="dialog"
                        title={t(`Modifier la couleur de « ${label} »`, `تعديل لون «${label}»`)}
                        onClick={() => setListEditor({ type: "chip", chip: key, color })}
                        className="grid min-h-9 w-8 shrink-0 place-items-center rounded-full -outline-offset-4 hover:outline hover:outline-1 focus-visible:outline-2">
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
              {customLists.map((list) => {
                const active = listId === list.id;
                return (
                  <div key={list.id} className={`flex shrink-0 items-center rounded-full border ${chipColors(active)}`}>
                    <button type="button" aria-pressed={active} onClick={() => { setChip("all"); setListId(list.id); setPageIndex(0); }}
                      title={list.name} className="flex min-h-9 max-w-40 items-center gap-1.5 rounded-full px-3 text-sm font-medium">
                      <ListColor color={list.color} />
                      <span dir="auto" className="truncate">{list.name}</span>
                      <span className="tabular-nums">{Math.max(0, (list.count ?? 0) + (pendingCounts.get(list.id) ?? 0))}</span>
                    </button>
                    {editable && (
                      <button type="button" title={t("Modifier la liste", "تعديل القائمة")} aria-label={t(`Modifier la liste ${list.name}`, `تعديل قائمة ${list.name}`)}
                        onClick={() => setListEditor({ type: "list", list })}
                        className="grid min-h-9 w-8 shrink-0 place-items-center rounded-full hover:bg-secondary">
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </FilterChipStrip>
            {editable && (
              <button type="button" disabled={!listsReady} title={t("Nouvelle liste", "قائمة جديدة")} aria-label={t("Nouvelle liste", "قائمة جديدة")} aria-haspopup="dialog"
                onClick={() => setListEditor({ type: "list", list: null })}
                className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-background hover:bg-secondary">
                <Plus size={18} aria-hidden="true" />
              </button>
            )}
          </div>
          <div id="whatsapp-filters" hidden={!filtersOpen}
            className="max-h-[60%] shrink-0 space-y-3 overflow-y-auto border-b border-border p-3">
            {WHATSAPP_CLASSIFICATION_FILTERS.map(({ field, label }) => {
              const options = field === "situation" ? WHATSAPP_SITUATIONS
                : field === "funnel_stage" ? WHATSAPP_FUNNEL_STAGES : personaTypes;
              const value = filters[field] ?? "";
              return (
                <label key={field} className="block text-xs font-medium text-muted-foreground">
                  {label}
                  <select value={value} onChange={(event) => {
                    const next = event.target.value;
                    setFilters((current) => ({ ...current, [field]: next }));
                    setPageIndex(0);
                  }}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground">
                    <option value="">Tout afficher</option>
                    {value && !options.some((option) => option === value) && <option value={value}>{value}</option>}
                    {options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
              );
            })}
            {activeFilters > 0 && (
              <button type="button" onClick={() => { setFilters({}); setPageIndex(0); }} className="text-xs font-medium text-foreground underline underline-offset-2">
                Réinitialiser les filtres
              </button>
            )}
          </div>
          {error && <p role="alert" className="p-3 text-sm text-rose-600">{error}</p>}
          {localLists && <p className="px-3 py-1 text-xs text-muted-foreground">
            {t("Les listes sont enregistrées dans ce navigateur.", "تُحفظ القوائم في هذا المتصفح.")}
          </p>}
          {assignmentError && assignmentError.id !== quickListTarget?.id && (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">{assignmentError.message}</p>
          )}
          {visibleThreads.length === 0 && !error && <p className="p-4 text-sm text-muted-foreground">
            {loading ? t("Chargement…", "جارٍ التحميل…") : t("Aucune conversation sur cette page.", "لا توجد محادثات في هذه الصفحة.")}
          </p>}
          <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
            {visibleThreads.map((thread) => {
              const assigned = assignedListIds(thread.id);
              return <ConversationRow key={thread.id} thread={thread} selected={selected} editable={editable}
                lists={customLists.filter((list) => assigned?.includes(list.id))} expanded={quickListTarget?.id === thread.id}
                onNavigate={() => { closeQuickLists(); if (!selected) listNavigation.current = true; }}
                onAssignment={(target, toggle) => setQuickListTarget((current) => toggle && current?.id === target.id ? null : target)} />;
            })}
          </div>
          {lastPage > 0 && (
            <nav aria-label={t("Pages des conversations", "صفحات المحادثات")} className="flex shrink-0 items-center justify-between gap-2 border-t border-border p-2 text-xs">
              <button type="button" disabled={pageIndex === 0} onClick={() => setPageIndex(pageIndex - 1)}
                className="rounded-md px-2 py-2 hover:bg-secondary disabled:opacity-50">{t("Précédente", "السابقة")}</button>
              <span dir="ltr" className="tabular-nums">{pageIndex + 1} / {lastPage + 1}</span>
              <button type="button" disabled={pageIndex >= lastPage} onClick={() => setPageIndex(pageIndex + 1)}
                className="rounded-md px-2 py-2 hover:bg-secondary disabled:opacity-50">{t("Suivante", "التالية")}</button>
            </nav>
          )}
        </aside>
        <section className={`min-h-0 min-w-0 flex-col lg:flex ${selected ? "flex" : "hidden"}`}>
          {selected && (
            <button type="button" onClick={returnToList}
              className="hidden min-h-11 shrink-0 items-center gap-1 border-b border-border px-3 text-sm text-muted-foreground md:flex lg:hidden">
              <ChevronLeft size={16} aria-hidden="true" /> Conversations
            </button>
          )}
          {selected ? <ConversationPanel key={selected} id={selected} refreshList={refreshList} onBack={returnToList} queue={queue}
            assignmentOpen={quickListTarget?.id === selected} onAssignment={(target, listIds) => {
              if (listIds && !localLists) setMemberships((current) => current[selected] ? current : { ...current, [selected]: listIds });
              setQuickListTarget((current) => current?.anchor === target.anchor ? null : target);
            }} /> : (
            <div className="m-auto flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <MessageCircle size={18} /> Sélectionnez une conversation.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function WhatsAppInboxPage() {
  return <Suspense fallback={<p role="status">Chargement des conversations…</p>}><Inbox /></Suspense>;
}
