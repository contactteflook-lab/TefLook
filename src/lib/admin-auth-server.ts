import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_BASE_PATH, ADMIN_LOGIN_PATH } from "@/lib/admin-config";
import {
  type AdminPermissions,
  type AdminRole,
  FULL_ADMIN_PERMISSIONS,
  normalizePermissions,
} from "@/lib/admin-rbac";
import type { Database } from "@/types/database.types";

export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://ivyavsllykqiimnkteon.supabase.co";

export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

const PRIMARY_SUPER_ADMIN_EMAIL = "akmahdi085@gmail.com";

interface PendingCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

export interface ResolvedAdminIdentity {
  authorized: boolean;
  isSuperAdmin: boolean;
  role: AdminRole;
  fullName: string;
  permissions: AdminPermissions;
  canUseModeSwitcher: boolean;
}

export function getConfiguredAdminEmail(): string | null {
  const raw = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return raw && raw.length > 0 ? raw : PRIMARY_SUPER_ADMIN_EMAIL;
}

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const configured = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return (
    normalized === PRIMARY_SUPER_ADMIN_EMAIL ||
    (Boolean(configured) && normalized === configured)
  );
}

// Kept for backward-compatible imports
export function isAuthorizedAdminEmail(
  email: string | null | undefined
): boolean {
  return isSuperAdminEmail(email);
}

export function createServiceRoleSupabaseClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for privileged Supabase access.");
  return createClient(SUPABASE_URL, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function resolveAdminRoleAndPermissions(
  userId: string,
  email: string
): Promise<ResolvedAdminIdentity | null> {
  if (isSuperAdminEmail(email)) {
    return {
      authorized: true,
      isSuperAdmin: true,
      role: "admin",
      fullName: "Admin TefLook",
      permissions: FULL_ADMIN_PERMISSIONS,
      canUseModeSwitcher: true,
    };
  }

  try {
    const supabaseAdmin = createServiceRoleSupabaseClient();
    let res = await supabaseAdmin
      .from("admin_staff_roles")
      .select("id, user_id, email, full_name, role, permissions, is_active, can_use_mode_switcher")
      .eq("user_id", userId)
      .maybeSingle();

    if (
      res.error &&
      (res.error.code === "42703" ||
        res.error.code === "PGRST204" ||
        (res.error.message || "").toLowerCase().includes("can_use_mode_switcher"))
    ) {
      res = (await supabaseAdmin
        .from("admin_staff_roles")
        .select("id, user_id, email, full_name, role, permissions, is_active")
        .eq("user_id", userId)
        .maybeSingle()) as typeof res;
    }

    const staffRow = res.data;
    if (res.error || !staffRow || !staffRow.is_active) {
      return null;
    }

    const staffRole: AdminRole =
      staffRow.role === "admin"
        ? "admin"
        : staffRow.role === "manager"
          ? "manager"
          : "viewer";

    return {
      authorized: true,
      isSuperAdmin: staffRole === "admin",
      role: staffRole,
      fullName: staffRow.full_name || email,
      permissions: normalizePermissions(staffRow.permissions, staffRole),
      canUseModeSwitcher:
        staffRole === "admin" || Boolean(staffRow.can_use_mode_switcher),
    };
  } catch (err) {
    console.error("resolveAdminRoleAndPermissions error:", err);
    return null;
  }
}

export function isValidAdminRedirectPath(
  path: string | null | undefined
): string {
  if (!path || typeof path !== "string") return ADMIN_BASE_PATH;
  const trimmed = path.trim();
  if (
    trimmed.startsWith(ADMIN_BASE_PATH) &&
    !trimmed.startsWith("//") &&
    trimmed !== ADMIN_LOGIN_PATH
  ) {
    return trimmed;
  }
  return ADMIN_BASE_PATH;
}

/**
 * Returns true ONLY for public storefront endpoints.
 */
export function isPublicApiRequest(pathname: string, method: string, params: URLSearchParams): boolean {
  const upperMethod = method.toUpperCase();

  // These integration endpoints validate their own signatures or bearer token.
  if (pathname === "/api/webhooks/whatsapp" && ["GET", "POST"].includes(upperMethod)) return true;
  if (pathname === "/api/cron/whatsapp-followups" && upperMethod === "GET") return true;
  if (/^\/api\/orders\/[^/]+\/whatsapp-image$/.test(pathname) && ["GET", "HEAD"].includes(upperMethod)) return true;

  // Public storefront catalog read
  if (pathname === "/api/search" && ["GET", "HEAD"].includes(upperMethod)) return true;
  if (["/api/products", "/api/search/trends", "/api/bundles"].includes(pathname) && upperMethod === "GET") {
    return true;
  }
  if (pathname === "/api/categories" && upperMethod === "GET") {
    return !params.has("fresh") && !params.has("syncDefaults");
  }
  if (pathname === "/api/upsells" && upperMethod === "GET") {
    return !params.has("includeInactive");
  }

  // COD confirmation verifies the signed checkout session in its handler.
  if (["/api/orders", "/api/orders/confirm"].includes(pathname) && upperMethod === "POST") {
    return true;
  }

  if (pathname === "/api/orders/confirm" && upperMethod === "PATCH") return true;

  // Public storefront dynamic checkout fields read
  if (pathname === "/api/checkout-fields" && upperMethod === "GET") {
    return true;
  }

  // Public storefront WhatsApp & Instagram settings read
  if (pathname === "/api/settings" && upperMethod === "GET") {
    return true;
  }
  if (["/api/announcement", "/api/product-content"].includes(pathname) && ["GET", "HEAD"].includes(upperMethod)) {
    return true;
  }

  // Public storefront reviews read & customer submission
  if (
    pathname === "/api/reviews" &&
    (upperMethod === "GET" || upperMethod === "POST")
  ) {
    return true;
  }

  // Public customer review self-edit (the handler verifies the edit token and deadline).
  if (
    pathname.startsWith("/api/reviews/") &&
    (upperMethod === "PATCH" || upperMethod === "PUT")
  ) {
    return true;
  }

  // Public storefront contact form & newsletter signup
  if (pathname === "/api/contact" && upperMethod === "POST") {
    return true;
  }
  if (pathname === "/api/newsletter" && upperMethod === "POST") {
    return true;
  }

  // Public storefront analytics beacon
  if (pathname === "/api/analytics/track" && upperMethod === "POST") {
    return true;
  }

  // Public storefront FAQs read
  if (pathname === "/api/faqs" && upperMethod === "GET") {
    return true;
  }

  // Public storefront coupon validation
  if (pathname === "/api/coupons/validate" && upperMethod === "POST") {
    return true;
  }

  // Vercel nightly cron endpoint (self-authenticates via CRON_SECRET or admin session inside route handler)
  if (pathname === "/api/research/cron" && upperMethod === "GET") {
    return true;
  }

  return false;
}

export function createMiddlewareSupabaseClient(
  req: NextRequest,
  res: NextResponse
) {
  return createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return req.cookies.getAll();
      },
      setAll(cookiesToSet: PendingCookie[]) {
        for (const { name, value } of cookiesToSet) {
          req.cookies.set(name, value);
        }
        for (const { name, value, options } of cookiesToSet) {
          res.cookies.set(name, value, options);
        }
      },
    },
  });
}

export function createRouteSupabaseClient(req: NextRequest) {
  const pendingCookies: PendingCookie[] = [];

  const supabase = createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return req.cookies.getAll();
      },
      setAll(cookiesToSet: PendingCookie[]) {
        pendingCookies.push(...cookiesToSet);
      },
    },
  });

  const applyCookies = (response: NextResponse) => {
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    return response;
  };

  return { supabase, applyCookies };
}

export function copyResponseCookies(from: NextResponse, to: NextResponse) {
  for (const cookie of from.cookies.getAll()) {
    to.cookies.set(cookie);
  }
}

export function hasSupabaseAuthCookie(req: NextRequest): boolean {
  return req.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"));
}

export function clearLegacyAdminCookies(response: NextResponse): void {
  response.cookies.set("teflook_admin_session", "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set("teflook_admin_auth", "", { path: "/", maxAge: 0 });
}

export async function verifyAdminRequestSession(req: NextRequest): Promise<{
  isAdmin: boolean;
  hasAnyUser: boolean;
  email: string | null;
  userId?: string;
  identity: ResolvedAdminIdentity | null;
  resWithRefreshedCookies: NextResponse;
}> {
  const res = NextResponse.next({
    request: {
      headers: req.headers,
    },
  });

  clearLegacyAdminCookies(res);

  if (!hasSupabaseAuthCookie(req)) {
    return {
      isAdmin: false,
      hasAnyUser: false,
      email: null,
      identity: null,
      resWithRefreshedCookies: res,
    };
  }

  const supabase = createMiddlewareSupabaseClient(req, res);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  const hasValidUser = Boolean(!error && user?.email && user?.id);
  if (!hasValidUser || !user?.email || !user?.id) {
    return {
      isAdmin: false,
      hasAnyUser: false,
      email: null,
      identity: null,
      resWithRefreshedCookies: res,
    };
  }

  const identity = await resolveAdminRoleAndPermissions(user.id, user.email);
  const isAdmin = Boolean(identity?.authorized);

  if (!isAdmin) {
    await supabase.auth.signOut();
  }

  return {
    isAdmin,
    hasAnyUser: true,
    email: user.email,
    userId: user.id,
    identity,
    resWithRefreshedCookies: res,
  };
}

export async function requireAdminApiAuth(
  req: NextRequest
): Promise<
  | {
      authorized: true;
      email: string;
      userId: string;
      isSuperAdmin: boolean;
      role: AdminRole;
      fullName: string;
      permissions: AdminPermissions;
    }
  | { authorized: false; response: NextResponse }
> {
  if (!hasSupabaseAuthCookie(req)) {
    const res = NextResponse.json(
      {
        error: "Authentification administrateur requise.",
        redirectTo: ADMIN_LOGIN_PATH,
      },
      { status: 401 }
    );
    clearLegacyAdminCookies(res);
    return { authorized: false, response: res };
  }

  const { supabase, applyCookies } = createRouteSupabaseClient(req);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (!error && user?.email && user?.id) {
    const identity = await resolveAdminRoleAndPermissions(user.id, user.email);
    if (identity?.authorized) {
      return {
        authorized: true,
        email: user.email,
        userId: user.id,
        isSuperAdmin: identity.isSuperAdmin,
        role: identity.role,
        fullName: identity.fullName,
        permissions: identity.permissions,
      };
    }

    await supabase.auth.signOut();
    const res = NextResponse.json(
      {
        error: "Accès refusé : compte non autorisé ou suspendu.",
        redirectTo: ADMIN_LOGIN_PATH,
      },
      { status: 403 }
    );
    clearLegacyAdminCookies(res);
    return { authorized: false, response: applyCookies(res) };
  }

  const res = NextResponse.json(
    {
      error: "Authentification administrateur requise.",
      redirectTo: ADMIN_LOGIN_PATH,
    },
    { status: 401 }
  );
  clearLegacyAdminCookies(res);
  return { authorized: false, response: res };
}
