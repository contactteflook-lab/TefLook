import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export async function GET() {
  const { data, error } = await supabase.from("hero_configuration").select("config").single();
  const headers = { "Cache-Control": "no-store" };
  if (error) {
    console.error("Hero public configuration", error);
    return NextResponse.json({ error: "Bannière indisponible." }, { headers, status: 503 });
  }
  return NextResponse.json(data.config, { headers });
}
