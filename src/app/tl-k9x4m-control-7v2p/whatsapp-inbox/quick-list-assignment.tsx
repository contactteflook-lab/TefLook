"use client";

import { ChevronDown, Mic, Pencil, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import { useTefLookLanguage } from "@/lib/teflook-language";
import type { WhatsAppConversation, WhatsAppCustomList } from "@/lib/whatsapp-types";

export type ThreadSummary = WhatsAppConversation & { preview: string | null; previewIsAudio?: boolean };
export type QuickListTarget = {
  id: string;
  name: string;
  anchor: HTMLElement;
  presentation: "sheet" | "popover";
};

function listTimeLabel(time: string) {
  const date = new Date(time);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString("fr-FR", today ? { timeStyle: "short" } : { day: "numeric", month: "short" });
}

export function ListColor({ color }: { color: string }) {
  return <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full border border-foreground/20" style={{ backgroundColor: color }} />;
}

export function ConversationRow({ thread, selected, lists, editable, expanded, onNavigate, onAssignment }: {
  thread: ThreadSummary;
  selected: string;
  lists: WhatsAppCustomList[];
  editable: boolean;
  expanded: boolean;
  onNavigate: () => void;
  onAssignment: (target: QuickListTarget, toggle?: boolean) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const press = useRef<{ id: number; x: number; y: number; timer: number; events: AbortController } | null>(null);
  const suppressClick = useRef(false);
  const lastPointerType = useRef("");
  const name = thread.manual_contact_name ?? thread.ai_contact_name;
  const { locale } = useTefLookLanguage();
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const label = name || `+${thread.phone}`;
  const unread = thread.unread_count > 0;
  const extraLists = lists.length - 3;

  const cancelPress = useCallback(() => {
    const gesture = press.current;
    if (!gesture) return;
    window.clearTimeout(gesture.timer);
    gesture.events.abort();
    press.current = null;
  }, []);

  useEffect(() => cancelPress, [cancelPress]);

  return (
    <div className="group/row relative" onContextMenu={editable ? (event) => {
      event.preventDefault();
      const pointerType = (event.nativeEvent as PointerEvent).pointerType || lastPointerType.current;
      if (pointerType === "touch") return;
      const anchor = trigger.current?.offsetWidth ? trigger.current : event.currentTarget;
      onAssignment({ id: thread.id, name: label, anchor, presentation: "popover" });
    } : undefined}>
      <Link href={`${ADMIN_WHATSAPP_INBOX_PATH}?conversation=${encodeURIComponent(thread.id)}`}
        scroll={false} replace={Boolean(selected)} prefetch={false} onNavigate={onNavigate}
        aria-current={selected === thread.id ? "true" : undefined} draggable={false}
        onPointerDown={editable ? (event) => {
          cancelPress();
          lastPointerType.current = event.pointerType;
          if (!event.isPrimary) return;
          suppressClick.current = false;
          if (event.pointerType !== "touch") return;

          const { clientX: x, clientY: y, pointerId: id, currentTarget: anchor } = event;
          const events = new AbortController();
          const timer = window.setTimeout(() => {
            cancelPress();
            suppressClick.current = true;
            onAssignment({ id: thread.id, name: label, anchor, presentation: "sheet" });
            navigator.vibrate?.(15);
          }, 450);
          press.current = { id, x, y, timer, events };
          window.addEventListener("scroll", cancelPress, { capture: true, signal: events.signal });
          window.addEventListener("pointerdown", cancelPress, { capture: true, signal: events.signal });
        } : undefined}
        onPointerMove={(event) => {
          const gesture = press.current;
          if (gesture?.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) cancelPress();
        }}
        onPointerUp={cancelPress} onPointerCancel={cancelPress} onLostPointerCapture={cancelPress}
        onClick={(event) => {
          if (!suppressClick.current || event.detail === 0) return;
          event.preventDefault();
          suppressClick.current = false;
        }}
        className={`block select-none px-3 py-3 hover:bg-secondary focus-visible:bg-secondary [-webkit-touch-callout:none] max-md:min-h-11 md:py-2.5 ${selected === thread.id || expanded ? "bg-secondary" : ""}`}>
        <span className="flex items-baseline justify-between gap-2">
          <span dir="auto" className="min-w-0 break-words text-sm font-semibold">{label}</span>
          <time dateTime={thread.last_message_at}
            title={new Date(thread.last_message_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
            className={`shrink-0 text-xs tabular-nums text-muted-foreground ${editable ? "md:group-hover/row:invisible md:group-focus-within/row:invisible" : ""} ${expanded ? "md:invisible" : ""}`}>
            {listTimeLabel(thread.last_message_at)}
          </time>
        </span>
        {name && <span className="block text-xs tabular-nums text-muted-foreground"><bdi dir="ltr">+{thread.phone}</bdi></span>}
        <span className="mt-1 flex items-center justify-between gap-2">
          <span dir="auto" className={`line-clamp-2 min-w-0 text-xs ${unread ? "font-semibold" : "text-muted-foreground"}`}>
            {thread.previewIsAudio && <Mic size={12} aria-hidden="true" className="me-1 inline-block align-text-bottom text-muted-foreground" />}
            {thread.preview?.replace(/^A réagi(?= |$)/, t("A réagi", "تفاعل")) || t("Aucun message", "لا توجد رسائل")}
          </span>
          {(lists.length > 0 || unread || thread.last_reaction_at) && (
            <span className="flex shrink-0 items-center gap-2">
              {thread.last_reaction_at && (
                <span className="rounded-full border border-[#E7B84B] bg-[#E7B84B]/15 px-1.5 py-0.5 text-[10px] font-medium">
                  {t("A réagi", "تفاعل")}
                </span>
              )}
              {lists.length > 0 && (
                <span className="flex items-center gap-1" title={lists.map((list) => list.name).join(", ")}>
                  <span className="sr-only">Listes {lists.map((list) => list.name).join(", ")}</span>
                  {lists.slice(0, 3).map((list) => (
                    <span key={list.id} title={list.name} aria-hidden="true" className="size-2 rounded-full border border-foreground/20" style={{ backgroundColor: list.color }} />
                  ))}
                  {extraLists > 0 && <span aria-hidden="true" className="text-[10px] tabular-nums text-muted-foreground">+{extraLists}</span>}
                </span>
              )}
              {unread && <span className="size-2 shrink-0 rounded-full bg-primary"><span className="sr-only">{thread.unread_count} non lu(s)</span></span>}
            </span>
          )}
        </span>
      </Link>
      {editable && (
        <button ref={trigger} type="button" aria-label={t(`Assigner ${label} à une liste`, `إسناد ${label} إلى قائمة`)} aria-haspopup="dialog" aria-expanded={expanded}
          onClick={(event) => onAssignment({ id: thread.id, name: label, anchor: event.currentTarget, presentation: "popover" }, true)}
          className={`absolute end-2 top-1 hidden size-8 place-items-center rounded-md bg-secondary text-muted-foreground hover:text-foreground md:grid ${expanded ? "" : "pointer-events-none opacity-0 group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100"}`}>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function QuickListAssignment({ target, lists, listsReady, listError, assignedIds, pending, loadError, error, onToggle, onRetry, onEdit, onClose }: {
  target: QuickListTarget;
  lists: WhatsAppCustomList[];
  listsReady: boolean;
  listError: string;
  assignedIds: string[] | undefined;
  pending: (id: string) => boolean;
  loadError: string;
  error: string;
  onToggle: (id: string, assigned: boolean) => void;
  onRetry: () => void;
  onEdit: (list: WhatsAppCustomList | null) => void;
  onClose: () => void;
}) {
  const { locale, direction } = useTefLookLanguage();
  const t = (fr: string, ar: string) => locale === "ar" ? ar : fr;
  const assign = t("Assigner à une liste", "الإسناد إلى قائمة");
  const manage = t("Gérer les listes", "إدارة القوائم");
  const sheet = target.presentation === "sheet";
  const dialog = useRef<HTMLDialogElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const backdropPressed = useRef(false);
  const [managing, setManaging] = useState(false);

  const dismiss = useCallback(() => {
    target.anchor.focus({ preventScroll: true });
    onClose();
  }, [onClose, target.anchor]);

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (modal) {
      modal.showModal();
      return () => modal.close();
    }

    const panel = popover.current;
    if (!panel) return;
    panel.showPopover();
    const position = () => {
      const anchor = target.anchor.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      const gap = 8;
      const top = anchor.bottom + 4 + panel.offsetHeight <= clientHeight - gap ? anchor.bottom + 4 : anchor.top - panel.offsetHeight - 4;
      const left = direction === "rtl" ? anchor.left : anchor.right - panel.offsetWidth;
      panel.style.left = `${Math.max(gap, Math.min(left, clientWidth - panel.offsetWidth - gap))}px`;
      panel.style.top = `${Math.max(gap, Math.min(top, clientHeight - panel.offsetHeight - gap))}px`;
    };
    position();
    const size = new ResizeObserver(position);
    size.observe(panel);
    panel.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !target.anchor.contains(event.target)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismiss();
    };
    const scroll = (event: Event) => {
      if (event.target instanceof Node && !panel.contains(event.target)) onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      size.disconnect();
      panel.hidePopover();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [direction, dismiss, onClose, target.anchor]);

  const content = (
    <>
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-3">
        <div className="min-w-0">
          <h2 id="whatsapp-quick-list-title" dir="auto" className="break-words text-sm font-semibold">
            {sheet ? target.name : assign}
          </h2>
          {sheet && <p className="text-xs text-muted-foreground">{managing ? manage : assign}</p>}
        </div>
        <button type="button" aria-label={t("Fermer", "إغلاق")} className="grid size-9 shrink-0 place-items-center rounded-md hover:bg-secondary" onClick={sheet ? onClose : dismiss}>
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
        {lists.length === 0 && (
          <div className="px-2 py-3 text-sm text-muted-foreground" role="status">
            {listError ? t("Impossible de charger les listes.", "تعذر تحميل القوائم.")
              : listsReady ? t("Aucune liste personnalisée.", "لا توجد قوائم مخصصة.") : t("Chargement des listes…", "جارٍ تحميل القوائم…")}
            {listError && <button type="button" onClick={onRetry} className="ms-2 font-medium underline">{t("Réessayer", "إعادة المحاولة")}</button>}
            {listsReady && !listError && !managing && <button type="button" onClick={() => onEdit(null)} className="ms-2 font-medium underline">
              {t("Nouvelle liste", "قائمة جديدة")}
            </button>}
          </div>
        )}
        {!managing && !assignedIds && lists.length > 0 && (
          <div className="px-2 py-2 text-xs text-muted-foreground" role="status">
            {loadError ? t(loadError, "تعذر تحميل الإسنادات.") : t("Chargement des assignations…", "جارٍ تحميل الإسنادات…")}
            {loadError && <button type="button" onClick={onRetry} className="ms-2 font-medium underline">{t("Réessayer", "إعادة المحاولة")}</button>}
          </div>
        )}
        {lists.map((list) => managing ? (
          <button key={list.id} type="button" onClick={() => onEdit(list)} aria-label={t(`Modifier la liste ${list.name}`, `تعديل قائمة ${list.name}`)}
            className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-start text-sm hover:bg-secondary">
            <ListColor color={list.color} />
            <span dir="auto" className="min-w-0 flex-1 break-words">{list.name}</span>
            <Pencil size={15} aria-hidden="true" />
          </button>
        ) : (
          <label key={list.id} className={`flex items-center gap-2 rounded-md px-2 py-1 text-sm has-[:enabled]:cursor-pointer has-[:enabled]:hover:bg-secondary ${sheet ? "min-h-11" : "min-h-8"}`}>
            <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={assignedIds?.includes(list.id) ?? false}
              disabled={!assignedIds || pending(list.id)} onChange={(event) => onToggle(list.id, event.target.checked)} />
            <ListColor color={list.color} />
            <span dir="auto" className="min-w-0 break-words">{list.name}</span>
          </label>
        ))}
      </div>
      {error && <p role="alert" className="shrink-0 border-t border-border px-3 py-2 text-xs text-destructive">{error}</p>}
      {sheet && (
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button type="button" className="min-h-11 rounded-md px-2 text-sm font-medium hover:bg-secondary" onClick={() => setManaging(!managing)}>
            {managing ? t("Retour aux assignations", "العودة إلى الإسنادات") : manage}
          </button>
          {managing && (
            <button type="button" onClick={() => onEdit(null)} className="flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium hover:bg-secondary">
              <Plus size={16} aria-hidden="true" /> {t("Nouvelle liste", "قائمة جديدة")}
            </button>
          )}
        </footer>
      )}
    </>
  );

  if (sheet) {
    return (
      <dialog ref={dialog} aria-labelledby="whatsapp-quick-list-title"
        onCancel={(event) => { event.preventDefault(); onClose(); }}
        onPointerDown={(event) => { backdropPressed.current = event.target === event.currentTarget; }}
        onClick={(event) => { if (backdropPressed.current && event.target === event.currentTarget) onClose(); }}
        className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/55">
        <div className="flex max-h-[85dvh] flex-col">{content}</div>
      </dialog>
    );
  }

  return (
    <div ref={popover} role="dialog" popover="manual" tabIndex={-1} aria-labelledby="whatsapp-quick-list-title"
      className="fixed inset-auto m-0 w-64 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-border bg-card p-0 text-foreground shadow-xl focus:outline-none">
      <div className="flex max-h-[min(24rem,calc(100dvh-1rem))] flex-col">{content}</div>
    </div>
  );
}
