import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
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
    const { supabase, applyCookies } = createRouteSupabaseClient(req);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user?.email) {
      return applyCookies(
        NextResponse.json(
          { authenticated: false },
          { status: 401, headers: NO_STORE_HEADERS }
        )
      );
    }

    if (!isAuthorizedAdminEmail(user.email)) {
      await supabase.auth.signOut();
      const res = NextResponse.json(
        {
          authenticated: false,
          error: "Adresse e-mail non autorisée pour la console admin.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
      res.cookies.set("teflook_admin_auth", "", { path: "/", maxAge: 0 });
      return applyCookies(res);
    }

    return applyCookies(
      NextResponse.json(
        {
          authenticated: true,
          email: user.email,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      )
    );
  } catch (err) {
    console.error("GET /api/admin/auth/session exception:", err);
    return NextResponse.json(
      { authenticated: false },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
}
