import { NextRequest, NextResponse } from "next/server";
import { ADMIN_BASE_PATH, ADMIN_LOGIN_PATH } from "@/lib/admin-config";
import {
  copyResponseCookies,
  createMiddlewareSupabaseClient,
  isAuthorizedAdminEmail,
  isPublicApiRequest,
} from "@/lib/admin-auth-server";

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApiRoute = pathname.startsWith("/api/");
  const isAdminPage = pathname.startsWith(ADMIN_BASE_PATH);
  const isLoginPage = pathname === ADMIN_LOGIN_PATH;

  if (isApiRoute && isPublicApiRequest(pathname, req.method)) {
    return NextResponse.next();
  }

  if (!isApiRoute && !isAdminPage) {
    return NextResponse.next();
  }

  const res = NextResponse.next({
    request: {
      headers: req.headers,
    },
  });

  const supabase = createMiddlewareSupabaseClient(req, res);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  const hasValidUser = Boolean(!error && user?.email);
  const isAdmin = hasValidUser && isAuthorizedAdminEmail(user?.email);

  if (isLoginPage) {
    if (isAdmin) {
      const dashboardUrl = new URL(ADMIN_BASE_PATH, req.url);
      const redirectRes = NextResponse.redirect(dashboardUrl);
      copyResponseCookies(res, redirectRes);
      return redirectRes;
    }

    if (hasValidUser && !isAdmin) {
      await supabase.auth.signOut();
      res.cookies.set("teflook_admin_auth", "", { path: "/", maxAge: 0 });
    }

    return res;
  }

  if (isAdminPage) {
    if (!isAdmin) {
      if (hasValidUser) {
        await supabase.auth.signOut();
      }
      const loginUrl = new URL(ADMIN_LOGIN_PATH, req.url);
      if (pathname !== ADMIN_BASE_PATH) {
        loginUrl.searchParams.set("next", `${pathname}${search}`);
      }
      if (hasValidUser && !isAdmin) {
        loginUrl.searchParams.set("reason", "unauthorized_email");
      }

      const redirectRes = NextResponse.redirect(loginUrl);
      redirectRes.cookies.set("teflook_admin_auth", "", { path: "/", maxAge: 0 });
      copyResponseCookies(res, redirectRes);
      return redirectRes;
    }

    return res;
  }

  // Protected API routes
  if (isApiRoute) {
    if (!isAdmin) {
      if (hasValidUser) {
        await supabase.auth.signOut();
      }

      const isBrowserNavigation =
        req.method === "GET" &&
        (req.headers.get("sec-fetch-dest") === "document" ||
          req.headers.get("accept")?.includes("text/html"));

      if (isBrowserNavigation) {
        const loginUrl = new URL(ADMIN_LOGIN_PATH, req.url);
        if (hasValidUser && !isAdmin) {
          loginUrl.searchParams.set("reason", "unauthorized_email");
        }
        const redirectRes = NextResponse.redirect(loginUrl);
        redirectRes.cookies.set("teflook_admin_auth", "", { path: "/", maxAge: 0 });
        copyResponseCookies(res, redirectRes);
        return redirectRes;
      }

      const unauthorizedRes = NextResponse.json(
        {
          error: hasValidUser
            ? "Accès refusé : adresse e-mail non autorisée."
            : "Authentification administrateur requise.",
          redirectTo: ADMIN_LOGIN_PATH,
        },
        { status: hasValidUser ? 403 : 401 }
      );
      unauthorizedRes.cookies.set("teflook_admin_auth", "", {
        path: "/",
        maxAge: 0,
      });
      copyResponseCookies(res, unauthorizedRes);
      return unauthorizedRes;
    }

    return res;
  }

  return res;
}

export const config = {
  matcher: [
    "/tl-k9x4m-control-7v2p",
    "/tl-k9x4m-control-7v2p/:path*",
    "/api/:path*",
  ],
};
