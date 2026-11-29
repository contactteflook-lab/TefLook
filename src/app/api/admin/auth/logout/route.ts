import { NextRequest, NextResponse } from "next/server";
import {
  clearLegacyAdminCookies,
  createRouteSupabaseClient,
  hasSupabaseAuthCookie,
} from "@/lib/admin-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export async function POST(req: NextRequest) {
  try {
    const response = NextResponse.json(
      { success: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    clearLegacyAdminCookies(response);

    if (hasSupabaseAuthCookie(req)) {
      const { supabase, applyCookies } = createRouteSupabaseClient(req);
      await supabase.auth.signOut();
      return applyCookies(response);
    }

    return response;
  } catch (err) {
    console.error("POST /api/admin/auth/logout exception:", err);
    const response = NextResponse.json(
      { success: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    clearLegacyAdminCookies(response);
    return response;
  }
}
