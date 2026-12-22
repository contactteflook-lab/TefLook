"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { notifyNewsletterSubscribed } from "@/lib/community-submissions";
import { cn } from "@/lib/utils";

const dismissedKey = "teflook-guide-newsletter-dismissed";
const subscribedKey = "teflook-guide-newsletter-subscribed";
const cooldown = 14 * 24 * 60 * 60 * 1000;

function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function savePreference(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch {}
}

function subscribeToPreference(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === subscribedKey || event.key === null) onChange();
  }
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

function readSubscription() {
  return Boolean(readPreference(subscribedKey));
}

function SignupForm({ isAr, onSubscribed, variant = "inline" }: {
  isAr: boolean;
  onSubscribed: () => void;
  variant?: "inline" | "slide" | "modal";
}) {
  const id = useId();
  const isModal = variant === "modal";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const email = new FormData(event.currentTarget).get("email");
    setPending(true);
    setError("");
    const failure = isAr ? "تعذّر تسجيل اشتراكك الآن. يرجى المحاولة لاحقاً." : "Impossible de vous inscrire pour le moment.";
    try {
      const response = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-teflook-locale": isAr ? "ar" : "fr" },
        body: JSON.stringify({ email, source: "guide" }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success !== true) {
        setError(typeof result?.error === "string" && result.error ? result.error : failure);
        return;
      }
      onSubscribed();
    } catch {
      setError(failure);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h2 className={cn("font-bold", {
        "text-2xl": variant === "inline",
        "pe-12 text-lg": variant === "slide",
        "pe-10 text-2xl leading-tight sm:text-3xl": isModal,
      })}>{isAr ? "أفكار للعائلة في بريدك" : "Des idées pour grandir ensemble"}</h2>
      <p className={cn("leading-relaxed", isModal ? "mt-3 text-base sm:text-lg" : "mt-1 text-sm", variant === "slide" && "pe-8")}>{isAr
        ? "نصائح تربوية وأفكار لأنشطة عائلية، مع ميزة لطلبك الأول."
        : "Des conseils et des activités à partager en famille, avec un avantage pour votre première commande."}</p>
      <form onSubmit={subscribe} className={cn("flex", isModal ? "mt-6 flex-col gap-3 sm:flex-row" : "mt-3 flex-wrap gap-2")}>
        <label className="sr-only" htmlFor={id}>{isAr ? "البريد الإلكتروني" : "Adresse e-mail"}</label>
        <input id={id} name="email" type="email" required maxLength={200} autoComplete="email" dir="ltr"
          placeholder={isAr ? "بريدك الإلكتروني" : "Votre adresse e-mail"} aria-describedby={error ? id + "-error" : undefined}
          className={cn("min-w-0 rounded-lg border border-[#4B9393]/60 bg-white",
            isModal ? "min-h-12 px-4 text-base sm:flex-1" : "min-h-11 flex-[1_1_10rem] px-3 text-sm")} />
        <button type="submit" disabled={pending} className={cn("rounded-lg bg-[#285e5e] font-bold text-white hover:bg-[#1A3C34] disabled:opacity-60",
          isModal ? "min-h-12 px-6 text-base" : "min-h-11 px-4 text-sm")}>
          {pending ? (isAr ? "جارٍ التسجيل…" : "Inscription…") : (isAr ? "اشترك" : "M’inscrire")}
        </button>
      </form>
      {error && <p id={id + "-error"} role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
    </>
  );
}

export function GuideNewsletter({ isAr, inline = false }: { isAr: boolean; inline?: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const [signedUpHere, setSignedUpHere] = useState(false);
  const [signedUpInSlide, setSignedUpInSlide] = useState(false);
  const savedSubscription = useSyncExternalStore(subscribeToPreference, readSubscription, () => false);
  const subscribed = signedUpHere || savedSubscription;
  const popupVisible = opened && (!subscribed || signedUpInSlide);
  const modalVisible = !inline && popupVisible;

  function dismiss() {
    setOpened(false);
    savePreference(dismissedKey, String(Date.now()));
  }

  function onSubscribed(fromSlide = false) {
    setSignedUpHere(true);
    setSignedUpInSlide(fromSlide);
    if (!fromSlide) setOpened(false);
    savePreference(subscribedKey, "yes");
    notifyNewsletterSubscribed();
  }

  useEffect(() => {
    if (subscribed) return;
    if (Date.now() - Number(readPreference(dismissedKey) ?? 0) < cooldown) return;
    function show() {
      clearTimeout(timer);
      window.removeEventListener("scroll", checkDepth);
      if (!readPreference(subscribedKey)) setOpened(true);
    }
    function checkDepth() {
      const page = document.scrollingElement;
      const distance = page ? page.scrollHeight - page.clientHeight : 0;
      if (page && distance > 0 && page.scrollTop / distance >= 0.55) show();
    }
    const timer = window.setTimeout(show, 30_000);
    window.addEventListener("scroll", checkDepth, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", checkDepth);
    };
  }, [subscribed]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!modalVisible || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [modalVisible]);

  useEffect(() => {
    if (!inline || !opened) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inline, opened]);

  useEffect(() => {
    if (!signedUpInSlide) return;
    const timer = window.setTimeout(() => setOpened(false), 4000);
    return () => clearTimeout(timer);
  }, [signedUpInSlide]);

  const thankYou = isAr ? "شكرًا لاشتراكك!" : "Merci pour votre inscription !";
  const newsletterLabel = isAr ? "النشرة البريدية" : "Newsletter";
  const popupContent = (
    <>
      <style>{`@keyframes guide-newsletter-in { from { opacity: 0; transform: translateY(0.75rem); } to { opacity: 1; transform: translateY(0); } }`}</style>
      <button type="button" aria-label={isAr ? "إغلاق النشرة البريدية" : "Fermer la newsletter"}
        onClick={dismiss} className={cn(
          "absolute grid size-11 place-items-center rounded-full text-2xl hover:bg-[#ecf5f3]",
          inline ? "end-1 top-1" : "end-2 top-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#285e5e] sm:end-4 sm:top-4",
        )}>×</button>
      {signedUpInSlide ? <p role="status" className="min-h-11 pe-12 pt-2 font-semibold">{thankYou}</p> :
        <SignupForm isAr={isAr} onSubscribed={() => onSubscribed(true)} variant={inline ? "slide" : "modal"} />}
    </>
  );

  return (
    <>
      {inline && !subscribed && <section aria-label={newsletterLabel} className="rounded-2xl border border-[#4B9393]/30 bg-[#ecf5f3] p-5 sm:p-7">
        <SignupForm isAr={isAr} onSubscribed={() => onSubscribed()} />
      </section>}
      {signedUpHere && !signedUpInSlide && <p role="status" className="rounded-xl bg-[#ecf5f3] p-4 font-semibold">{thankYou}</p>}
      {popupVisible && inline && (
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 sm:inset-x-auto sm:end-5 sm:w-[24rem]">
          <aside aria-label={newsletterLabel}
            className="pointer-events-auto relative max-h-[60dvh] overflow-y-auto rounded-2xl border border-[#4B9393]/30 bg-white p-4 shadow-lg motion-safe:animate-[guide-newsletter-in_200ms_ease-out]">
            {popupContent}
          </aside>
        </div>
      )}
      {modalVisible && (
        <dialog ref={dialogRef} aria-label={newsletterLabel}
          onCancel={(event) => {
            event.preventDefault();
            dismiss();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) dismiss();
          }}
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none grid-rows-[minmax(0,1fr)] place-items-center bg-transparent py-3 text-inherit backdrop:bg-black/55 backdrop:backdrop-blur-md open:grid">
          <div className="relative max-h-full w-[92vw] max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-[#4B9393]/30 bg-white p-6 shadow-2xl motion-safe:animate-[guide-newsletter-in_200ms_ease-out] sm:max-w-xl sm:p-8">
            {popupContent}
          </div>
        </dialog>
      )}
    </>
  );
}
