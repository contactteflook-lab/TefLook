import { listPage, listPagination } from "@/lib/list-pagination";
import { limitPublicRequests, publicBody, publicError, PublicRequestError, requestLocale } from "@/lib/public-request";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { ADMIN_NEWSLETTER_PATH } from "@/lib/admin-config";
import { isDisposableEmail, normalizeEmail } from "@/lib/email-guard";
import {
  normalizeNewsletterSource,
  type NewsletterStatus,
  type NewsletterSubscriber,
} from "@/lib/community-submissions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const LIST_COLUMNS = "id,email,status,source,created_at";

function normalizeSubscriber(row: Record<string, unknown>): NewsletterSubscriber {
  return {
    id: String(row.id || row.email),
    email: String(row.email || "").trim().toLowerCase(),
    status: row.status === "unsubscribed" ? "unsubscribed" : "active",
    source: normalizeNewsletterSource(row.source),
    created_at: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
  };
}

function newsletterForbidden() {
  return NextResponse.json(
    { error: "Accès à la newsletter refusé." },
    { status: 403, headers: NO_STORE_HEADERS },
  );
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.newsletter.view) return newsletterForbidden();

  try {
    const supabase = createServiceRoleSupabaseClient();
    const pagination = listPagination(req.nextUrl.searchParams);
    const { data, error } = await supabase.from("newsletter_subscribers").select(LIST_COLUMNS)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(pagination.from, pagination.to);
    if (error) throw error;

    const { rows, headers } = listPage(data ?? [], pagination, NO_STORE_HEADERS);
    return NextResponse.json({ subscribers: rows.map(normalizeSubscriber) }, { headers });
  } catch (err) {
    console.error("GET /api/newsletter exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des inscrits.", subscribers: [] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const limited = limitPublicRequests(req, "newsletter", 12);
  if (limited) return limited;
  const locale = requestLocale(req);
  try {
    const body = await publicBody(req, 4 * 1024, (request) => request.json());
    const email = normalizeEmail(body?.email);
    if (!email) {
      return publicError(new PublicRequestError(400,
        "Veuillez entrer une adresse e-mail valide.", "يرجى إدخال عنوان بريد إلكتروني صالح.",
      ), locale);
    }
    if (isDisposableEmail(email)) {
      return publicError(new PublicRequestError(400,
        "Veuillez utiliser une adresse e-mail réelle et non temporaire.",
        "يرجى استخدام عنوان بريد إلكتروني حقيقي وغير مؤقت.",
      ), locale);
    }

    const source = body?.source ?? "footer";
    if (source !== "footer" && source !== "guide") {
      return publicError(new PublicRequestError(400,
        "Source d’inscription invalide.", "مصدر الاشتراك غير صالح.",
      ), locale);
    }

    const db = createServiceRoleSupabaseClient();
    const { error } = await db.rpc("subscribe_newsletter_email", { address: email, signup_source: source });
    if (error) throw new Error(`Newsletter RPC failed (${error.code || "unknown"})`);
    try {
      revalidatePath(ADMIN_NEWSLETTER_PATH);
    } catch {}
    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof PublicRequestError) return publicError(error, locale);
    console.error("POST /api/newsletter failed", error);
    return publicError(new PublicRequestError(500,
      "Impossible d’enregistrer votre inscription pour le moment.",
      "تعذّر تسجيل اشتراكك الآن. يرجى المحاولة لاحقاً.",
    ), locale);
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !(auth.permissions.newsletter.view && auth.permissions.newsletter.edit)) {
    return newsletterForbidden();
  }

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    const status = body?.status as NewsletterStatus;

    if (!id || (status !== "active" && status !== "unsubscribed")) {
      return NextResponse.json(
        { error: "id et status valide requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabase = createServiceRoleSupabaseClient();
    const { data, error } = await supabase
      .from("newsletter_subscribers")
      .update({ status })
      .eq("id", id)
      .select(LIST_COLUMNS)
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    try {
      revalidatePath(ADMIN_NEWSLETTER_PATH);
    } catch {}

    return NextResponse.json(
      { success: true, subscriber: normalizeSubscriber(data) },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour du statut." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !(auth.permissions.newsletter.view && auth.permissions.newsletter.delete)) {
    return newsletterForbidden();
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabase = createServiceRoleSupabaseClient();
    const { error } = await supabase
      .from("newsletter_subscribers")
      .delete()
      .eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    try {
      revalidatePath(ADMIN_NEWSLETTER_PATH);
    } catch {}

    return NextResponse.json({ success: true, id }, { headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "Erreur lors de la suppression." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

