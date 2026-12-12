import { NextRequest, NextResponse } from "next/server";
import { ADMIN_CUSTOMER_PERSONA_PATH } from "@/lib/admin-config";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { canAccessAdminPath, canEditCustomerPersonas } from "@/lib/admin-rbac";
import { personaAction, type Remark } from "@/lib/customer-persona";
import { predictCustomerPersona } from "@/lib/customer-persona-ai";

type Db = ReturnType<typeof createServiceRoleSupabaseClient>;
const tables = {
  personas: "customer_personas",
  items: "customer_persona_board_items",
  routines: "customer_persona_routines",
  predictions: "customer_persona_predictions",
  remarks: "customer_persona_remarks",
} as const;
type MemoryRow = Remark & { prediction: { question: string; hypothesis: string; persona_id: string } };

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function withPersonaAccess(
  req: NextRequest,
  write: boolean,
  handler: (db: Db, userId: string, canEdit: boolean) => Promise<NextResponse>,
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
    if (code === "23505") return json({ error: "Cette action a déjà été enregistrée. Actualisez le tableau." }, 409);
    if (code === "PGRST202" || code === "PGRST205" || code === "42P01") {
      return json({ error: "Le tableau sera disponible après l’application de la migration Supabase Customer Persona." }, 503);
    }
    console.error("Customer Persona database operation failed", code ?? error);
    return json({ error: "Le tableau n’a pas pu terminer cette opération. Réessayez." }, 500);
  }
}

async function readTable(db: Db, table: (typeof tables)[keyof typeof tables]) {
  const pageSize = 500;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const isRemarks = table === tables.remarks;
    const { data, error } = await db.from(table)
      .select(isRemarks ? "prediction_id, verdict, remark, updated_at" : "*")
      .order(isRemarks ? "prediction_id" : "id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export function GET(req: NextRequest) {
  return withPersonaAccess(req, false, async (db, _userId, canEdit) => {
    const seed = await db.rpc("seed_customer_persona_board");
    if (seed.error) throw seed.error;
    const [personas, items, routines, predictions, remarks] = await Promise.all([
      readTable(db, tables.personas),
      readTable(db, tables.items),
      readTable(db, tables.routines),
      readTable(db, tables.predictions),
      readTable(db, tables.remarks),
    ]);
    return json({ personas, items, routines, predictions, remarks, canEdit, geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()) });
  });
}

async function savePrediction(db: Db, id: string, personaId: string, question: string) {
  const existing = await db.from(tables.predictions).select("*").eq("id", id).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) {
    return existing.data.persona_id === personaId && existing.data.question === question
      ? json(existing.data)
      : json({ error: "Identifiant de prédiction déjà utilisé." }, 409);
  }

  const recentRemarks = (samePersona: boolean, limit: number) => {
    const query = db.from(tables.remarks)
      .select("prediction_id, updated_at, verdict, remark, prediction:customer_persona_predictions!inner(question, hypothesis, persona_id)")
      .order("updated_at", { ascending: false })
      .order("prediction_id", { ascending: false })
      .limit(limit);
    return (samePersona ? query.eq("prediction.persona_id", personaId) : query.neq("prediction.persona_id", personaId))
      .overrideTypes<MemoryRow[], { merge: false }>();
  };
  const [persona, routines, ownRemarks, otherRemarks] = await Promise.all([
    db.from(tables.personas).select("*").eq("id", personaId).single(),
    db.from(tables.routines).select("*").eq("persona_id", personaId).order("id").limit(100),
    recentRemarks(true, 16),
    recentRemarks(false, 8),
  ]);
  for (const result of [persona, routines, ownRemarks, otherRemarks]) {
    if (result.error) throw result.error;
  }
  const memory = [...(ownRemarks.data ?? []), ...(otherRemarks.data ?? [])].map(({ prediction, ...entry }) => ({
    ...entry,
    question: prediction.question,
    hypothesis: prediction.hypothesis,
    samePersona: prediction.persona_id === personaId,
  }));
  const content = await predictCustomerPersona(persona.data, routines.data ?? [], question, memory);
  const saved = await db.from(tables.predictions)
    .upsert({ id, persona_id: personaId, question, ...content }, { ignoreDuplicates: true })
    .select("*").maybeSingle();
  if (saved.error) throw saved.error;
  if (saved.data) return json(saved.data);
  const retry = await db.from(tables.predictions).select("*").eq("id", id).single();
  if (retry.error) throw retry.error;
  return retry.data.persona_id === personaId && retry.data.question === question
    ? json(retry.data)
    : json({ error: "Identifiant de prédiction déjà utilisé." }, 409);
}

export function PATCH(req: NextRequest) {
  return withPersonaAccess(req, true, async (db, userId) => {
    const parsed = personaAction.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Vérifiez les champs obligatoires et la longueur des textes." }, 400);
    const input = parsed.data;
    const { id } = input;
    if (input.action === "predict") return savePrediction(db, id, input.persona_id, input.question);

    switch (input.action) {
      case "setPrimary": {
        const { error } = await db.rpc("set_primary_customer_persona", { persona: id });
        if (error) throw error;
        return json({ id });
      }
      case "createPersona":
        return save(db.from(tables.personas).insert({ id, ...input.position, ...input.details }).select().single());
      case "editPersona":
        return save(db.from(tables.personas).update(input.details).eq("id", id).select().single());
      case "move":
        return save(db.from(input.kind === "persona" ? tables.personas : tables.items).update(input.position).eq("id", id).select().single());
      case "createItem":
        return save(db.from(tables.items).insert({ id, kind: input.kind, ...input.position, ...input.details }).select().single());
      case "editItem":
        return save(db.from(tables.items).update(input.details).eq("id", id).select().single());
      case "deleteItem":
        return save(db.from(tables.items).delete().eq("id", id).select().single());
      case "createRoutine":
        return save(db.from(tables.routines).insert({ id, persona_id: input.persona_id, ...input.details }).select().single());
      case "editRoutine":
        return save(db.from(tables.routines).update(input.details).eq("id", id).select().single());
      case "deleteRoutine":
        return save(db.from(tables.routines).delete().eq("id", id).select().single());
      case "validate":
        return save(db.from(tables.remarks).upsert({
          prediction_id: id, verdict: input.verdict, remark: input.remark,
          reviewer_id: userId, updated_at: new Date().toISOString(),
        }).select("prediction_id, verdict, remark, updated_at").single());
    }
  });
}

async function save(query: PromiseLike<{ data: unknown; error: unknown }>) {
  const { data, error } = await query;
  if (error) throw error;
  return json(data);
}
