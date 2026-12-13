import { NextRequest, NextResponse } from "next/server";
import { ADMIN_CUSTOMER_PERSONA_PATH } from "@/lib/admin-config";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { canAccessAdminPath, canEditCustomerPersonas } from "@/lib/admin-rbac";

export type PersonaDb = ReturnType<typeof createServiceRoleSupabaseClient>;

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function withPersonaAccess(
  req: NextRequest,
  write: boolean,
  handler: (db: PersonaDb, userId: string, canEdit: boolean) => Promise<NextResponse>,
) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const canEdit = canEditCustomerPersonas(auth.permissions, auth.isSuperAdmin);
  if (!canAccessAdminPath(ADMIN_CUSTOMER_PERSONA_PATH, auth.permissions, auth.isSuperAdmin) || (write && !canEdit)) {
    return json({ error: "Vous n’avez pas les droits nécessaires pour cette action." }, 403);
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return json({ error: "La connexion Supabase du tableau n’est pas configurée." }, 503);
  }
  try {
    return await handler(createServiceRoleSupabaseClient(), auth.userId, canEdit);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "PGRST116" || code === "PT404") return json({ error: "Élément introuvable." }, 404);
    if (code === "PT409") return json({ error: "La sélection a changé. Actualisez le tableau et vérifiez les entrées sélectionnées." }, 409);
    if (code === "23503") return json({ error: "Le persona associé est introuvable. Actualisez le tableau." }, 409);
    if (code === "23505") return json({ error: "Cette action a déjà été enregistrée. Actualisez le tableau." }, 409);
    if (code === "PGRST202" || code === "PGRST205" || code === "42P01" || code === "42703" || code === "PGRST204") {
      return json({ error: "Le tableau sera disponible après l’application de la migration Supabase Customer Persona." }, 503);
    }
    console.error("Customer Persona database operation failed", code ?? error);
    return json({ error: "Le tableau n’a pas pu terminer cette opération. Réessayez." }, 500);
  }
}

