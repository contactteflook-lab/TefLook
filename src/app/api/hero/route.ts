import { NextResponse } from "next/server";
import { HERO_CONFIGURATION_ID, HERO_CONFIGURATION_TABLE } from "@/lib/hero";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  const { data, error } = await supabase.from(HERO_CONFIGURATION_TABLE).select("config")
    .eq("id", HERO_CONFIGURATION_ID).single();
  const headers = { "Cache-Control": "no-store" };
  if (error) {
    const migrationIssue = ["42P01", "PGRST205", "PGRST116"].includes(error.code);
    console.error("[GET /api/hero] Lecture de la configuration Hero impossible", {
      table: `public.${HERO_CONFIGURATION_TABLE}`,
      id: HERO_CONFIGURATION_ID,
      code: error.code,
      message: error.message,
      ...(migrationIssue && {
        hint: "Vérifier la migration Supabase 20261223000000_hero_media.sql et la ligne id=true.",
      }),
    });
    return NextResponse.json({ error: "Bannière indisponible." }, { headers, status: 503 });
  }
  return NextResponse.json(data.config, { headers });
}
