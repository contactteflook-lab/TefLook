"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { AlertTriangle, CheckCircle2, LoaderCircle, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ResetConfirmOptions {
  onConfirm: () => Promise<void> | void;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  successMessage?: string | null;
}

interface PendingResetState {
  id: number;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  successMessage: string | null;
  onConfirm: () => Promise<void> | void;
}

interface ResetConfirmContextValue {
  requestReset: (
    actionOrOptions: (() => Promise<void> | void) | ResetConfirmOptions
  ) => void;
  cancelReset: () => void;
  isOpen: boolean;
  isConfirming: boolean;
}

const DEFAULT_RESET_MESSAGE =
  "Voulez-vous vraiment réinitialiser cette section par défaut ? Vos réglages actuels seront remplacés.";

const ResetConfirmContext = createContext<ResetConfirmContextValue | null>(null);

export function useResetConfirm(): ResetConfirmContextValue {
  const ctx = useContext(ResetConfirmContext);
  if (ctx) return ctx;

  // Safe fallback if rendered outside provider
  return {
    requestReset: () => {},
    cancelReset: () => {},
    isOpen: false,
    isConfirming: false,
  };
}

export interface ResetConfirmBannerProps {
  open: boolean;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isConfirming?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ResetConfirmBanner({
  open,
  message = DEFAULT_RESET_MESSAGE,
  confirmLabel = "Oui, réinitialiser",
  cancelLabel = "Annuler",
  isConfirming = false,
  onCancel,
  onConfirm,
}: ResetConfirmBannerProps) {
  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="false"
      aria-live="assertive"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-1.5rem)] max-w-2xl animate-in fade-in slide-in-from-top-3 duration-200"
    >
      <div className="rounded-2xl border-2 border-amber-400/80 dark:border-[#F67D56]/70 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-4 shadow-2xl ring-4 ring-amber-500/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-400/30">
            <AlertTriangle aria-hidden="true" size={18} strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-[13px] font-bold text-[#1A3C34] dark:text-slate-100 leading-snug">
              {message}
            </p>
            <p className="mt-0.5 text-[10px] font-medium text-muted-foreground">
              Appuyez sur Échap pour annuler · Fermeture auto après 15s
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isConfirming}
            onClick={onCancel}
            className="h-9 rounded-xl px-3.5 text-xs font-bold border-border hover:bg-muted/60 cursor-pointer"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isConfirming}
            onClick={onConfirm}
            className="h-9 rounded-xl px-4 text-xs font-bold bg-[#E5533D] hover:bg-[#C9412D] text-white shadow-sm cursor-pointer disabled:opacity-70"
          >
            {isConfirming ? (
              <>
                <LoaderCircle size={14} className="animate-spin mr-1.5" />
                <span>Réinitialisation...</span>
              </>
            ) : (
              <>
                <RotateCcw size={13} className="mr-1.5" />
                <span>{confirmLabel}</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ResetConfirmProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [pending, setPending] = useState<PendingResetState | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => {
        setToast((cur) => (cur?.message === message ? null : cur));
      }, 4000);
    },
    []
  );

  const cancelReset = useCallback(() => {
    if (isConfirming) return;
    setPending(null);
  }, [isConfirming]);

  const requestReset = useCallback(
    (actionOrOptions: (() => Promise<void> | void) | ResetConfirmOptions) => {
      if (isConfirming) return;
      const opts: ResetConfirmOptions =
        typeof actionOrOptions === "function"
          ? { onConfirm: actionOrOptions }
          : actionOrOptions;

      setPending({
        id: Date.now(),
        message: opts.message || DEFAULT_RESET_MESSAGE,
        confirmLabel: opts.confirmLabel || "Oui, réinitialiser",
        cancelLabel: opts.cancelLabel || "Annuler",
        successMessage:
          opts.successMessage === undefined
            ? "Paramètres réinitialisés par défaut"
            : opts.successMessage,
        onConfirm: opts.onConfirm,
      });
    },
    [isConfirming]
  );

  const handleConfirm = useCallback(async () => {
    if (!pending || isConfirming) return;
    const active = pending;
    setIsConfirming(true);
    try {
      await active.onConfirm();
      setPending(null);
      if (active.successMessage) {
        showToast(active.successMessage, "success");
      }
    } catch (err) {
      setPending(null);
      showToast(
        err instanceof Error
          ? err.message
          : "Erreur lors de la réinitialisation.",
        "error"
      );
    } finally {
      setIsConfirming(false);
    }
  }, [pending, isConfirming, showToast]);

  // Escape key dismissal
  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isConfirming) {
        setPending(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pending, isConfirming]);

  // Auto-dismiss after 15 seconds if ignored
  useEffect(() => {
    if (!pending || isConfirming) return;
    const pendingId = pending.id;
    const timer = window.setTimeout(() => {
      setPending((current) => (current?.id === pendingId ? null : current));
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [pending, isConfirming]);

  return (
    <ResetConfirmContext.Provider
      value={{
        requestReset,
        cancelReset,
        isOpen: Boolean(pending),
        isConfirming,
      }}
    >
      {children}

      <ResetConfirmBanner
        open={Boolean(pending)}
        message={pending?.message}
        confirmLabel={pending?.confirmLabel}
        cancelLabel={pending?.cancelLabel}
        isConfirming={isConfirming}
        onCancel={cancelReset}
        onConfirm={() => void handleConfirm()}
      />

      {toast && (
        <div
          role="status"
          className={cn(
            "fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-2xl px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-2xl animate-in fade-in slide-in-from-bottom-3 duration-200",
            toast.type === "error" ? "bg-rose-600" : "bg-emerald-700"
          )}
        >
          {toast.type === "error" ? (
            <AlertTriangle size={16} />
          ) : (
            <CheckCircle2 size={16} />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Fermer"
            className="ml-1 hover:opacity-80 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </ResetConfirmContext.Provider>
  );
}
