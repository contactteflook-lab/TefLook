import { NextResponse, type NextRequest } from "next/server";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { ANNOUNCEMENT_TABLE, announcementColumns, type AnnouncementPublication } from "@/lib/announcement";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const placement = request.nextUrl.searchParams.get("placement");
    const columns = announcementColumns(placement);
    const { data, error } = await createServiceRoleSupabaseClient().from(ANNOUNCEMENT_TABLE)
      .select(columns.selection).eq("id", true).single<AnnouncementPublication>();
    if (error) throw error;

    const { config: { enabled, messages }, revision } = data;
    return NextResponse.json({
      configured: placement !== "product" || revision > 0,
      messages: enabled
        ? messages.filter((message) => message.visible).map(({ id, text, href, ar }) => ({
          id,
          text,
          href,
          ...(ar ? { ar } : {}),
        }))
        : [],
    }, { headers });
  } catch (error) {
    console.error("[GET /api/announcement] Lecture impossible", error);
    return NextResponse.json({ error: "Barre d’annonce indisponible." }, { status: 503, headers });
  }
}
