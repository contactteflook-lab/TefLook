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

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const rawEmail = typeof body?.email === "string" ? body.email.trim() : "";
    const normalizedEmail = rawEmail.toLowerCase();

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      return NextResponse.json(
        { success: false, error: "Veuillez saisir une adresse e-mail valide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const configuredAdminEmail = getConfiguredAdminEmail();
    if (!configuredAdminEmail) {
      console.error("POST /api/admin/auth/send-otp: ADMIN_EMAIL env variable is missing.");
      return NextResponse.json(
        {
          success: false,
          error:
            "Configuration serveur incomplète : la variable d'environnement ADMIN_EMAIL n'est pas définie.",
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!isAuthorizedAdminEmail(normalizedEmail)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Accès refusé. Cette adresse e-mail n'est pas autorisée à accéder à la console admin.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const { supabase, applyCookies } = createRouteSupabaseClient(req);
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: {
        shouldCreateUser: false,
      },
    });

    if (error) {
      console.error("Supabase signInWithOtp error:", error.message);
      const lowerMsg = error.message.toLowerCase();

      if (lowerMsg.includes("rate limit") || lowerMsg.includes("security purposes") || error.status === 429) {
        return applyCookies(
          NextResponse.json(
            {
              success: false,
              error:
                "Trop de demandes de code OTP. Veuillez patienter quelques instants avant de réessayer.",
            },
            { status: 429, headers: NO_STORE_HEADERS }
          )
        );
      }

      if (
        lowerMsg.includes("signups not allowed") ||
        lowerMsg.includes("user not found") ||
        lowerMsg.includes("not found")
      ) {
        return applyCookies(
          NextResponse.json(
            {
              success: false,
              error:
                "Aucun compte administrateur actif trouvé pour cet e-mail dans Supabase Auth.",
            },
            { status: 403, headers: NO_STORE_HEADERS }
          )
        );
      }

      return applyCookies(
        NextResponse.json(
          {
            success: false,
            error: "Impossible d'envoyer le code de vérification par e-mail.",
          },
          { status: 500, headers: NO_STORE_HEADERS }
        )
      );
    }

    return applyCookies(
      NextResponse.json(
        {
          success: true,
          email: normalizedEmail,
          message:
            "Un code de vérification à 6 chiffres vient d'être envoyé à votre adresse e-mail.",
        },
        { status: 200, headers: NO_STORE_HEADERS }
      )
    );
  } catch (err) {
    console.error("POST /api/admin/auth/send-otp exception:", err);
    return NextResponse.json(
      {
        success: false,
        error: "Erreur serveur lors de l'envoi du code OTP.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
