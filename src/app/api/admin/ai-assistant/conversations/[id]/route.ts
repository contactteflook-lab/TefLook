import { NextRequest } from "next/server";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import {
  UUID_PATTERN,
  chatJson,
  conversationNotFound,
  ownedChatMessages,
  ownedChatSessions,
  type SavedChatMessage,
} from "../../history";

type Context = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Context) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return conversationNotFound();

  const db = createServiceRoleSupabaseClient();
  const { data: conversation, error } = await ownedChatSessions(db, auth.userId)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Admin AI chat lookup failed:", error);
    return chatJson({ error: "Impossible d'ouvrir la conversation." }, 500);
  }
  if (!conversation) return conversationNotFound();

  const messages: SavedChatMessage[] = [];
  const pageSize = 200;
  let afterId = 0;
  while (true) {
    const { data: page, error: pageError } = await ownedChatMessages(db, auth.userId, conversation.id)
      .gt("id", afterId)
      .order("id")
      .limit(pageSize)
      .returns<SavedChatMessage[]>();

    if (pageError) {
      console.error("Admin AI chat messages lookup failed:", pageError);
      return chatJson({ error: "Impossible de charger les messages." }, 500);
    }

    messages.push(...page);
    if (page.length < pageSize) break;
    afterId = page[page.length - 1].id;
  }
  if (messages.length === 0) return conversationNotFound();

  return chatJson({ conversation, messages });
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return conversationNotFound();

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("admin_ai_chat_sessions")
    .delete()
    .eq("owner_id", auth.userId)
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Admin AI chat deletion failed:", error);
    return chatJson({ error: "Impossible de supprimer la conversation." }, 500);
  }
  if (!data) return conversationNotFound();

  return chatJson({ deleted: true });
}
