"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LoaderCircle,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { sendAdminOtp, verifyAdminOtp } from "@/lib/admin-auth";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

function sanitizeNextPath(rawNext: string | null): string {
  if (!rawNext) return ADMIN_BASE_PATH;
  const trimmed = rawNext.trim();
  if (
    trimmed.startsWith(ADMIN_BASE_PATH) &&
    !trimmed.startsWith("//") &&
    !trimmed.startsWith(`${ADMIN_BASE_PATH}/login`)
  ) {
    return trimmed;
  }
  return ADMIN_BASE_PATH;
}

function AdminLoginForm() {
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const unauthorizedReason = searchParams.get("reason") === "unauthorized_email";

  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
  const [otpDigits, setOtpDigits] = useState<string[]>(
    Array.from({ length: OTP_LENGTH }, () => "")
  );
  const [error, setError] = useState(
    unauthorizedReason
      ? "Accès refusé : votre compte e-mail n'est pas autorisé pour l'administration."
      : ""
  );
  const [infoMessage, setInfoMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (step === "otp") {
      otpRefs.current[0]?.focus();
    }
  }, [step]);

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfoMessage("");

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setError("Veuillez saisir votre adresse e-mail administrateur.");
      return;
    }

    setLoading(true);
    const result = await sendAdminOtp(trimmedEmail);
    setLoading(false);

    if (!result.success) {
      setError(result.error || "Impossible d'envoyer le code OTP.");
      return;
    }

    setEmail(result.email || trimmedEmail);
    setOtpDigits(Array.from({ length: OTP_LENGTH }, () => ""));
    setStep("otp");
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    setInfoMessage(
      result.message ||
        "Un code de vérification à 6 chiffres vient d'être envoyé à votre adresse e-mail."
    );
  }

  async function handleResendOtp() {
    if (resendCooldown > 0 || loading) return;
    setError("");
    setInfoMessage("");
    setLoading(true);

    const result = await sendAdminOtp(email);
    setLoading(false);

    if (!result.success) {
      setError(result.error || "Impossible de renvoyer le code OTP.");
      return;
    }

    setOtpDigits(Array.from({ length: OTP_LENGTH }, () => ""));
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    setInfoMessage("Un nouveau code OTP à 6 chiffres a été envoyé.");
    otpRefs.current[0]?.focus();
  }

  async function submitOtpCode(code: string) {
    if (loading) return;
    setError("");
    setLoading(true);

    const result = await verifyAdminOtp(email, code);
    if (!result.success) {
      setLoading(false);
      setError(result.error || "Code OTP invalide ou expiré.");
      return;
    }

    window.location.assign(nextPath);
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    const code = otpDigits.join("");
    if (code.length !== OTP_LENGTH) {
      setError("Veuillez saisir les 6 chiffres du code reçu par e-mail.");
      return;
    }
    await submitOtpCode(code);
  }

  function handleOtpChange(index: number, rawValue: string) {
    const digitsOnly = rawValue.replace(/\D/g, "");
    setError("");

    if (!digitsOnly) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }

    // Handle multi-digit paste or OS autofill inside a single cell
    if (digitsOnly.length > 1) {
      const sliced = digitsOnly.slice(0, OTP_LENGTH).split("");
      const nextDigits = Array.from({ length: OTP_LENGTH }, (_, i) =>
        i < sliced.length ? sliced[i] : otpDigits[i] || ""
      );
      setOtpDigits(nextDigits);
      const focusIdx = Math.min(sliced.length, OTP_LENGTH - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    const singleDigit = digitsOnly.slice(-1);
    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = singleDigit;
      return next;
    });

    if (index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpKeyDown(
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) {
    if (e.key === "Backspace") {
      if (otpDigits[index]) {
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index] = "";
          return next;
        });
      } else if (index > 0) {
        otpRefs.current[index - 1]?.focus();
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index - 1] = "";
          return next;
        });
      }
      e.preventDefault();
    } else if (e.key === "ArrowLeft" && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pastedDigits = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, OTP_LENGTH);
    if (!pastedDigits) return;

    const nextDigits = Array.from(
      { length: OTP_LENGTH },
      (_, idx) => pastedDigits[idx] || ""
    );
    setOtpDigits(nextDigits);
    setError("");

    const focusIdx = Math.min(pastedDigits.length, OTP_LENGTH - 1);
    otpRefs.current[focusIdx]?.focus();
  }

  const currentCode = otpDigits.join("");

  return (
    <div className="min-h-screen bg-[#F3EFE6] text-[#1A3C34] flex flex-col justify-center items-center p-4 relative overflow-hidden">
      {/* Subtle Ambient TefLook Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -right-24 size-80 rounded-full bg-[#4B9393]/12 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-24 size-80 rounded-full bg-[#F67D56]/10 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-md">
        {/* Back Link */}
        <div className="mb-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#1A3C34]/70 hover:text-[#4B9393] transition-colors"
          >
            <ArrowLeft size={15} />
            Retour à la boutique
          </Link>
        </div>

        {/* Login Card */}
        <div className="rounded-3xl border border-[#4B9393]/15 bg-white p-7 sm:p-9 shadow-[0_20px_50px_-15px_rgba(26,60,52,0.12)]">
          {/* Step Pill Indicator */}
          <div className="flex justify-center mb-5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4B9393]/20 bg-[#F3EFE6] px-3.5 py-1 text-[11px] font-bold text-[#1A3C34]">
              <ShieldCheck size={13} className="text-[#4B9393]" />
              {step === "email"
                ? "Étape 1 / 2 · Identification Admin"
                : "Étape 2 / 2 · Code OTP E-mail"}
            </span>
          </div>

          {/* Logo & Header */}
          <div className="text-center mb-7 flex flex-col items-center">
            <div className="mb-3">
              <BrandLogo size="lg" asLink={false} subtitle="Portail Admin" />
            </div>
            <p className="mt-1 text-xs text-[#1A3C34]/70 leading-relaxed max-w-xs">
              {step === "email"
                ? "Connexion sécurisée par code unique envoyé à l'e-mail administrateur."
                : "Saisissez le code de vérification à 6 chiffres reçu dans votre boîte mail."}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[#F67D56]/40 bg-[#F67D56]/10 p-3 text-xs font-medium text-[#D65A32] leading-relaxed"
            >
              {error}
            </div>
          )}

          {infoMessage && !error && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2 rounded-xl border border-[#4B9393]/25 bg-[#4B9393]/10 p-3 text-xs font-medium text-[#1A3C34] leading-relaxed"
            >
              <CheckCircle2 size={15} className="text-[#4B9393] shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {step === "email" ? (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-email-input"
                  className="block font-display text-xs font-bold text-[#1A3C34] mb-1.5"
                >
                  Adresse e-mail administrateur
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#4B9393]">
                    <Mail size={16} />
                  </span>
                  <input
                    id="admin-email-input"
                    type="email"
                    required
                    autoComplete="email"
                    autoFocus
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (error) setError("");
                    }}
                    placeholder="admin@teflook.com"
                    className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#4B9393]/20 bg-[#F3EFE6]/45 text-sm text-[#1A3C34] placeholder:text-[#1A3C34]/40 outline-none focus:border-[#4B9393] focus:bg-white focus:ring-2 focus:ring-[#4B9393]/20 transition-all"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-[#4B9393] hover:bg-[#3D7B7B] text-white font-display font-bold text-sm shadow-md shadow-[#4B9393]/20 transition-all cursor-pointer mt-2"
              >
                {loading ? (
                  <LoaderCircle className="animate-spin size-5" />
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <span>Recevoir le code OTP</span>
                    <ArrowRight size={17} />
                  </span>
                )}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              {/* Target email chip */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#4B9393]/15 bg-[#F3EFE6]/70 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Mail size={14} className="text-[#4B9393] shrink-0" />
                  <span className="font-semibold text-[#1A3C34] truncate">
                    {email}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setStep("email");
                    setError("");
                    setInfoMessage("");
                  }}
                  className="shrink-0 font-bold text-[#4B9393] hover:text-[#F67D56] transition-colors cursor-pointer"
                >
                  Modifier
                </button>
              </div>

              {/* 6-digit OTP boxes */}
              <div>
                <label className="block font-display text-xs font-bold text-[#1A3C34] mb-2.5 text-center">
                  Code de vérification à 6 chiffres
                </label>
                <div
                  dir="ltr"
                  className="grid grid-cols-6 gap-2 sm:gap-2.5"
                >
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        otpRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      aria-label={`Chiffre ${index + 1} sur ${OTP_LENGTH}`}
                      value={digit}
                      disabled={loading}
                      onChange={(e) => handleOtpChange(index, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(index, e)}
                      onPaste={handleOtpPaste}
                      className="h-12 sm:h-13 w-full rounded-xl border border-[#4B9393]/25 bg-[#F3EFE6]/50 text-center font-display text-lg font-extrabold text-[#1A3C34] tabular-nums outline-none focus:border-[#4B9393] focus:bg-white focus:ring-2 focus:ring-[#4B9393]/25 transition-all disabled:opacity-60"
                    />
                  ))}
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading || currentCode.length !== OTP_LENGTH}
                className="w-full h-12 rounded-xl bg-[#4B9393] hover:bg-[#3D7B7B] text-white font-display font-bold text-sm shadow-md shadow-[#4B9393]/20 transition-all cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <LoaderCircle className="animate-spin size-5" />
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <KeyRound size={17} />
                    <span>Vérifier et se connecter</span>
                  </span>
                )}
              </Button>

              <div className="flex items-center justify-center">
                <button
                  type="button"
                  disabled={resendCooldown > 0 || loading}
                  onClick={() => void handleResendOtp()}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B9393] hover:text-[#F67D56] disabled:text-[#1A3C34]/45 transition-colors cursor-pointer disabled:cursor-default"
                >
                  <RefreshCw size={13} />
                  {resendCooldown > 0
                    ? `Renvoyer le code dans ${resendCooldown}s`
                    : "Renvoyer le code par e-mail"}
                </button>
              </div>
            </form>
          )}

          {/* Security Footer */}
          <div className="mt-6 pt-5 border-t border-[#4B9393]/15 text-center text-[11px] text-[#1A3C34]/65">
            <span>Accès strictement réservé à l&apos;équipe TefLook Maroc</span>
            <p className="mt-1 text-[10px] text-[#1A3C34]/50">
              Vérification OTP obligatoire à chaque session
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F3EFE6] grid place-items-center">
          <div className="size-8 rounded-full border-2 border-[#4B9393] border-t-transparent animate-spin" />
        </div>
      }
    >
      <AdminLoginForm />
    </Suspense>
  );
}
