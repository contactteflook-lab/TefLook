import { NextRequest, NextResponse } from "next/server";
import {
  clearLegacyAdminCookies,
  createRouteSupabaseClient,
  hasSupabaseAuthCookie,
  resolveAdminRoleAndPermissions,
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

    if (!error && user?.email && user?.id) {
      const identity = await resolveAdminRoleAndPermissions(user.id, user.email);
      if (identity?.authorized) {
        return applyCookies(
          NextResponse.json(
            {
              authenticated: true,
              email: user.email,
              userId: user.id,
              fullName: identity.fullName,
              role: identity.role,
              isSuperAdmin: identity.isSuperAdmin,
              permissions: identity.permissions,
              canUseModeSwitcher: identity.canUseModeSwitcher,
            },
            { status: 200, headers: NO_STORE_HEADERS }
          )
        );
      }

      await supabase.auth.signOut();
      const res = NextResponse.json(
        {
          authenticated: false,
          error: "Accès refusé : votre compte n'est pas autorisé ou a été suspendu.",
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
