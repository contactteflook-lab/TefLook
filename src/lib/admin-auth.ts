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

export interface SignInAdminResult {
  success: boolean;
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

export async function signInAdmin(
  email: string,
  password: string
): Promise<SignInAdminResult> {
  const cleanEmail = email.trim().toLowerCase();

  if (!cleanEmail || !password) {
    return {
      success: false,
      error: "Veuillez saisir votre adresse e-mail et votre mot de passe.",
    };
  }

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data?.user?.email) {
      return {
        success: false,
        error: "Identifiants incorrects. Vérifiez votre e-mail et mot de passe.",
      };
    }

    // Clean up any legacy tokens
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(LEGACY_ADMIN_TOKEN_KEY);
        document.cookie =
          "teflook_admin_auth=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
        document.cookie =
          "teflook_admin_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      } catch {}
    }

    return {
      success: true,
      email: data.user.email,
    };
  } catch {
    return {
      success: false,
      error: "Erreur réseau. Veuillez réessayer.",
    };
  }
}

export async function logoutAdmin(): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(LEGACY_ADMIN_TOKEN_KEY);
      document.cookie =
        "teflook_admin_auth=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      document.cookie =
        "teflook_admin_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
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
