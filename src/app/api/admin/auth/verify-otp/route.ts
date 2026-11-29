import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
  getConfiguredAdminEmail,
  isAuthorizedAdminEmail,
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
    const body = await req.json().catch(() => null);
    const rawEmail = typeof body?.email === "string" ? body.email.trim() : "";
    const normalizedEmail = rawEmail.toLowerCase();
    const rawToken = typeof body?.token === "string" ? body.token.trim() : "";
    const normalizedToken = rawToken.replace(/\s+/g, "");

    const configuredAdminEmail = getConfiguredAdminEmail();
    if (!configuredAdminEmail) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Configuration serveur incomplète : la variable d'environnement ADMIN_EMAIL n'est pas définie.",
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!normalizedEmail || !isAuthorizedAdminEmail(normalizedEmail)) {
      return NextResponse.json(
        {
          success: false,
          error: "Adresse e-mail administrateur non autorisée.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    if (!/^\d{6}$/.test(normalizedToken)) {
      return NextResponse.json(
        {
          success: false,
          error: "Veuillez saisir un code de vérification valide à 6 chiffres.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { supabase, applyCookies } = createRouteSupabaseClient(req);
    const { data, error } = await supabase.auth.verifyOtp({
      email: normalizedEmail,
      token: normalizedToken,
      type: "email",
    });

    if (error || !data.user?.email) {
      console.warn("Supabase verifyOtp failed:", error?.message);
      return applyCookies(
        NextResponse.json(
          {
            success: false,
            error: "Code OTP invalide ou expiré. Veuillez réessayer.",
          },
          { status: 401, headers: NO_STORE_HEADERS }
        )
      );
    }

    if (!isAuthorizedAdminEmail(data.user.email)) {
      await supabase.auth.signOut();
      const unauthorizedRes = NextResponse.json(
        {
          success: false,
          error: "Accès refusé : le compte vérifié ne correspond pas à l'administrateur autorisé.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
      unauthorizedRes.cookies.set("teflook_admin_auth", "", {
        path: "/",
        maxAge: 0,
      });
      return applyCookies(unauthorizedRes);
    }

    const response = NextResponse.json(
      {
        success: true,
        user: {
          id: data.user.id,
          email: data.user.email,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
    response.cookies.set("teflook_admin_auth", "", { path: "/", maxAge: 0 });
    return applyCookies(response);
  } catch (err) {
    console.error("POST /api/admin/auth/verify-otp exception:", err);
    return NextResponse.json(
      {
        success: false,
        error: "Erreur serveur lors de la vérification du code OTP.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
