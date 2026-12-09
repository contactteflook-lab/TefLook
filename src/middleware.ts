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

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApiRoute = pathname.startsWith("/api/");
  const isAdminPage = pathname.startsWith(ADMIN_BASE_PATH);
  const isLoginPage = pathname === ADMIN_LOGIN_PATH;

  // This endpoint validates the bridge bearer token in its own route handler.
  if (pathname === "/api/ai-bridge/snapshot") {
    return NextResponse.next();
  }

  if (isApiRoute && isPublicApiRequest(pathname, req.method)) {
    return NextResponse.next();
  }

  if (!isApiRoute && !isAdminPage) {
    return NextResponse.next();
  }

  const { isAdmin, hasAnyUser, identity, resWithRefreshedCookies } =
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

    return resWithRefreshedCookies;
  }

  return resWithRefreshedCookies;
}

export const config = {
  matcher: [
    "/tl-k9x4m-control-7v2p",
    "/tl-k9x4m-control-7v2p/:path*",
    "/api/:path*",
  ],
};
