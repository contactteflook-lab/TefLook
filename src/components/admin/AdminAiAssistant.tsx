"use client";

import { adminFetch, requireAdminConnection } from "@/lib/admin-offline";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bot,
  History,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { ChatSession, SavedChatMessage } from "@/app/api/admin/ai-assistant/history";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { cn } from "@/lib/utils";

interface ChatMessage {
  id: string | number;
  role: "user" | "assistant";
  content: string;
}

const CHAT_URL = "/api/admin/ai-assistant";
const CONVERSATIONS_URL = `${CHAT_URL}/conversations`;
const WELCOME_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  content:
    "Bonjour ! Je suis l'assistant IA TefLook. Posez-moi une question sur vos modules autorisés (commandes, stock, avis ou messages).",
};
const historyDate = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
});

async function chatRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await adminFetch(url, { credentials: "same-origin", cache: "no-store", ...options });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    throw new Error(
      typeof body?.error === "string" ? body.error : "Impossible de contacter l'assistant IA."
    );
  }
  return body;
}

export function AdminAiAssistant({ launcherContainer }: { launcherContainer: HTMLElement | null }) {
  const { isSuperAdmin, role, permissions } = useAdminPermissions();
  const [open, setOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [input, setInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SavedChatMessage[]>([]);
  const [sending, setSending] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [conversations, setConversations] = useState<ChatSession[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyAction, setHistoryAction] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ChatSession | null>(null);
  const [chatError, setChatError] = useState("");
  const [historyError, setHistoryError] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const retryTurn = useRef<{ conversationId: string | null; question: string; id: string } | null>(null);
  const busy = sending !== null || historyAction !== null;

  useEffect(() => {
    if (open && !historyOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, historyOpen, messages, sending]);

  const quickPrompts: string[] = [];
  if (isSuperAdmin || permissions.orders.view) {
    quickPrompts.push("Commandes COD aujourd'hui ?");
  }
  if (isSuperAdmin || permissions.products.view) {
    quickPrompts.push("Chhal mn produit f stock ?");
  }
  if (isSuperAdmin || permissions.contact_messages.view) {
    quickPrompts.push("Messages non lus ?");
  }
  if (isSuperAdmin || permissions.reviews.view) {
    quickPrompts.push("Note moyenne des avis ?");
  }
  if (
    isSuperAdmin ||
    permissions.products.view ||
    permissions.categories.view ||
    permissions.overview.view
  ) {
    quickPrompts.push("Top produits Hunter & Research ?");
  }

  function selectChat(id: string | null, savedMessages: SavedChatMessage[] = []) {
    setConversationId(id);
    setMessages(savedMessages);
    setInput("");
    setChatError("");
    retryTurn.current = null;
  }

  async function loadHistory(offset = 0) {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await chatRequest<{ conversations: ChatSession[]; nextOffset: number | null }>(
        `${CONVERSATIONS_URL}?offset=${offset}`
      );
      setConversations((previous) => offset ? [
        ...previous,
        ...result.conversations.filter((entry) => !previous.some((row) => row.id === entry.id)),
      ] : result.conversations);
      setNextOffset(result.nextOffset);
    } catch (error) {
      setHistoryError((error as Error).message);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function openConversation(id: string) {
    setHistoryAction(id);
    setHistoryError("");
    try {
      const result = await chatRequest<{ conversation: ChatSession; messages: SavedChatMessage[] }>(
        `${CONVERSATIONS_URL}/${id}`
      );
      selectChat(result.conversation.id, result.messages);
      setHistoryOpen(false);
    } catch (error) {
      setHistoryError((error as Error).message);
    } finally {
      setHistoryAction(null);
    }
  }

  async function deleteConversation(id: string) {
    if (!requireAdminConnection()) return;
    setHistoryAction(id);
    setHistoryError("");
    try {
      const res = await adminFetch(`${CONVERSATIONS_URL}/${id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      // A conversation deleted in another tab can also be removed from this list.
      if (!res.ok && res.status !== 404) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || "Impossible de supprimer la conversation.");
      }
      setConfirmDelete(null);
      setConversations((previous) => previous.filter((entry) => entry.id !== id));
      if (id === conversationId) selectChat(null);
      await loadHistory();
    } catch (error) {
      setHistoryError((error as Error).message);
    } finally {
      setHistoryAction(null);
    }
  }

  async function sendMessage(text: string) {
    if (!requireAdminConnection()) return;
    const question = text.trim();
    if (!question || busy) return;

    const previous = retryTurn.current;
    const requestId = previous?.conversationId === conversationId && previous.question === question
      ? previous.id
      : crypto.randomUUID();
    retryTurn.current = { conversationId, question, id: requestId };
    setInput("");
    setSending(question);
    setChatError("");

    try {
      const result = await chatRequest<{ conversationId: string; messages: SavedChatMessage[] }>(CHAT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, conversationId, requestId }),
      });
      setConversationId(result.conversationId);
      setMessages((previousMessages) => [
        ...previousMessages,
        ...result.messages.filter((message) => !previousMessages.some((row) => row.id === message.id)),
      ]);
      retryTurn.current = null;
    } catch (error) {
      setChatError((error as Error).message);
      setInput((value) => value || question);
    } finally {
      setSending(null);
    }
  }

  const displayMessages: ChatMessage[] = [
    ...(messages.length ? messages : [WELCOME_MESSAGE]),
    ...(sending ? [{ id: "pending", role: "user" as const, content: sending }] : []),
  ];

  const roleLabel = isSuperAdmin
    ? "Super Admin"
    : role === "manager"
      ? "Manager"
      : "Viewer";

  const launcher = (
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      aria-label={open ? "Fermer l’assistant IA" : "Ouvrir l’assistant IA"}
      aria-expanded={open}
      className={cn(
        "grid size-11 place-items-center rounded-xl border border-border bg-card text-[var(--admin-accent)] hover:bg-[var(--admin-accent-soft)] transition-colors cursor-pointer",
        !launcherContainer && "fixed bottom-[calc(16px+env(safe-area-inset-bottom))] right-[calc(16px+env(safe-area-inset-right))] z-30"
      )}
    >
      {open ? <X size={20} /> : <Sparkles size={20} />}
    </button>
  );

  return (
    <>
      {launcherContainer ? createPortal(launcher, launcherContainer) : launcher}

      {/* Backdrop overlay in full-screen mode */}
      {open && isFullScreen && (
        <div
          onClick={() => setIsFullScreen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/35 backdrop-blur-xs transition-opacity"
        />
      )}

      {/* Interactive Chat Drawer / Modal */}
      {open && (
        <div
          role="dialog"
          aria-label="Assistant IA TefLook"
          className={cn(
            "fixed z-50 rounded-xl border border-border bg-card shadow-sm flex flex-col overflow-hidden transition-all duration-200",
            isFullScreen
              ? "inset-4 md:inset-8 w-auto h-auto max-w-none"
              : "bottom-[calc(68px+env(safe-area-inset-bottom))] right-4 sm:right-6 w-[calc(100vw-2rem)] sm:w-96 max-h-[72dvh]"
          )}
        >
          {/* Header */}
          <div className="border-b border-border bg-muted text-foreground px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="size-8 rounded-lg bg-[var(--admin-accent-soft)] text-[var(--admin-accent)] grid place-items-center shrink-0">
                <Bot size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold truncate">
                  Assistant IA
                </p>
                <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <ShieldCheck size={10} />
                  <span>Contexte RBAC : {roleLabel}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">

              <button
                type="button"
                onClick={() => setIsFullScreen((v) => !v)}
                className="size-7 rounded-lg bg-white/15 hover:bg-white/25 grid place-items-center cursor-pointer"
                title={isFullScreen ? "Réduire" : "Agrandir"}
                aria-label={isFullScreen ? "Réduire" : "Agrandir"}
              >
                {isFullScreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="size-7 rounded-lg bg-white/15 hover:bg-white/25 grid place-items-center cursor-pointer"
                aria-label="Fermer"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#3D998A]/15 px-3 py-2">
            <button
              type="button"
              aria-expanded={historyOpen}
              disabled={busy || historyLoading}
              onClick={() => {
                setHistoryOpen(!historyOpen);
                setConfirmDelete(null);
                if (!historyOpen) void loadHistory();
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1A3C34] hover:bg-[#F3EFE6] disabled:opacity-50",
                historyOpen && "bg-[#F3EFE6]"
              )}
            >
              <History size={15} />
              Historique
            </button>
            <button
              type="button"
              disabled={busy || historyLoading}
              onClick={() => {
                selectChat(null);
                setConfirmDelete(null);
                setHistoryOpen(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2B7A6E] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#23655B] disabled:opacity-50"
            >
              <Plus size={15} />
              Nouvelle conversation
            </button>
          </div>

          {historyOpen ? (
            <section aria-label="Historique des conversations" className="min-h-0 flex-1 overflow-y-auto bg-[#F3EFE6]/45 p-3">
              {historyError && (
                <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {historyError}
                  {!confirmDelete && (
                    <button
                      type="button"
                      disabled={busy || historyLoading}
                      onClick={() => void loadHistory()}
                      className="ml-2 font-semibold underline"
                    >
                      Actualiser
                    </button>
                  )}
                </div>
              )}
              {!historyLoading && !historyError && conversations.length === 0 && (
                <p className="p-3 text-sm text-[#1A3C34]/75">Aucune conversation enregistrée.</p>
              )}
              <ul className="space-y-2">
                {conversations.map((entry) => (
                  <li
                    key={entry.id}
                    className={cn(
                      "rounded-xl border bg-white",
                      conversationId === entry.id ? "border-[#3D998A]" : "border-[#3D998A]/20"
                    )}
                  >
                    <div className="flex items-center gap-1 p-1.5">
                      <button
                        type="button"
                        disabled={busy || historyLoading || confirmDelete !== null}
                        aria-current={conversationId === entry.id ? "true" : undefined}
                        onClick={() => void openConversation(entry.id)}
                        className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-[#1A3C34] hover:bg-[#F3EFE6]/60 disabled:cursor-default"
                      >
                        <span dir="auto" className="block truncate text-xs font-bold">{entry.title}</span>
                        <span dir="auto" className="mt-0.5 block truncate text-xs text-[#1A3C34]/75">{entry.preview}</span>
                        <time dateTime={entry.updated_at} className="mt-1 block text-[11px] text-[#1A3C34]/70">
                          {historyDate.format(new Date(entry.updated_at))}
                        </time>
                      </button>
                      <button
                        type="button"
                        disabled={busy || historyLoading || confirmDelete !== null}
                        aria-label={`Supprimer la conversation ${entry.title}`}
                        title="Supprimer la conversation"
                        onClick={() => {
                          setHistoryError("");
                          setConfirmDelete(entry);
                        }}
                        className="grid size-9 shrink-0 place-items-center rounded-lg text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        {historyAction === entry.id ? <LoaderCircle size={15} className="animate-spin" /> : <Trash2 size={15} />}
                      </button>
                    </div>
                    {confirmDelete?.id === entry.id && (
                      <div role="group" aria-label="Confirmer la suppression" className="border-t border-red-100 px-3 py-2.5">
                        <p className="text-xs text-red-900">Supprimer définitivement cette conversation et ses messages ?</p>
                        <div className="mt-2 flex justify-end gap-2 text-xs font-semibold">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDelete(null)}
                            className="rounded-lg px-2.5 py-1.5 text-[#1A3C34] hover:bg-[#F3EFE6] disabled:opacity-50"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void deleteConversation(entry.id)}
                            className="rounded-lg bg-red-700 px-2.5 py-1.5 text-white hover:bg-red-800 disabled:opacity-50"
                          >
                            Supprimer
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {historyLoading && (
                <p role="status" className="flex items-center gap-2 p-3 text-xs text-[#1A3C34]">
                  <LoaderCircle size={14} className="animate-spin" />
                  Chargement de l’historique…
                </p>
              )}
              {nextOffset !== null && !historyLoading && (
                <button
                  type="button"
                  disabled={busy || confirmDelete !== null}
                  onClick={() => void loadHistory(nextOffset)}
                  className="mt-2 w-full rounded-lg px-3 py-2 text-xs font-semibold text-[#2B7A6E] hover:bg-white disabled:opacity-50"
                >
                  Afficher plus
                </button>
              )}
            </section>
          ) : (
            <>

              {/* Messages */}
              <div
                ref={scrollRef}
                className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3 bg-[#F3EFE6]/45"
              >
                {displayMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      "flex",
                      msg.role === "user" ? "justify-end" : "justify-start"
                    )}
                  >
                    <div
                      dir="auto"
                      className={cn(
                        "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap wrap-break-word",
                        msg.role === "user"
                          ? "bg-[#F47B56] text-white rounded-br-sm"
                          : "bg-white border border-[#3D998A]/20 text-[#1A3C34] rounded-bl-sm shadow-2xs"
                      )}
                    >
                      {msg.content}
                    </div>
                  </div>
                ))}
                {sending && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl rounded-bl-sm bg-white border border-[#3D998A]/20 px-3.5 py-2.5 text-xs text-[#1A3C34]/70 inline-flex items-center gap-2">
                      <LoaderCircle size={13} className="animate-spin text-[#3D998A]" />
                      <span>Analyse des données autorisées...</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Prompts */}
              {quickPrompts.length > 0 && (
                <div className="px-3 py-2 border-t border-[#3D998A]/15 bg-white flex flex-wrap items-center gap-1.5 shrink-0">
                  {quickPrompts.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      disabled={busy}
                      onClick={() => void sendMessage(qp)}
                      className="shrink-0 rounded-full border border-[#3D998A]/25 bg-[#F3EFE6]/60 px-2.5 py-1 text-[10px] font-bold text-[#1A3C34] hover:border-[#3D998A] hover:text-[#3D998A] transition-colors cursor-pointer"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              )}

              {chatError && (
                <p role="alert" className="shrink-0 border-t border-red-100 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {chatError}
                </p>
              )}

              {/* Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage(input);
                }}
                className="p-3 border-t border-[#3D998A]/15 bg-white flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={input}
                  maxLength={8000}
                  onChange={(e) => setInput(e.target.value)}
                  aria-label="Votre question"
                  placeholder="Posez une question sur la boutique..."
                  className="min-w-0 flex-1 h-9 px-3 rounded-xl border border-[#3D998A]/25 bg-[#F3EFE6]/40 text-xs text-[#1A3C34] outline-none focus:border-[#3D998A]"
                />
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  aria-label="Envoyer"
                  className="size-9 rounded-xl bg-[#3D998A] hover:bg-[#2E7D70] text-white grid place-items-center disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Send size={14} />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </>
  );
}
