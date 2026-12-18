"use client";

import { ADMIN_CONNECTION_REQUIRED, adminFetch, requireAdminConnection } from "@/lib/admin-offline";
import { type FormEvent, type ReactNode, Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, FileText, MessageCircle, MoreVertical, Pencil, Plus, Reply, Search, Send, SlidersHorizontal, Tag, Trash2, X } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { ADMIN_ORDERS_PATH, ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import {
  ORDER_TEMPLATES, WHATSAPP_CLASSIFICATION_FILTERS, WHATSAPP_FUNNEL_STAGES, WHATSAPP_SITUATIONS,
  isLegacyWhatsAppReaction, whatsAppReactionPreview, whatsAppReplyPreview,
  type OrderTemplate, type WhatsAppConversation, type WhatsAppCustomList, type WhatsAppInboxOrder, type WhatsAppLocale,
  type WhatsAppMessage, type WhatsAppMessageReaction,
} from "@/lib/whatsapp-types";
import { contrastText, inboxChipKeys, inboxChips, type InboxChip, type InboxChipColors } from "./filter-chips";
import { AUDIO_PREVIEW, isWhatsAppAudioMessage, type WhatsAppAudioFields } from "./audio-message";
import { VoiceNotePlayer } from "./voice-note-player";
import { ConversationRow, ListColor, QuickListAssignment, type QuickListTarget, type ThreadSummary } from "./quick-list-assignment";
import { readListMemberships } from "./list-memberships";

const API = "/api/admin/whatsapp-inbox";
const timeLabel = (time: string) => new Date(time).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const shortTime = new Intl.DateTimeFormat("fr-FR", { timeStyle: "short" });
const messageDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const senderLabels = { customer: "Client", bot: "Bot", admin: "Conseiller", template: "Modèle" };
const templateLabels: Record<OrderTemplate, string> = { confirmation: "Confirmation", reminder: "Rappel", shipped: "Expédition" };
const quoteStyle = "min-w-0 rounded-md border-s-4 border-emerald-600 bg-emerald-500/10 px-2.5 py-1.5";
const templateSelectStyle = "mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm";
const listColors = [
  "#2A7B7B", "#2563EB", "#7C3AED", "#DB2777", "#DC2626", "#B45309", "#15803D", "#475569",
  ...inboxChipKeys.map((key) => inboxChips[key].color),
];
const chipColors = (active: boolean) => active
  ? "border-primary bg-primary/10 text-foreground"
  : "border-border bg-background text-muted-foreground hover:bg-secondary";

type InboxMessage = WhatsAppMessage & WhatsAppAudioFields;
type ThreadPage = { thread: WhatsAppConversation; messages: InboxMessage[]; hasOlder: boolean; orders: WhatsAppInboxOrder[] };
type ClassificationField = (typeof WHATSAPP_CLASSIFICATION_FILTERS)[number]["field"];
type MutationResult = { success: boolean; source?: "gemini" | "fallback"; list?: WhatsAppCustomList; color?: string };
type EditorTarget = { type: "list"; list: WhatsAppCustomList | null } | { type: "chip"; chip: InboxChip; color: string };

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
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: AbortController | undefined;
  let stopped = false;
  let initial = true;

  function schedule(delay: number) {
    clearTimeout(timer);
    if (stopped || pending || document.hidden || (!initial && !navigator.onLine)) return;
    timer = setTimeout(() => {
      const controller = new AbortController();
      pending = controller;
      void queue(async () => {
        if (controller.signal.aborted || document.hidden || (!initial && !navigator.onLine)) return;
        initial = false;
        await refresh(controller.signal);
      }).finally(() => {
        pending = undefined;
        schedule(controller.signal.aborted ? 0 : 7000);
      });
    }, delay);
  }

  function handleAvailability() {
    if (document.hidden || !navigator.onLine) pending?.abort();
    schedule(0);
  }

  document.addEventListener("visibilitychange", handleAvailability);
  window.addEventListener("online", handleAvailability);
  window.addEventListener("offline", handleAvailability);
  schedule(initialDelay);
  return () => {
    stopped = true;
    clearTimeout(timer);
    pending?.abort();
    document.removeEventListener("visibilitychange", handleAvailability);
    window.removeEventListener("online", handleAvailability);
    window.removeEventListener("offline", handleAvailability);
  };
}

function FilterChipStrip({ children }: { children: ReactNode }) {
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
      const left = scrollLeft > 1;
      const right = scrollWidth - clientWidth - scrollLeft > 1;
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
      viewport.scrollLeft += deltaY * unit;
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
  }, []);

  const arrowStyle = "absolute top-1/2 z-10 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-sm hover:bg-secondary hover:text-foreground md:flex";

  return (
    <div className="relative min-w-0 flex-1 max-md:contents">
      <div ref={strip} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        <div className="contents md:flex md:w-max md:shrink-0 md:items-center md:gap-1.5">
          {children}
        </div>
      </div>
      {edges.left && (
        <button type="button" aria-label="Faire défiler les filtres vers la gauche" className={`${arrowStyle} left-0`}
          onClick={() => strip.current?.scrollBy({ left: -160, behavior: "smooth" })}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      )}
      {edges.right && (
        <button type="button" aria-label="Faire défiler les filtres vers la droite" className={`${arrowStyle} right-0`}
          onClick={() => strip.current?.scrollBy({ left: 160, behavior: "smooth" })}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function ListEditor({ target, onClose, onSaved, onDeleted, onChipColorSaved }: {
  target: EditorTarget;
  onClose: () => void;
  onSaved: (list: WhatsAppCustomList) => void;
  onDeleted: (id: string) => void;
  onChipColorSaved: (chip: InboxChip, color: string) => void;
}) {
  const list = target.type === "list" ? target.list : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(list?.name ?? "");
  const [color, setColor] = useState(target.type === "chip" ? target.color : list?.color ?? listColors[0]);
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
    if (busy || !requireAdminConnection()) return;
    if (!confirmDelete && !validFields) return;
    setBusy(true);
    setError("");
    try {
      if (target.type === "chip") {
        const result = await mutate({ action: "update_chip_color", chip: target.chip, color: color.trim() });
        if (!result.color) throw new Error("La couleur enregistrée est indisponible.");
        onChipColorSaved(target.chip, result.color);
      } else if (confirmDelete && list) {
        await mutate({ action: "delete_list", listId: list.id });
        onDeleted(list.id);
      } else {
        const fields = { name: name.trim(), color: color.trim().toUpperCase() };
        const result = await mutate(list
          ? { action: "update_list", listId: list.id, ...fields }
          : { action: "create_list", ...fields });
        if (!result.list) throw new Error("La liste enregistrée est indisponible.");
        onSaved(result.list);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action impossible.");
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
            {target.type === "chip" ? `Modifier la couleur — ${inboxChips[target.chip].label}`
              : confirmDelete ? "Supprimer la liste" : list ? "Modifier la liste" : "Nouvelle liste"}
          </h2>
          <button type="button" aria-label="Fermer" disabled={busy} onClick={onClose} className="rounded-lg p-2 hover:bg-secondary disabled:opacity-50">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {confirmDelete ? (
          <p className="mt-3 text-sm text-muted-foreground">Supprimer « {list?.name} » et retirer ses assignations ?</p>
        ) : (
          <fieldset disabled={busy} className="mt-3 space-y-4">
            {target.type === "list" && (
              <label className="block text-sm font-medium">
                Nom
                <input autoFocus required value={name} maxLength={60} dir="auto"
                  onChange={(event) => setName(event.target.value)}
                  className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2" />
              </label>
            )}
            <fieldset>
              <legend className="text-sm font-medium">Couleur</legend>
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
                Code hexadécimal
                <input autoFocus={target.type === "chip"} value={color} onChange={(event) => setColor(event.target.value)} maxLength={7}
                  aria-invalid={!validColor}
                  className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground" />
              </label>
            </fieldset>
          </fieldset>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {list && !confirmDelete && (
            <button type="button" disabled={busy} onClick={() => { setError(""); setConfirmDelete(true); }}
              className="me-auto inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm text-destructive hover:bg-secondary disabled:opacity-50">
              <Trash2 size={15} aria-hidden="true" /> Supprimer
            </button>
          )}
          <button type="button" disabled={busy} onClick={confirmDelete ? () => { setError(""); setConfirmDelete(false); } : onClose}
            className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">Annuler</button>
          <button type="submit" disabled={busy || (!confirmDelete && !validFields)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${confirmDelete ? "bg-red-700 text-white" : "bg-primary text-primary-foreground"}`}>
            {confirmDelete ? "Supprimer" : "Enregistrer"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function ConversationPanel({ id, refreshList, customLists, onBack, queue }: {
  id: string; refreshList: () => void; customLists: WhatsAppCustomList[]; onBack: () => void; queue: QueueInboxRequest;
}) {
  const { isSuperAdmin, permissions } = useAdminPermissions();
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
  const [listsOpen, setListsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [templateDraft, setTemplateDraft] = useState<{ orderId: string; kind: OrderTemplate; locale: WhatsAppLocale } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const lastRead = useRef<number | null>(null);
  const lifetime = useRef<AbortController | null>(null);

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
    const stop = startInboxPolling(queue, (signal) => load(signal).catch((err) => {
      if (!signal.aborted) setError(err.message);
    }));
    return () => { controller.abort(); stop(); };
  }, [load, queue]);

  const reactionRevision = page?.thread.reaction_revision;
  useEffect(() => {
    const ids = olderIds.current;
    if (!reactionRevision || ids.length === 0) return;
    const controller = new AbortController();
    const requests = [];
    for (let offset = 0; offset < ids.length; offset += 50) {
      const params = new URLSearchParams({ id, reactionMessageIds: ids.slice(offset, offset + 50).join(",") });
      requests.push(request<{ reactions: { message_id: string; reactions: WhatsAppMessageReaction[] }[] }>(
        `?${params}`, { signal: controller.signal },
      ));
    }
    void Promise.all(requests).then((responses) => {
      if (controller.signal.aborted) return;
      const updated = new Map(responses.flatMap(({ reactions }) => reactions.map((row) => [row.message_id, row.reactions] as const)));
      setOlder((previous) => previous.map((message) => {
        const reactions = updated.get(message.id);
        return reactions ? { ...message, reactions } : message;
      }));
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [id, reactionRevision]);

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
      await queue(() => load(signal));
      refreshList();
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
  if (!page) return (
    <div className="flex items-center gap-1 p-2 md:p-6">
      {mobileBack}
      <p className="text-sm text-muted-foreground" role="status">{error || "Chargement de la conversation…"}</p>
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
        {editable && (
          <div className="contents md:flex md:flex-wrap md:gap-2">
            <div className="col-start-3 row-start-1 flex items-center gap-0.5 md:contents">
              <button type="button" aria-expanded={listsOpen} aria-controls={listsOpen ? "whatsapp-list-assignments" : undefined}
                aria-label="Assigner à une liste" title="Assigner à une liste"
                onClick={() => setListsOpen((open) => !open)}
                className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-secondary aria-expanded:bg-secondary md:inline-flex md:size-auto md:gap-1.5 md:rounded-lg md:border md:border-border md:px-3 md:py-2 md:text-sm md:font-semibold">
                <Tag size={16} aria-hidden="true" /> <span className="hidden md:inline">Assigner à une liste</span>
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
        {editable && listsOpen && (
          <fieldset id="whatsapp-list-assignments" disabled={busy} className="col-span-full flex w-full min-w-0 flex-wrap gap-2 px-1.5 pt-1.5 disabled:opacity-60 md:p-0">
            <legend className="sr-only">Listes de la conversation</legend>
            {customLists.length === 0 && <p className="text-xs text-muted-foreground">Aucune liste personnalisée.</p>}
            {customLists.map((list) => (
              <label key={list.id} className="flex min-h-9 max-w-full cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-3 text-sm">
                <input type="checkbox" checked={thread.list_ids?.includes(list.id) ?? false}
                  onChange={(event) => void perform({ action: "toggle_conversation_list", listId: list.id, assigned: event.target.checked })} />
                <ListColor color={list.color} />
                <span dir="auto" className="break-all">{list.name}</span>
              </label>
            ))}
          </fieldset>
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
          const reactions = message.reactions?.filter(({ emoji }) => emoji) ?? [];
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
                className={`relative max-w-[85%] shrink-0 rounded-2xl border border-border px-3 py-2 text-[13px] leading-snug focus:ring-2 focus:ring-emerald-600 md:px-3.5 md:py-2.5 md:text-sm ${reactions.length ? "mb-3" : ""} ${message.direction === "inbound" ? "mr-auto bg-card" : "ml-auto bg-(--admin-accent-soft) text-foreground"}`}>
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
                {reactions.length > 0 && (
                  <span className={`absolute -bottom-3 flex max-w-full items-center gap-0.5 rounded-full border border-border bg-card px-1.5 py-0.5 text-sm leading-none text-foreground shadow-sm ${message.direction === "inbound" ? "left-2" : "right-2"}`}>
                    <span className="sr-only">Réactions </span>
                    {reactions.map(({ emoji, reactor_phone }) => <span key={reactor_phone}>{emoji}</span>)}
                  </span>
                )}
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
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const editable = isSuperAdmin || permissions.whatsapp_support.edit;
  const selected = useSearchParams().get("conversation") ?? "";
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [personaTypes, setPersonaTypes] = useState<string[]>([]);
  const [customLists, setCustomLists] = useState<WhatsAppCustomList[]>([]);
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

  useEffect(() => {
    const params = new URLSearchParams({ phone, chip });
    if (listId) params.set("listId", listId);
    for (const { field } of WHATSAPP_CLASSIFICATION_FILTERS) {
      const value = filters[field];
      if (value) params.set(field, value);
    }
    function refresh(signal: AbortSignal) {
      return request<{
        threads: ThreadSummary[]; personaTypes: string[]; customLists: WhatsAppCustomList[]; chipColors: InboxChipColors;
      }>(`?${params}`, { signal })
        .then(async (data) => {
          if (signal.aborted) return;
          setThreads(data.threads);
          setQuickListTarget((current) => current?.presentation === "popover" && !data.threads.some(({ id }) => id === current.id) ? null : current);
          setPersonaTypes(data.personaTypes);
          setCustomLists(data.customLists);
          setChipColorOverrides(data.chipColors ?? {});
          if (listId && !data.customLists.some((list) => list.id === listId)) setListId("");
          setError("");
          if (!data.threads.length || !data.customLists.length) {
            setMemberships((current) => ({ ...current, ...Object.fromEntries(data.threads.map(({ id }) => [id, []])) }));
            setMembershipError("");
            return;
          }

          try {
            const result = await readListMemberships(data.threads.map(({ id }) => id));
            if (signal.aborted) return;
            if (!result.memberships) {
              setMembershipError(result.error);
              return;
            }
            const loadedMemberships = result.memberships;
            setMemberships((current) => ({ ...current, ...loadedMemberships }));
            setMembershipError("");
          } catch {
            if (!signal.aborted) setMembershipError(navigator.onLine ? "Impossible de charger les assignations aux listes." : ADMIN_CONNECTION_REQUIRED);
          }
        })
        .catch((err) => { if (!signal.aborted) setError(err.message); })
        .finally(() => { if (!signal.aborted) setLoading(false); });
    }
    const stop = startInboxPolling(queue, refresh, 200);
    stopListPolling.current = stop;
    return stop;
  }, [chip, filters, listId, phone, queue, refreshRevision]);

  function assignedListIds(id: string) {
    const saved = memberships[id];
    if (!saved) return undefined;
    return customLists.filter((list) => pendingAssignments[`${id}:${list.id}`] ?? saved.includes(list.id)).map((list) => list.id);
  }

  async function toggleAssignment(id: string, listId: string, assigned: boolean) {
    const key = `${id}:${listId}`;
    if (savingAssignments.current.has(key)) return;
    if (!requireAdminConnection()) {
      setAssignmentError({ id, message: ADMIN_CONNECTION_REQUIRED });
      return;
    }
    savingAssignments.current.add(key);
    setPendingAssignments((current) => ({ ...current, [key]: assigned }));
    setAssignmentError(null);
    try {
      await mutate({ action: "toggle_conversation_list", id, listId, assigned });
      // A poll started before this write completed may still contain the previous membership.
      stopListPolling.current?.();
      setMemberships((current) => {
        const ids = (current[id] ?? []).filter((existing) => existing !== listId);
        return { ...current, [id]: assigned ? [...ids, listId] : ids };
      });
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
    setCustomLists((current) => current.some(({ id }) => id === list.id)
      ? current.map((item) => item.id === list.id ? list : item)
      : [...current, list]);
    setChip("all");
    setListId(list.id);
    setListEditor(null);
    refreshList();
  }

  function deleteList(id: string) {
    setCustomLists((current) => current.filter((list) => list.id !== id));
    setListId((current) => current === id ? "" : current);
    setListEditor(null);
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

  return (
    <div className="admin-inbox-layout gap-4 md:gap-2 lg:gap-4">
      {editable && quickListTarget && (
        <QuickListAssignment key={`${quickListTarget.id}:${quickListTarget.presentation}`} target={quickListTarget}
          lists={customLists} assignedIds={assignedListIds(quickListTarget.id)} loadError={membershipError}
          pending={(id) => `${quickListTarget.id}:${id}` in pendingAssignments}
          error={assignmentError?.id === quickListTarget.id ? assignmentError.message : ""}
          onToggle={(id, assigned) => void toggleAssignment(quickListTarget.id, id, assigned)}
          onRetry={refreshList} onClose={closeQuickLists}
          onEdit={(list) => { closeQuickLists(); setListEditor({ type: "list", list }); }} />
      )}
      {editable && listEditor && (
        <ListEditor target={listEditor} onClose={() => setListEditor(null)}
          onSaved={saveList} onDeleted={deleteList} onChipColorSaved={saveChipColor} />
      )}
      <h1 className={selected ? "sr-only lg:not-sr-only" : "md:px-2 lg:px-0"}>WhatsApp Inbox</h1>
      <div className="admin-inbox-panes grid min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden rounded-xl border border-border bg-card max-md:rounded-2xl lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
        <aside aria-label="Conversations" className={`relative min-h-0 min-w-0 flex-col border-border lg:flex lg:border-r ${selected ? "hidden" : "flex"}`}>
          <div className="flex shrink-0 items-center gap-2.5 px-3 pb-2 pt-3 md:gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Rechercher un numéro</span>
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="search" inputMode="tel" placeholder="Numéro"
                value={phone} onChange={(event) => setPhone(event.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-background pe-2 ps-9 text-sm" />
            </label>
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
                const { label, color: defaultColor } = inboxChips[key];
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
                    <button type="button" aria-pressed={active} onClick={() => { setListId(""); setChip(key); }}
                      className="flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2">
                      <ListColor color={activeText ?? color} />
                      {label}
                    </button>
                    {editable && (
                      <button type="button" aria-label={`Modifier la couleur de « ${label} »`} aria-haspopup="dialog"
                        title={`Modifier la couleur de « ${label} »`}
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
                    <button type="button" aria-pressed={active} onClick={() => { setChip("all"); setListId(list.id); }}
                      title={list.name} className="flex min-h-9 max-w-40 items-center gap-1.5 rounded-full px-3 text-sm font-medium">
                      <ListColor color={list.color} />
                      <span dir="auto" className="truncate">{list.name}</span>
                    </button>
                    {editable && (
                      <button type="button" title="Modifier la liste" aria-label={`Modifier la liste ${list.name}`}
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
              <button type="button" title="Nouvelle liste" aria-label="Nouvelle liste" aria-haspopup="dialog"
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
              <button type="button" onClick={() => setFilters({})} className="text-xs font-medium text-foreground underline underline-offset-2">
                Réinitialiser les filtres
              </button>
            )}
          </div>
          {error && <p role="alert" className="p-3 text-sm text-rose-600">{error}</p>}
          {assignmentError && assignmentError.id !== quickListTarget?.id && (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">{assignmentError.message}</p>
          )}
          {threads.length === 0 && !error && <p className="p-4 text-sm text-muted-foreground">{loading ? "Chargement…" : "Aucune conversation."}</p>}
          <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
            {threads.map((thread) => {
              const assigned = assignedListIds(thread.id);
              return <ConversationRow key={thread.id} thread={thread} selected={selected} editable={editable}
                lists={customLists.filter((list) => assigned?.includes(list.id))} expanded={quickListTarget?.id === thread.id}
                onNavigate={() => { closeQuickLists(); if (!selected) listNavigation.current = true; }}
                onAssignment={(target, toggle) => setQuickListTarget((current) => toggle && current?.id === target.id ? null : target)} />;
            })}
          </div>
        </aside>
        <section className={`min-h-0 min-w-0 flex-col lg:flex ${selected ? "flex" : "hidden"}`}>
          {selected && (
            <button type="button" onClick={returnToList}
              className="hidden min-h-11 shrink-0 items-center gap-1 border-b border-border px-3 text-sm text-muted-foreground md:flex lg:hidden">
              <ChevronLeft size={16} aria-hidden="true" /> Conversations
            </button>
          )}
          {selected ? <ConversationPanel key={selected} id={selected} refreshList={refreshList} customLists={customLists} onBack={returnToList} queue={queue} /> : (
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
