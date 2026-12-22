"use client";

import { useEffect, useId, useState, useSyncExternalStore, type FormEvent } from "react";
import { notifyNewsletterSubscribed } from "@/lib/community-submissions";
import { useCookieConsent } from "@/lib/cookies";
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

function SignupForm({ isAr, onSubscribed, compact }: { isAr: boolean; onSubscribed: () => void; compact?: boolean }) {
  const id = useId();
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
      <h2 className={"font-bold " + (compact ? "pe-12 text-lg" : "text-2xl")}>{isAr ? "أفكار للعائلة في بريدك" : "Des idées pour grandir ensemble"}</h2>
      <p className={"mt-1 text-sm leading-relaxed " + (compact ? "pe-8" : "")}>{isAr
        ? "نصائح تربوية وأفكار لأنشطة عائلية، مع ميزة لطلبك الأول."
        : "Des conseils et des activités à partager en famille, avec un avantage pour votre première commande."}</p>
      <form onSubmit={subscribe} className="mt-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={id}>{isAr ? "البريد الإلكتروني" : "Adresse e-mail"}</label>
        <input id={id} name="email" type="email" required maxLength={200} autoComplete="email" dir="ltr"
          placeholder={isAr ? "بريدك الإلكتروني" : "Votre adresse e-mail"} aria-describedby={error ? id + "-error" : undefined}
          className="min-h-11 min-w-0 flex-[1_1_10rem] rounded-lg border border-[#4B9393]/60 bg-white px-3 text-sm" />
        <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-[#285e5e] px-4 text-sm font-bold text-white hover:bg-[#1A3C34] disabled:opacity-60">
          {pending ? (isAr ? "جارٍ التسجيل…" : "Inscription…") : (isAr ? "اشترك" : "M’inscrire")}
        </button>
      </form>
      {error && <p id={id + "-error"} role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
    </>
  );
}

export function GuideNewsletter({ isAr, inline = false }: { isAr: boolean; inline?: boolean }) {
  const { hasConsented } = useCookieConsent();
  const [opened, setOpened] = useState(false);
  const [signedUpHere, setSignedUpHere] = useState(false);
  const [signedUpInSlide, setSignedUpInSlide] = useState(false);
  const savedSubscription = useSyncExternalStore(subscribeToPreference, readSubscription, () => false);
  const subscribed = signedUpHere || savedSubscription;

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

  useEffect(() => {
    if (!opened) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [opened]);

  useEffect(() => {
    if (!signedUpInSlide) return;
    const timer = window.setTimeout(() => setOpened(false), 4000);
    return () => clearTimeout(timer);
  }, [signedUpInSlide]);

  const thankYou = isAr ? "شكرًا لاشتراكك!" : "Merci pour votre inscription !";

  return (
    <>
      {inline && !subscribed && <section aria-label={isAr ? "النشرة البريدية" : "Newsletter"} className="rounded-2xl border border-[#4B9393]/30 bg-[#ecf5f3] p-5 sm:p-7">
        <SignupForm isAr={isAr} onSubscribed={() => onSubscribed()} />
      </section>}
      {signedUpHere && !signedUpInSlide && <p role="status" className="rounded-xl bg-[#ecf5f3] p-4 font-semibold">{thankYou}</p>}
      {opened && (!subscribed || signedUpInSlide) && (
        <div className={inline
          ? "fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 sm:inset-x-auto sm:end-5 sm:w-[24rem]"
          : cn(
              "pointer-events-none fixed inset-0 z-40 grid grid-rows-[minmax(0.75rem,1fr)_minmax(0,max-content)_minmax(var(--newsletter-bottom-gap),1fr)] justify-items-center bg-black/10 px-3 sm:[--newsletter-bottom-gap:0.75rem]",
              // Reserve the floating button's space above the cookie banner on mobile.
              hasConsented ? "[--newsletter-bottom-gap:5.5rem]" : "[--newsletter-bottom-gap:14rem]",
            )}>
          <aside aria-label={isAr ? "النشرة البريدية" : "Newsletter"}
            className={cn(
              "pointer-events-auto relative overflow-y-auto rounded-2xl border border-[#4B9393]/30 bg-white p-4 shadow-lg motion-safe:animate-[guide-newsletter-in_200ms_ease-out]",
              inline ? "max-h-[60dvh]" : "row-start-2 min-h-0 w-full max-w-sm",
            )}>
            <style>{`@keyframes guide-newsletter-in { from { opacity: 0; transform: translateY(0.75rem); } to { opacity: 1; transform: translateY(0); } }`}</style>
            <button type="button" aria-label={isAr ? "إغلاق النشرة البريدية" : "Fermer la newsletter"}
              onClick={dismiss} className="absolute end-1 top-1 grid size-11 place-items-center rounded-full text-2xl hover:bg-[#ecf5f3]">×</button>
            {signedUpInSlide ? <p role="status" className="min-h-11 pe-12 pt-2 font-semibold">{thankYou}</p> :
              <SignupForm isAr={isAr} onSubscribed={() => onSubscribed(true)} compact />}
          </aside>
        </div>
      )}
    </>
  );
}
