"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CartNoticeToastProps {
  notice?: string;
  error?: string | null;
  triggerKey?: number;
  onDismiss: () => void;
  closeLabel?: string;
}

const AUTO_DISMISS_MS = 3500;
const EXIT_TRANSITION_MS = 300;

export function CartNoticeToast({
  notice = "",
  error = null,
  triggerKey = 0,
  onDismiss,
  closeLabel = "Fermer",
}: CartNoticeToastProps) {
  const activeMessage = (error || notice || "").trim();
  const isErrorMessage = Boolean(error && error.trim());

  const [renderedMessage, setRenderedMessage] = useState("");
  const [renderedError, setRenderedError] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  const autoDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const renderedMessageRef = useRef("");
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const clearTimers = useCallback(() => {
    if (autoDismissTimerRef.current) {
      clearTimeout(autoDismissTimerRef.current);
      autoDismissTimerRef.current = null;
    }
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (rafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearTimers();
    setIsVisible(false);
    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      renderedMessageRef.current = "";
      setRenderedMessage("");
      onDismissRef.current();
    }, EXIT_TRANSITION_MS);
  }, [clearTimers]);

  useEffect(() => {
    if (!activeMessage) {
      if (renderedMessageRef.current) {
        clearTimers();
        setIsVisible(false);
        exitTimerRef.current = setTimeout(() => {
          exitTimerRef.current = null;
          renderedMessageRef.current = "";
          setRenderedMessage("");
        }, EXIT_TRANSITION_MS);
      }
      return;
    }

    clearTimers();
    renderedMessageRef.current = activeMessage;
    setRenderedMessage(activeMessage);
    setRenderedError(isErrorMessage);

    if (typeof requestAnimationFrame !== "undefined") {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setIsVisible(true);
      });
    } else {
      setIsVisible(true);
    }

    autoDismissTimerRef.current = setTimeout(() => {
      autoDismissTimerRef.current = null;
      dismissToast();
    }, AUTO_DISMISS_MS);

    return () => {
      clearTimers();
    };
  }, [activeMessage, isErrorMessage, triggerKey, clearTimers, dismissToast]);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  if (!renderedMessage) return null;

  return (
    <div
      role={renderedError ? "alert" : "status"}
      aria-live="polite"
      className={cn(
        "fixed z-[60] bottom-20 left-4 right-4 sm:bottom-6 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-auto sm:min-w-[300px] sm:max-w-md",
        "flex items-center justify-between gap-3 rounded-2xl border bg-white/95 backdrop-blur-md px-4 py-3 text-sm text-[#1A3C34] shadow-[0_14px_34px_-8px_rgba(26,60,52,0.22)]",
        renderedError ? "border-red-200" : "border-[#4C9A9C]/35",
        "transition-all duration-300 ease-out will-change-transform",
        isVisible
          ? "opacity-100 translate-y-0"
          : "opacity-0 translate-y-4 pointer-events-none"
      )}
    >
      <button
        type="button"
        onClick={dismissToast}
        aria-label={closeLabel}
        title={closeLabel}
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-full transition-all duration-150 cursor-pointer active:scale-90 focus:outline-none focus-visible:ring-2",
          renderedError
            ? "bg-red-50 text-red-600 hover:bg-red-100 focus-visible:ring-red-400"
            : "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 hover:text-emerald-700 focus-visible:ring-emerald-500"
        )}
      >
        {renderedError ? (
          <X size={15} strokeWidth={2.5} />
        ) : (
          <Check size={15} strokeWidth={2.75} />
        )}
      </button>

      <span className="min-w-0 flex-1 font-medium leading-snug text-start">
        {renderedMessage}
      </span>

      <button
        type="button"
        onClick={dismissToast}
        aria-label={closeLabel}
        title={closeLabel}
        className="grid size-7 shrink-0 place-items-center rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 active:scale-90 transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4C9A9C]"
      >
        <X size={15} />
      </button>
    </div>
  );
}
