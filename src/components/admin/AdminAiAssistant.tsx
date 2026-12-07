"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  LoaderCircle,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { cn } from "@/lib/utils";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export function AdminAiAssistant() {
  const { isSuperAdmin, role, permissions } = useAdminPermissions();
  const [open, setOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Bonjour ! Je suis l'assistant IA TefLook. Posez-moi une question sur vos modules autorisés (commandes, stock, avis ou messages).",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages]);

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

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/admin/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          messages: nextMessages
            .filter((m) => m.id !== "welcome")
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      const replyRaw =
        typeof json?.text === "string"
          ? json.text
          : typeof json?.reply === "string"
            ? json.reply
            : "";
      const replyText =
        res.ok && replyRaw
          ? replyRaw
          : json?.error || "Impossible de contacter l'assistant IA.";

      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", content: replyText },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: "Erreur réseau lors de la requête à l'assistant.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const roleLabel = isSuperAdmin
    ? "Super Admin"
    : role === "manager"
      ? "Manager"
      : "Viewer";

  return (
    <>
      {/* Floating AI Assistant Action Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Ouvrir l'assistant IA TefLook"
        title="Assistant IA TefLook"
        className="fixed bottom-5 right-5 z-40 size-14 rounded-full bg-gradient-to-br from-[#2B7A6E] to-[#3D998A] hover:from-[#23655B] hover:to-[#338275] text-white shadow-[0_12px_28px_-6px_rgba(43,122,110,0.55)] border-2 border-white/80 flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer"
      >
        {open ? <X size={22} /> : <Sparkles size={22} />}
      </button>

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
            "fixed z-50 rounded-3xl border border-[#3D998A]/30 bg-white shadow-2xl flex flex-col overflow-hidden transition-all duration-200",
            isFullScreen
              ? "inset-4 md:inset-8 w-auto h-auto max-w-none"
              : "bottom-22 right-4 sm:right-6 w-[calc(100vw-2rem)] sm:w-96 max-h-[72vh]"
          )}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-[#2B7A6E] to-[#3D998A] text-white px-4 py-3.5 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="size-8 rounded-xl bg-white/15 grid place-items-center shrink-0">
                <Bot size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold truncate">
                  TefLook AI Assistant
                </p>
                <p className="text-[10px] text-white/85 flex items-center gap-1">
                  <ShieldCheck size={10} />
                  <span>Contexte RBAC : {roleLabel}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setMessages([
                    {
                      id: "welcome",
                      role: "assistant",
                      content:
                        "Bonjour ! Je suis l'assistant IA TefLook (FR / EN / Darija). Posez-moi une question sur vos modules autorisés.",
                    },
                  ])
                }
                className="size-7 rounded-lg bg-white/15 hover:bg-white/25 grid place-items-center cursor-pointer"
                title="Nouvelle conversation"
                aria-label="Nouvelle conversation"
              >
                <RotateCcw size={13} />
              </button>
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

          {/* Messages */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F3EFE6]/45"
          >
            {messages.map((msg) => (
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
                    "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap",
                    msg.role === "user"
                      ? "bg-[#F47B56] text-white rounded-br-sm"
                      : "bg-white border border-[#3D998A]/20 text-[#1A3C34] rounded-bl-sm shadow-2xs"
                  )}
                >
                  {msg.content}
                </div>
              </div>
            ))}
            {loading && (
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
            <div className="px-3 py-2 border-t border-[#3D998A]/15 bg-white flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(qp)}
                  className="shrink-0 rounded-full border border-[#3D998A]/25 bg-[#F3EFE6]/60 px-2.5 py-1 text-[10px] font-bold text-[#1A3C34] hover:border-[#3D998A] hover:text-[#3D998A] transition-colors cursor-pointer"
                >
                  {qp}
                </button>
              ))}
            </div>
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
              onChange={(e) => setInput(e.target.value)}
              placeholder="Posez une question sur la boutique..."
              className="flex-1 h-9 px-3 rounded-xl border border-[#3D998A]/25 bg-[#F3EFE6]/40 text-xs text-[#1A3C34] outline-none focus:border-[#3D998A]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Envoyer"
              className="size-9 rounded-xl bg-[#3D998A] hover:bg-[#2E7D70] text-white grid place-items-center disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
