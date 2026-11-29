import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_BASE_PATH, ADMIN_LOGIN_PATH } from "@/lib/admin-config";
import type { Database } from "@/types/database.types";

export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://zvqcsxwwkgypvqfewbtn.supabase.co";

export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

interface PendingCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

export function getConfiguredAdminEmail(): string | null {
  const raw = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return raw && raw.length > 0 ? raw : null;
}

export function isAuthorizedAdminEmail(
  email: string | null | undefined
): boolean {
  const adminEmail = getConfiguredAdminEmail();
  if (!adminEmail || !email) return false;
  return email.trim().toLowerCase() === adminEmail;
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
 * Returns true ONLY for public storefront endpoints and the admin login page itself.
 */
export function isPublicApiRequest(pathname: string, method: string): boolean {
  const upperMethod = method.toUpperCase();

  // Public storefront catalog read
  if (pathname === "/api/products" && upperMethod === "GET") {
    return true;
  }

  // Public storefront COD checkout order creation
  if (pathname === "/api/orders" && upperMethod === "POST") {
    return true;
  }

  // Public storefront dynamic checkout fields read
  if (pathname === "/api/checkout-fields" && upperMethod === "GET") {
    return true;
  }

  // Public storefront WhatsApp & Instagram settings read
  if (pathname === "/api/settings" && upperMethod === "GET") {
    return true;
  }

  // Public storefront reviews read & customer submission
  if (
    pathname === "/api/reviews" &&
    (upperMethod === "GET" || upperMethod === "POST")
  ) {
    return true;
  }

  // Public 30s customer review self-edit (secured by HMAC editToken inside route handler)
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
  // Clear any leftover custom OTP session cookies from the old system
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
  resWithRefreshedCookies: NextResponse;
}> {
  const res = NextResponse.next({
    request: {
      headers: req.headers,
    },
  });

  // Clear any old OTP cookies on every admin request
  clearLegacyAdminCookies(res);

  if (!hasSupabaseAuthCookie(req)) {
    return {
      isAdmin: false,
      hasAnyUser: false,
      email: null,
      resWithRefreshedCookies: res,
    };
  }

  const supabase = createMiddlewareSupabaseClient(req, res);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  const hasValidUser = Boolean(!error && user?.email);
  const isAdmin = hasValidUser && isAuthorizedAdminEmail(user?.email);

  if (hasValidUser && !isAdmin) {
    // Sign out non-admin Supabase users immediately
    await supabase.auth.signOut();
  }

  return {
    isAdmin,
    hasAnyUser: hasValidUser,
    email: user?.email ?? null,
    resWithRefreshedCookies: res,
  };
}

export async function requireAdminApiAuth(
  req: NextRequest
): Promise<
  | { authorized: true; email: string }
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

  if (!error && user?.email && isAuthorizedAdminEmail(user.email)) {
    return { authorized: true, email: user.email };
  }

  if (user?.email) {
    await supabase.auth.signOut();
    const res = NextResponse.json(
      {
        error: "Accès refusé : adresse e-mail non autorisée.",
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
