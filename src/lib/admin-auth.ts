"use client";

import { useCallback, useEffect, useState } from "react";
import { ADMIN_LOGIN_PATH } from "./admin-config";
import {
  type AdminPermissions,
  type AdminRole,
  DEFAULT_VIEWER_PERMISSIONS,
  normalizePermissions,
} from "./admin-rbac";
import { supabaseClient } from "./supabaseClient";
import {
  ADMIN_CONNECTION_REQUIRED,
  ADMIN_LAST_SYNC_KEY,
  clearAdminOfflineData,
  requireAdminConnection,
} from "./admin-offline";

const LEGACY_ADMIN_TOKEN_KEY = "teflook_admin_token";

export interface AdminSessionStatus {
  authenticated: boolean;
  email?: string;
  userId?: string;
  fullName?: string;
  role?: AdminRole;
  isSuperAdmin?: boolean;
  permissions?: AdminPermissions;
  canUseModeSwitcher?: boolean;
  connectionRequired?: boolean;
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
      const role: AdminRole =
        data.role === "admin" || data.role === "manager" || data.role === "viewer"
          ? data.role
          : "viewer";
      return {
        authenticated: true,
        email: typeof data.email === "string" ? data.email : undefined,
        userId: typeof data.userId === "string" ? data.userId : undefined,
        fullName: typeof data.fullName === "string" ? data.fullName : undefined,
        role,
        isSuperAdmin: Boolean(data.isSuperAdmin),
        permissions: normalizePermissions(data.permissions, role),
        canUseModeSwitcher: Boolean(data.isSuperAdmin || data.canUseModeSwitcher),
      };
    }

    return {
      authenticated: false,
      connectionRequired: res.status === 503,
      error: typeof data?.error === "string" ? data.error : undefined,
    };
  } catch {
    return { authenticated: false, connectionRequired: true };
  }
}

export async function signInAdmin(
  email: string,
  password: string
): Promise<SignInAdminResult> {
  if (!requireAdminConnection()) return { success: false, error: ADMIN_CONNECTION_REQUIRED };
  const cleanEmail = email.trim().toLowerCase();

  if (!cleanEmail || !password) {
    return {
      success: false,
      error: "Veuillez saisir votre adresse e-mail et votre mot de passe.",
    };
  }

  try {
    await clearAdminOfflineData();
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

    // Verify RBAC authorization immediately via server session endpoint
    const sessionCheck = await checkAdminSession();
    if (!sessionCheck.authenticated) {
      await supabaseClient.auth.signOut().catch(() => {});
      return {
        success: false,
        error:
          sessionCheck.error ||
          "Accès refusé : votre compte n'est pas autorisé pour l'administration.",
      };
    }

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
    await clearAdminOfflineData();
    try {
      localStorage.removeItem(LEGACY_ADMIN_TOKEN_KEY);
      localStorage.removeItem(ADMIN_LAST_SYNC_KEY);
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
  const [role, setRole] = useState<AdminRole>("viewer");
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [permissions, setPermissions] = useState<AdminPermissions>(
    DEFAULT_VIEWER_PERMISSIONS
  );

  const refreshSession = useCallback(async () => {
    const status = await checkAdminSession();
    setIsAuth(status.authenticated);
    setEmail(status.email ?? null);
    if (status.role) setRole(status.role);
    setIsSuperAdmin(Boolean(status.isSuperAdmin));
    if (status.permissions) setPermissions(status.permissions);
    return status;
  }, []);

  useEffect(() => {
    let cancelled = false;
    checkAdminSession().then((status) => {
      if (cancelled) return;
      setIsAuth(status.authenticated);
      setEmail(status.email ?? null);
      if (status.role) setRole(status.role);
      setIsSuperAdmin(Boolean(status.isSuperAdmin));
      if (status.permissions) setPermissions(status.permissions);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    isAuthenticated: isAuth,
    email,
    role,
    isSuperAdmin,
    permissions,
    refreshSession,
    logout: logoutAdmin,
  };
}
