import { NextRequest, NextResponse } from "next/server";
import { ADMIN_BASE_PATH, ADMIN_LOGIN_PATH } from "@/lib/admin-config";
import {
  canAccessAdminPath,
  getFirstPermittedAdminPath,
} from "@/lib/admin-rbac";
import {
  clearLegacyAdminCookies,
  copyResponseCookies,
  getConfiguredAdminEmail,
  isPublicApiRequest,
  verifyAdminRequestSession,
} from "@/lib/admin-auth-server";
import { checkoutDevice, enforceCountry } from "@/lib/checkout-security";

async function markAdminRead(
  response: NextResponse,
  userId: string,
  identity: { permissions: object; isSuperAdmin: boolean; role: string }
) {
  const policy = JSON.stringify([userId, identity.role, identity.isSuperAdmin, identity.permissions]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(policy));
  const cacheOwner = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  response.headers.set("X-Teflook-Admin-Cache-User", cacheOwner);
  response.headers.set("Cache-Control", "private, no-store");
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApiRoute = pathname.startsWith("/api/");
  const isAdminPage = pathname === ADMIN_BASE_PATH || pathname.startsWith(`${ADMIN_BASE_PATH}/`);
  const isLoginPage = pathname === ADMIN_LOGIN_PATH;
  const publicApi = isApiRoute && isPublicApiRequest(pathname, req.method, req.nextUrl.searchParams);
  const checkoutFields = pathname === "/api/checkout-fields" && req.method === "GET";
  const checkoutPost = req.method === "POST" && ["/api/orders", "/api/coupons/validate"].includes(pathname);

  const restricted = await enforceCountry(req, publicApi);
  if (restricted) return checkoutPost || checkoutFields ? checkoutDevice(req).setCookie(restricted) : restricted;

  // These handlers validate their own credentials.
  if (pathname === "/api/ai-bridge/snapshot" || pathname === "/api/admin/hunter/extension-import" ||
    pathname === "/api/admin/hunter/extension-queue" || pathname === "/api/market-lab/instagram" ||
    pathname === "/api/market-lab/cron") {
    return NextResponse.next();
  }

  if (publicApi) {
    const response = NextResponse.next();
    if (checkoutFields || (pathname === "/api/coupons/validate" && checkoutPost)) {
      return checkoutDevice(req).setCookie(response);
    }
    return response;
  }

  if (!isApiRoute && !isAdminPage) {
    return NextResponse.next();
  }

  const { isAdmin, hasAnyUser, userId, identity, resWithRefreshedCookies } =
    await verifyAdminRequestSession(req);

  if (isLoginPage) {
    if (isAdmin && identity) {
      const target = getFirstPermittedAdminPath(
        identity.permissions,
        identity.isSuperAdmin
      );
      const dashboardUrl = new URL(target, req.url);
      const redirectRes = NextResponse.redirect(dashboardUrl);
      copyResponseCookies(resWithRefreshedCookies, redirectRes);
      return redirectRes;
    }

    if (hasAnyUser && !isAdmin) {
      clearLegacyAdminCookies(resWithRefreshedCookies);
    }

    return resWithRefreshedCookies;
  }

  if (isAdminPage) {
    if (!isAdmin || !identity) {
      const loginUrl = new URL(ADMIN_LOGIN_PATH, req.url);
      if (pathname !== ADMIN_BASE_PATH) {
        loginUrl.searchParams.set("next", `${pathname}${search}`);
      }
      if (hasAnyUser && !isAdmin) {
        loginUrl.searchParams.set(
          "reason",
          getConfiguredAdminEmail()
            ? "unauthorized_email"
            : "missing_admin_email"
        );
      }

      const redirectRes = NextResponse.redirect(loginUrl);
      clearLegacyAdminCookies(redirectRes);
      copyResponseCookies(resWithRefreshedCookies, redirectRes);
      return redirectRes;
    }

    if (!canAccessAdminPath(pathname, identity.permissions, identity.isSuperAdmin)) {
      const fallbackPath = getFirstPermittedAdminPath(
        identity.permissions,
        identity.isSuperAdmin
      );
      if (fallbackPath !== pathname) {
        const redirectRes = NextResponse.redirect(new URL(fallbackPath, req.url));
        copyResponseCookies(resWithRefreshedCookies, redirectRes);
        return redirectRes;
      }
    }

    if (userId && req.method === "GET") await markAdminRead(resWithRefreshedCookies, userId, identity);
    return resWithRefreshedCookies;
  }

  // Protected API routes
  if (isApiRoute) {
    if (!isAdmin) {
      const isBrowserNavigation =
        req.method === "GET" &&
        (req.headers.get("sec-fetch-dest") === "document" ||
          req.headers.get("accept")?.includes("text/html"));

      if (isBrowserNavigation) {
        const loginUrl = new URL(ADMIN_LOGIN_PATH, req.url);
        if (hasAnyUser && !isAdmin) {
          loginUrl.searchParams.set(
            "reason",
            getConfiguredAdminEmail()
              ? "unauthorized_email"
              : "missing_admin_email"
          );
        }
        const redirectRes = NextResponse.redirect(loginUrl);
        clearLegacyAdminCookies(redirectRes);
        copyResponseCookies(resWithRefreshedCookies, redirectRes);
        return redirectRes;
      }

      const unauthorizedRes = NextResponse.json(
        {
          error: hasAnyUser
            ? "Accès refusé : adresse e-mail non autorisée."
            : "Authentification administrateur requise.",
          redirectTo: ADMIN_LOGIN_PATH,
        },
        { status: hasAnyUser ? 403 : 401 }
      );
      clearLegacyAdminCookies(unauthorizedRes);
      copyResponseCookies(resWithRefreshedCookies, unauthorizedRes);
      return unauthorizedRes;
    }

    if (userId && identity && req.method === "GET") {
      await markAdminRead(resWithRefreshedCookies, userId, identity);
    }
    return resWithRefreshedCookies;
  }

  return resWithRefreshedCookies;
}

export const config = {
  matcher: [
    "/((?!_next/|images/|uploads/|sounds/(?:order-cha-ching|notification-soft)\\.wav$|robots\\.txt$|sitemap\\.xml$|llms\\.txt$).*)",
  ],
};
