import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import {
  ANNOUNCEMENT_MAX_LINK_LENGTH,
  ANNOUNCEMENT_MAX_MESSAGES,
  ANNOUNCEMENT_MAX_TEXT_LENGTH,
  ANNOUNCEMENT_TABLE,
  isAnnouncementLink,
} from "@/lib/announcement";
import { publicBody, PublicRequestError } from "@/lib/public-request";

export const dynamic = "force-dynamic";

const publication = z.object({
  revision: z.number().int().min(0).max(2147483646),
  config: z.object({
    enabled: z.boolean(),
    messages: z.array(z.object({
      id: z.string().uuid(),
      text: z.string().trim().min(1).max(ANNOUNCEMENT_MAX_TEXT_LENGTH),
      href: z.string().trim().max(ANNOUNCEMENT_MAX_LINK_LENGTH).refine(isAnnouncementLink).default(""),
      visible: z.boolean(),
    })).max(ANNOUNCEMENT_MAX_MESSAGES).refine((messages) =>
      new Set(messages.map((message) => message.id)).size === messages.length
    ),
  }),
});

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function handle(request: NextRequest, write: boolean) {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) return auth.response;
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
    const table = createServiceRoleSupabaseClient().from(ANNOUNCEMENT_TABLE);
    if (!write) {
      const { data, error } = await table.select("revision, config").eq("id", true).single();
      if (error) throw error;
      return json(data);
    }

    const parsed = publication.safeParse(await publicBody(request, 320 * 1024, (body) => body.json()));
    if (!parsed.success) return json({ error: "Vérifiez le texte et le lien de chaque phrase." }, 400);

    const { revision, config } = parsed.data;
    const { data, error } = await table.update({ revision: revision + 1, config })
      .eq("id", true).eq("revision", revision).select("revision, config").maybeSingle();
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
