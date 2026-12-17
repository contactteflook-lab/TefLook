"use server";

import { z } from "zod";
import { resolveAdminRoleAndPermissions } from "@/lib/admin-auth-server";
import { createClient } from "@/lib/supabaseServer";
import { checkDb, whatsappDb } from "@/lib/whatsapp-server";

const idsSchema = z.array(z.string().uuid()).min(1).max(100);
const pageSize = 500;

export async function readListMemberships(conversationIds: string[]) {
  const ids = idsSchema.safeParse(conversationIds);
  if (!ids.success) return { error: "Requête invalide." };
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    const identity = !error && user?.email ? await resolveAdminRoleAndPermissions(user.id, user.email) : null;
    if (!identity?.authorized || (!identity.isSuperAdmin && !identity.permissions.whatsapp_support.view)) {
      return { error: "Permission insuffisante." };
    }

    const db = whatsappDb();
    const memberships: Record<string, string[]> = Object.fromEntries(ids.data.map((id) => [id, []]));
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await db.from("whatsapp_conversation_lists")
        .select("conversation_id,list_id")
        .in("conversation_id", ids.data)
        .order("conversation_id").order("list_id")
        .range(offset, offset + pageSize - 1);
      checkDb(error);
      for (const { conversation_id, list_id } of data ?? []) memberships[conversation_id].push(list_id);
      if (!data || data.length < pageSize) break;
    }
    return { memberships };
  } catch (error) {
    console.error("WhatsApp inbox list memberships read failed", error);
    return { error: "Impossible de charger les assignations aux listes." };
  }
}
