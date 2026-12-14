import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";

export const runtime = "nodejs";

async function updateRegistration(req: NextRequest, remove: boolean) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!token || token.length > 4096 || /\s/.test(token)) {
    return NextResponse.json({ error: "Jeton FCM invalide." }, { status: 400 });
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return NextResponse.json({ error: "Stockage FCM indisponible." }, { status: 503 });
  }

  const table = createServiceRoleSupabaseClient().from("admin_fcm_tokens");
  const { error } = remove
    ? await table.delete().eq("user_id", auth.userId).eq("token", token)
    : await table.upsert({
        token,
        user_id: auth.userId,
        user_email: auth.email,
        platform: "android",
        updated_at: new Date().toISOString(),
      }, { onConflict: "token" });

  if (error) {
    console.error("Admin FCM registration failed", { method: req.method, code: error.code });
    return NextResponse.json({ error: "Échec de la mise à jour du jeton FCM." }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

export async function POST(req: NextRequest) {
  return updateRegistration(req, false);
}

export async function DELETE(req: NextRequest) {
  return updateRegistration(req, true);
}
