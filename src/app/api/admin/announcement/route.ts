import { NextResponse, type NextRequest } from "next/server";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import {
  ANNOUNCEMENT_MAX_LINK_LENGTH,
  ANNOUNCEMENT_MAX_MESSAGES,
  ANNOUNCEMENT_MAX_TEXT_LENGTH,
  ANNOUNCEMENT_TABLE,
  announcementColumns,
  isAnnouncementLink,
} from "@/lib/announcement";
import { publicBody, PublicRequestError } from "@/lib/public-request";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function handle(request: NextRequest, write: boolean) {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const permissions = auth.permissions.whatsapp_support;
  if (!auth.isSuperAdmin && (!permissions.view || (write && !permissions.edit))) {
    return json({ error: "Accès refusé." }, 403);
  }

  if (write) {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host") ?? request.nextUrl.host;
    if ((origin && origin !== request.nextUrl.protocol + "//" + host) ||
        request.headers.get("sec-fetch-site") === "cross-site") {
      return json({ error: "Origine invalide." }, 403);
    }
  }

  try {
    const placement = request.nextUrl.searchParams.get("placement");
    const columns = announcementColumns(placement);
    const table = createServiceRoleSupabaseClient().from(ANNOUNCEMENT_TABLE);
    if (!write) {
      const { data, error } = await table.select(columns.selection).eq("id", true).single();
      if (error) throw error;
      return json(data);
    }

    const body = await publicBody(request, 320 * 1024, (body) => body.json());
    const { z } = await import("zod");
    const translation = z.object({
      text: z.string().trim().max(ANNOUNCEMENT_MAX_TEXT_LENGTH),
      href: z.string().trim().max(ANNOUNCEMENT_MAX_LINK_LENGTH).refine(isAnnouncementLink).default(""),
    });

    const publication = z.object({
      revision: z.number().int().min(0).max(2147483646),
      config: z.object({
        enabled: z.boolean(),
        messages: z.array(translation.extend({
          id: z.string().uuid(),
          visible: z.boolean(),
          ar: translation.partial().optional(),
        })).max(ANNOUNCEMENT_MAX_MESSAGES).refine((messages) =>
          new Set(messages.map((message) => message.id)).size === messages.length
        ),
      }),
    });
    const parsed = publication.safeParse(body);
    if (!parsed.success || parsed.data.config.messages.some((message) =>
      !message.text && (placement !== "product" || !message.ar?.text)
    )) return json({ error: "Vérifiez le texte et le lien de chaque phrase." }, 400);

    const { revision, config } = parsed.data;
    const { data, error } = await table.update({ [columns.revision]: revision + 1, [columns.config]: config })
      .eq("id", true).eq(columns.revision, revision).select(columns.selection).maybeSingle();
    if (error) throw error;
    if (!data) {
      return json({ error: "La barre a été modifiée. Rechargez la version publiée avant de réessayer." }, 409);
    }
    return json(data);
  } catch (error) {
    if (error instanceof PublicRequestError) return json({ error: error.fr }, error.status);
    console.error("[/api/admin/announcement] Configuration indisponible", error);
    return json({ error: "Barre d’annonce indisponible. Vérifiez la migration Supabase." }, 503);
  }
}

export function GET(request: NextRequest) {
  return handle(request, false);
}

export function POST(request: NextRequest) {
  return handle(request, true);
}
