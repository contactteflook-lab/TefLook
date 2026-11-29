"use client";

import { useCallback, useEffect, useState } from "react";
import { ADMIN_LOGIN_PATH } from "./admin-config";
import { supabaseClient } from "./supabaseClient";

const LEGACY_ADMIN_TOKEN_KEY = "teflook_admin_token";

export interface AdminSessionStatus {
  authenticated: boolean;
  email?: string;
  error?: string;
}

export async function checkAdminSession(): Promise<AdminSessionStatus> {
  try {
    const res = await fetch("/api/admin/auth/session", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.authenticated) {
      return {
        authenticated: true,
        email: typeof data.email === "string" ? data.email : undefined,
      };
    }

    return {
      authenticated: false,
      error: typeof data?.error === "string" ? data.error : undefined,
    };
  } catch {
    return { authenticated: false };
  }
}

export async function sendAdminOtp(
  email: string
): Promise<{ success: boolean; email?: string; error?: string; message?: string }> {
  try {
    const res = await fetch("/api/admin/auth/send-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        error:
          typeof data?.error === "string"
            ? data.error
            : "Impossible d'envoyer le code de vérification.",
      };
    }

    return {
      success: true,
      email: typeof data.email === "string" ? data.email : email.trim().toLowerCase(),
      message: typeof data.message === "string" ? data.message : undefined,
    };
  } catch {
    return {
      success: false,
      error: "Erreur réseau lors de l'envoi du code OTP.",
    };
  }
}

export async function verifyAdminOtp(
  email: string,
  token: string
): Promise<{ success: boolean; email?: string; error?: string }> {
  try {
    const res = await fetch("/api/admin/auth/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        token: token.trim().replace(/\s+/g, ""),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        error:
          typeof data?.error === "string"
            ? data.error
            : "Code de vérification invalide ou expiré.",
      };
    }

    if (typeof window !== "undefined") {
      localStorage.removeItem(LEGACY_ADMIN_TOKEN_KEY);
    }

    return {
      success: true,
      email: typeof data?.user?.email === "string" ? data.user.email : undefined,
    };
  } catch {
    return {
      success: false,
      error: "Erreur réseau lors de la vérification du code OTP.",
    };
  }
}

export async function logoutAdmin(): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(LEGACY_ADMIN_TOKEN_KEY);
      document.cookie =
        "teflook_admin_auth=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    } catch {}

    try {
      await Promise.allSettled([
        fetch("/api/admin/auth/logout", {
          method: "POST",
          credentials: "same-origin",
        }),
        supabaseClient.auth.signOut(),
      ]);
    } catch {}

    window.location.replace(ADMIN_LOGIN_PATH);
  }
}

export function useAdminAuth() {
  const [isAuth, setIsAuth] = useState<boolean | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  const refreshSession = useCallback(async () => {
    const status = await checkAdminSession();
    setIsAuth(status.authenticated);
    setEmail(status.email ?? null);
    return status;
  }, []);

  useEffect(() => {
    let cancelled = false;
    checkAdminSession().then((status) => {
      if (cancelled) return;
      setIsAuth(status.authenticated);
      setEmail(status.email ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    isAuthenticated: isAuth,
    email,
    refreshSession,
    logout: logoutAdmin,
  };
}
