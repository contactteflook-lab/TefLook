import { NextRequest, NextResponse } from "next/server";
import {
  clearLegacyAdminCookies,
  createRouteSupabaseClient,
  hasSupabaseAuthCookie,
  isAuthorizedAdminEmail,
} from "@/lib/admin-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET(req: NextRequest) {
  try {
    if (!hasSupabaseAuthCookie(req)) {
      const res = NextResponse.json(
        { authenticated: false },
        { status: 401, headers: NO_STORE_HEADERS }
      );
      clearLegacyAdminCookies(res);
      return res;
    }

    const { supabase, applyCookies } = createRouteSupabaseClient(req);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (!error && user?.email && isAuthorizedAdminEmail(user.email)) {
      return applyCookies(
        NextResponse.json(
          {
            authenticated: true,
            email: user.email,
          },
          { status: 200, headers: NO_STORE_HEADERS }
        )
      );
    }

    if (user?.email) {
      await supabase.auth.signOut();
      const res = NextResponse.json(
        {
          authenticated: false,
          error: "Adresse e-mail non autorisée pour la console admin.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
      clearLegacyAdminCookies(res);
      return applyCookies(res);
    }

    const res = NextResponse.json(
      { authenticated: false },
      { status: 401, headers: NO_STORE_HEADERS }
    );
    clearLegacyAdminCookies(res);
    return res;
  } catch (err) {
    console.error("GET /api/admin/auth/session exception:", err);
    const res = NextResponse.json(
      { authenticated: false },
      { status: 401, headers: NO_STORE_HEADERS }
    );
    clearLegacyAdminCookies(res);
    return res;
  }
}
