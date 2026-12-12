import { NextRequest } from "next/server";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { CHAT_PAGE_SIZE, chatJson, ownedChatSessions } from "../history";

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const offset = Number(req.nextUrl.searchParams.get("offset") ?? "0");
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2_147_483_647 - CHAT_PAGE_SIZE) {
    return chatJson({ error: "Page d'historique invalide." }, 400);
  }

  const db = createServiceRoleSupabaseClient();
  const { data, error } = await ownedChatSessions(db, auth.userId)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + CHAT_PAGE_SIZE);

  if (error) {
    console.error("Admin AI chat list failed:", error);
    return chatJson({ error: "Impossible de charger l'historique." }, 500);
  }

  return chatJson({
    conversations: data.slice(0, CHAT_PAGE_SIZE),
    nextOffset: data.length > CHAT_PAGE_SIZE ? offset + CHAT_PAGE_SIZE : null,
  });
}
