import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export const CHAT_PAGE_SIZE = 50;
export const CHAT_QUESTION_LIMIT = 8000;
export const CHAT_SESSION_FIELDS = "id, title, preview, created_at, updated_at";
export const CHAT_MESSAGE_FIELDS = "id, role, content, created_at";
export const UUID_PATTERN = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export interface ChatSession {
  id: string;
  title: string;
  preview: string;
  created_at: string;
  updated_at: string;
}

export interface SavedChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export function chatJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: NO_STORE_HEADERS });
}

export function ownedChatSessions(
  db: ReturnType<typeof createServiceRoleSupabaseClient>,
  ownerId: string
) {
  return db.from("admin_ai_chat_sessions").select(CHAT_SESSION_FIELDS).eq("owner_id", ownerId);
}

export function ownedChatMessages(
  db: ReturnType<typeof createServiceRoleSupabaseClient>,
  ownerId: string,
  sessionId: string
) {
  return db
    .from("admin_ai_chat_messages")
    .select(`${CHAT_MESSAGE_FIELDS}, admin_ai_chat_sessions!inner()`)
    .eq("session_id", sessionId)
    .eq("admin_ai_chat_sessions.owner_id", ownerId);
}

export function conversationNotFound() {
  return chatJson({ error: "Conversation introuvable." }, 404);
}
