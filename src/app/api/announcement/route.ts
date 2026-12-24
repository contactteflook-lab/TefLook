import { NextResponse } from "next/server";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { ANNOUNCEMENT_TABLE, type AnnouncementConfig } from "@/lib/announcement";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const { data, error } = await createServiceRoleSupabaseClient().from(ANNOUNCEMENT_TABLE)
      .select("config").eq("id", true).single();
    if (error) throw error;

    const { enabled, messages } = data.config as AnnouncementConfig;
    return NextResponse.json({
      messages: enabled
        ? messages.filter((message) => message.visible).map(({ id, text, href }) => ({ id, text, href }))
        : [],
    }, { headers });
  } catch (error) {
    console.error("[GET /api/announcement] Lecture impossible", error);
    return NextResponse.json({ error: "Barre d’annonce indisponible." }, { status: 503, headers });
  }
}
