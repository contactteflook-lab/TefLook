"use client";

import React, { Suspense, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, KeyRound, LoaderCircle, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { signInAdmin } from "@/lib/admin-auth";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function getInitialReasonError(reason: string | null): string {
  if (reason === "unauthorized_email") {
    return "Accès refusé : votre compte e-mail n'est pas autorisé pour l'administration.";
  }
  if (reason === "missing_admin_email") {
    return "Configuration requise : définissez la variable ADMIN_EMAIL côté serveur pour autoriser l'accès admin.";
  }
  return "";
}

function AdminLoginForm() {
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const initialReasonError = getInitialReasonError(searchParams.get("reason"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(initialReasonError);
  const [loading, setLoading] = useState(false);

  const inFlightRef = useRef(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlightRef.current || loading) return;

    setError("");

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setError("Veuillez saisir une adresse e-mail valide.");
      return;
    }
    if (!password) {
      setError("Veuillez saisir votre mot de passe.");
      return;
    }

    inFlightRef.current = true;
    setLoading(true);

    try {
      const result = await signInAdmin(cleanEmail, password);
      if (!result.success) {
        setError(result.error || "Identifiants incorrects.");
        return;
      }

      window.location.replace(nextPath);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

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
          {/* Step Pill */}
          <div className="flex justify-center mb-5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4B9393]/20 bg-[#F3EFE6] px-3.5 py-1 text-[11px] font-bold text-[#1A3C34]">
              <ShieldCheck size={13} className="text-[#4B9393]" />
              Portail Admin · Connexion sécurisée
            </span>
          </div>

          {/* Logo & Header */}
          <div className="text-center mb-7 flex flex-col items-center">
            <div className="mb-3">
              <BrandLogo size="lg" asLink={false} subtitle="Portail Admin" />
            </div>
            <p className="mt-1 text-xs text-[#1A3C34]/70 leading-relaxed max-w-xs">
              Connectez-vous avec votre adresse e-mail et votre mot de passe administrateur.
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

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email */}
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
                  placeholder="admin@teflook.ma"
                  className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#4B9393]/20 bg-[#F3EFE6]/45 text-sm text-[#1A3C34] placeholder:text-[#1A3C34]/40 outline-none focus:border-[#4B9393] focus:bg-white focus:ring-2 focus:ring-[#4B9393]/20 transition-all"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="admin-password-input"
                className="block font-display text-xs font-bold text-[#1A3C34] mb-1.5"
              >
                Mot de passe
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#4B9393]">
                  <KeyRound size={16} />
                </span>
                <input
                  id="admin-password-input"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="••••••••"
                  className="w-full h-11 pl-10 pr-10 rounded-xl border border-[#4B9393]/20 bg-[#F3EFE6]/45 text-sm text-[#1A3C34] placeholder:text-[#1A3C34]/40 outline-none focus:border-[#4B9393] focus:bg-white focus:ring-2 focus:ring-[#4B9393]/20 transition-all"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#1A3C34]/50 hover:text-[#4B9393] transition-colors cursor-pointer"
                  aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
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
                  <KeyRound size={17} />
                  <span>Se connecter</span>
                </span>
              )}
            </Button>
          </form>

          {/* Security Footer */}
          <div className="mt-6 pt-5 border-t border-[#4B9393]/15 text-center text-[11px] text-[#1A3C34]/65">
            <span>Accès strictement réservé à l&apos;équipe TefLook Maroc</span>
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
