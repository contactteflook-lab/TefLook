"use client";

import { type FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, MessageCircle, Send } from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { ADMIN_ORDERS_PATH, ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import type { WhatsAppConversation, WhatsAppMessage } from "@/lib/whatsapp-types";

const API = "/api/admin/whatsapp-inbox";
const timeLabel = (time: string) => new Date(time).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

type ThreadPage = { thread: WhatsAppConversation; messages: WhatsAppMessage[]; hasOlder: boolean };

async function request<T>(path = "", options?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, { cache: "no-store", ...options });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Le service WhatsApp est indisponible.");
  return data;
}

function mutate(body: object) {
  return request("", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function ConversationPanel({ id, refreshList }: { id: string; refreshList: () => void }) {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const editable = isSuperAdmin || permissions.whatsapp_support.edit;
  const [page, setPage] = useState<ThreadPage | null>(null);
  const [older, setOlder] = useState<WhatsAppMessage[]>([]);
  const [hasOlder, setHasOlder] = useState<boolean>();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const lastRead = useRef<number | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    const data = await request<ThreadPage>(`?id=${encodeURIComponent(id)}`, { signal });
    if (signal?.aborted) return;
    setPage(data);
    const revision = data.thread.inbound_revision;
    if (data.thread.unread_count > 0 && lastRead.current !== revision) {
      await mutate({ action: "read", id, revision });
      lastRead.current = revision;
      refreshList();
    }
  }, [id, refreshList]);

  useEffect(() => {
    const abort = new AbortController();
    const refresh = () => void load(abort.signal).catch((err) => {
      if (!abort.signal.aborted) setError(err.message);
    });
    refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 7000);
    return () => { abort.abort(); clearInterval(timer); };
  }, [load]);

  const lastMessageId = page?.messages.at(-1)?.id;
  useEffect(() => {
    const element = feed.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lastMessageId]);

  async function perform(action: object, isReply = false) {
    setBusy(true);
    setError("");
    try {
      await mutate({ ...action, id });
      if (isReply) setDraft("");
      await load();
      refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function loadOlder() {
    const before = older[0]?.created_at || page?.messages[0]?.created_at;
    if (!before) return;
    setBusy(true);
    try {
      const result = await request<ThreadPage>(`?id=${encodeURIComponent(id)}&before=${encodeURIComponent(before)}`);
      setOlder((previous) => [...result.messages, ...previous]);
      setHasOlder(result.hasOlder);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Historique indisponible.");
    } finally {
      setBusy(false);
    }
  }

  if (!page) return <p className="p-6 text-sm text-muted-foreground" role="status">{error || "Chargement de la conversation…"}</p>;
  const { thread, messages } = page;
  const linkedOrder = thread.pending_order_id || thread.order_id;
  const canReply = thread.last_inbound_at && Date.now() - Date.parse(thread.last_inbound_at) < 24 * 60 * 60_000;
  const canViewOrder = isSuperAdmin || permissions.orders.view;
  const history = [...new Map([...older, ...messages].map((message) => [message.id, message])).values()];

  function send(event: FormEvent) {
    event.preventDefault();
    if (draft.trim() && !busy) void perform({ action: "reply", text: draft.trim() }, true);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <Link href={ADMIN_WHATSAPP_INBOX_PATH} className="mb-2 flex items-center gap-1 text-xs text-muted-foreground md:hidden">
            <ChevronLeft size={14} /> Conversations
          </Link>
          <h2 className="font-semibold">+{thread.phone}</h2>
          <p className="text-xs text-muted-foreground">
            {thread.mode === "human" ? "Conseiller" : "Bot"}
            {linkedOrder && canViewOrder && (
              <> · <Link className="underline" href={`${ADMIN_ORDERS_PATH}?orderId=${encodeURIComponent(linkedOrder)}`}>#{linkedOrder}</Link></>
            )}
          </p>
        </div>
        {editable && (
          <button type="button" disabled={busy}
            onClick={() => void perform({ action: "mode", mode: thread.mode === "bot" ? "human" : "bot" })}
            className="rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50">
            {thread.mode === "bot" ? "Prendre le relais" : "Réactiver le bot"}
          </button>
        )}
      </div>
      <div ref={feed} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-secondary/25 p-4" aria-label="Messages">
        {(hasOlder ?? page.hasOlder) && (
          <button type="button" disabled={busy} onClick={() => void loadOlder()} className="mx-auto block text-xs underline disabled:opacity-50">
            Charger les messages précédents
          </button>
        )}
        {history.length === 0 && <p className="text-sm text-muted-foreground">Aucun message.</p>}
        {history.map((message) => (
          <article key={message.id} className={`max-w-[85%] rounded-2xl border border-border px-3.5 py-2.5 text-sm ${message.direction === "inbound" ? "mr-auto bg-card" : "ml-auto bg-emerald-50 text-emerald-950"}`}>
            <div dir="auto" className="whitespace-pre-wrap break-words">{message.body}</div>
            <div className="mt-1 text-[11px] opacity-70">
              {{ customer: "Client", bot: "Bot", admin: "Conseiller", template: "Modèle" }[message.sender_type]}
              {" · "}{timeLabel(message.created_at)}
              {message.delivery_state === "failed" && " · Échec"}
            </div>
          </article>
        ))}
      </div>
      {error && <p className="px-4 pt-2 text-sm text-rose-600" role="alert">{error}</p>}
      {editable && (
        <form onSubmit={send} className="border-t border-border p-4">
          <div className="flex items-end gap-2">
            <textarea aria-label="Votre réponse" placeholder="Écrire une réponse…" rows={2} maxLength={4096}
              value={draft} onChange={(event) => setDraft(event.target.value)} disabled={!canReply || thread.mode !== "human"}
              className="min-w-0 flex-1 resize-y rounded-lg border border-border bg-background p-2.5 text-sm disabled:opacity-55" />
            <button type="submit" disabled={!draft.trim() || busy || !canReply || thread.mode !== "human"}
              className="flex items-center gap-2 rounded-lg bg-[#2A7B7B] px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <Send size={15} /> Envoyer
            </button>
          </div>
          {(!canReply || thread.mode !== "human") && (
            <p className="mt-2 text-xs text-muted-foreground">
              {canReply ? "Prenez le relais pour répondre au client." : "La fenêtre de réponse WhatsApp de 24 h est fermée."}
            </p>
          )}
        </form>
      )}
    </>
  );
}

function Inbox() {
  const router = useRouter();
  const selected = useSearchParams().get("conversation") ?? "";
  const [threads, setThreads] = useState<WhatsAppConversation[]>([]);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const refreshList = useCallback(() => {
    void request<{ threads: WhatsAppConversation[] }>(`?phone=${encodeURIComponent(phone)}`)
      .then((data) => { setThreads(data.threads); setError(""); })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [phone]);

  useEffect(() => {
    const first = setTimeout(refreshList, 200);
    const timer = setInterval(() => { if (document.visibilityState === "visible") refreshList(); }, 7000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [refreshList]);

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-bold">WhatsApp Inbox</h1>
      <div className="grid min-h-[34rem] overflow-hidden rounded-2xl border border-border bg-card md:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className={`border-border md:block md:border-r ${selected ? "hidden" : ""}`}>
          <div className="border-b border-border p-3">
            <input type="tel" aria-label="Rechercher un numéro" placeholder="Rechercher un numéro"
              value={phone} onChange={(event) => setPhone(event.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          </div>
          {error && <p role="alert" className="p-3 text-sm text-rose-600">{error}</p>}
          {threads.length === 0 && !error && <p className="p-4 text-sm text-muted-foreground">{loading ? "Chargement…" : "Aucune conversation."}</p>}
          <div className="max-h-[65vh] divide-y divide-border overflow-y-auto">
            {threads.map((thread) => (
              <button key={thread.id} type="button" aria-current={selected === thread.id ? "true" : undefined}
                onClick={() => router.replace(`${ADMIN_WHATSAPP_INBOX_PATH}?conversation=${thread.id}`)}
                className={`flex w-full items-center justify-between gap-2 p-3 text-left hover:bg-secondary ${selected === thread.id ? "bg-secondary" : ""}`}>
                <span>
                  <span className="block text-sm font-semibold">+{thread.phone}</span>
                  <span className="block text-xs text-muted-foreground">{thread.mode === "bot" ? "Bot" : "Conseiller"} · {timeLabel(thread.last_message_at)}</span>
                </span>
                {thread.unread_count > 0 && <span className="rounded-full bg-[#2A7B7B] px-2 py-0.5 text-xs font-semibold text-white">{thread.unread_count}</span>}
              </button>
            ))}
          </div>
        </aside>
        <section className={`min-w-0 flex-col md:flex ${selected ? "flex h-[72vh]" : "hidden"}`}>
          {selected ? <ConversationPanel key={selected} id={selected} refreshList={refreshList} /> : (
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
  return <Suspense fallback={<p role="status">Chargement de WhatsApp Inbox…</p>}><Inbox /></Suspense>;
}
