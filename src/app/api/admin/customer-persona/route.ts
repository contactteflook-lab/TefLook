import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ADMIN_CUSTOMER_PERSONA_PATH } from "@/lib/admin-config";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { canAccessAdminPath, canEditCustomerPersonas } from "@/lib/admin-rbac";
import { personaAction, type EnrichmentResult, type PersonaAction, type Prediction } from "@/lib/customer-persona";
import { enrichCustomerPersona, predictCustomerPersona, type PredictionMemory } from "@/lib/customer-persona-ai";

export const maxDuration = 60;

type Db = ReturnType<typeof createServiceRoleSupabaseClient>;
const tables = {
  personas: "customer_personas",
  items: "customer_persona_board_items",
  routines: "customer_persona_routines",
  predictions: "customer_persona_predictions",
  remarks: "customer_persona_remarks",
  rawData: "customer_persona_raw_data",
  enrichments: "customer_persona_enrichments",
} as const;
type MemoryRow = Pick<PredictionMemory, "prediction_id" | "verdict" | "remark" | "updated_at"> & {
  prediction: Pick<Prediction, "question" | "hypothesis" | "reaction" | "persona_id">;
};
const enrichmentReceipt = z.object({
  persona_id: z.string().uuid(), requested_persona_id: z.string().uuid().nullable(),
  raw_data_ids: z.array(z.string().uuid()), source: z.enum(["gemini", "fallback"]),
});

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
    if (code === "PT409") return json({ error: "La sélection a changé. Actualisez le tableau et vérifiez les entrées sélectionnées." }, 409);
    if (code === "23503") return json({ error: "Le persona associé est introuvable. Actualisez le tableau." }, 409);
    if (code === "23505") return json({ error: "Cette action a déjà été enregistrée. Actualisez le tableau." }, 409);
    if (code === "PGRST202" || code === "PGRST205" || code === "42P01") {
      return json({ error: "Le tableau sera disponible après l’application de la migration Supabase Customer Persona." }, 503);
    }
    console.error("Customer Persona database operation failed", code ?? error);
    return json({ error: "Le tableau n’a pas pu terminer cette opération. Réessayez." }, 500);
  }
}

async function readPages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const pageSize = 500;
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await read(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

function readTable(db: Db, table: (typeof tables)[keyof typeof tables]) {
  const isRemarks = table === tables.remarks;
  return readPages((from, to) => db.from(table)
    .select(isRemarks ? "prediction_id, verdict, remark, updated_at" : "*")
    .order(isRemarks ? "prediction_id" : "id").range(from, to));
}

function readRoutines(db: Db, personaId: string) {
  return readPages((from, to) => db.from(tables.routines).select("*")
    .eq("persona_id", personaId).order("id").range(from, to));
}

export function GET(req: NextRequest) {
  return withPersonaAccess(req, false, async (db, _userId, canEdit) => {
    const seed = await db.rpc("seed_customer_persona_board");
    if (seed.error) throw seed.error;
    const [personas, items, routines, predictions, remarks, rawData] = await Promise.all([
      readTable(db, tables.personas),
      readTable(db, tables.items),
      readTable(db, tables.routines),
      readTable(db, tables.predictions),
      readTable(db, tables.remarks),
      readTable(db, tables.rawData),
    ]);
    return json({ personas, items, routines, predictions, remarks, rawData, canEdit, geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()) });
  });
}

async function saveEnrichment(db: Db, input: Extract<PersonaAction, { action: "enrichPersona" }>) {
  const entryIds = [...input.raw_data_ids].sort();
  const existing = await db.from(tables.enrichments).select("persona_id, requested_persona_id, raw_data_ids, source")
    .eq("id", input.id).maybeSingle();
  if (existing.error) throw existing.error;
  let receipt = existing.data ? enrichmentReceipt.parse(existing.data) : null;
  if (receipt) {
    if (receipt.requested_persona_id !== input.persona_id || receipt.raw_data_ids.join() !== entryIds.join()) {
      throw { code: "PT409" };
    }
  } else {
    const targetId = input.persona_id;
    const [persona, routines, entries] = await Promise.all([
      targetId ? db.from(tables.personas).select("*").eq("id", targetId).single() : null,
      targetId ? readRoutines(db, targetId) : [],
      db.from(tables.rawData).select("*").in("id", entryIds).order("created_at", { ascending: false }).order("id"),
    ]);
    if (persona?.error) throw persona.error;
    if (entries.error) throw entries.error;
    if (entries.data.length !== entryIds.length ||
        entries.data.some((entry) => entry.linked_persona_id !== null && entry.linked_persona_id !== (targetId ?? input.id))) {
      throw { code: "PT409" };
    }

    const { profile, source } = await enrichCustomerPersona(persona?.data ?? null, routines, entries.data);
    const applied = await db.rpc("apply_customer_persona_enrichment", {
      operation_id: input.id, target_id: targetId, entry_ids: entryIds, profile, engine: source,
    });
    if (applied.error) throw applied.error;
    receipt = enrichmentReceipt.parse(applied.data);
  }

  const [persona, routines, entries] = await Promise.all([
    db.from(tables.personas).select("*").eq("id", receipt.persona_id).single(),
    readRoutines(db, receipt.persona_id),
    db.from(tables.rawData).select("*").in("id", entryIds),
  ]);
  if (persona.error) throw persona.error;
  if (entries.error) throw entries.error;
  return json({ persona: persona.data, routines, rawData: entries.data, source: receipt.source } satisfies EnrichmentResult);
}

async function savePrediction(db: Db, id: string, personaId: string, question: string) {
  const existing = await db.from(tables.predictions).select("*").eq("id", id).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) {
    return existing.data.persona_id === personaId && existing.data.question === question
      ? json(existing.data)
      : json({ error: "Identifiant de prédiction déjà utilisé." }, 409);
  }

  const [persona, routines, remarks, rawData] = await Promise.all([
    db.from(tables.personas).select("*").eq("id", personaId).single(),
    readRoutines(db, personaId),
    readPages((from, to) => db.from(tables.remarks)
      .select("prediction_id, updated_at, verdict, remark, prediction:customer_persona_predictions!inner(question, hypothesis, reaction, persona_id)")
      .in("verdict", ["s7i7a", "ghalta"])
      .order("updated_at", { ascending: false })
      .order("prediction_id", { ascending: false })
      .range(from, to).overrideTypes<MemoryRow[], { merge: false }>()),
    readPages((from, to) => db.from(tables.rawData).select("*")
      .or(`linked_persona_id.eq.${personaId},linked_persona_id.is.null`)
      .order("linked_persona_id", { nullsFirst: false }).order("created_at", { ascending: false }).order("id").range(from, to)),
  ]);
  if (persona.error) throw persona.error;
  const memory = remarks.map(({ prediction, ...entry }) => ({
    ...entry,
    question: prediction.question,
    hypothesis: prediction.hypothesis,
    reaction: prediction.reaction,
    samePersona: prediction.persona_id === personaId,
  })).sort((a, b) => Number(b.samePersona) - Number(a.samePersona));
  const content = await predictCustomerPersona(persona.data, routines, question, rawData, memory);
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
    if (input.action === "enrichPersona") return saveEnrichment(db, input);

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
      case "createRawData":
        return save(db.from(tables.rawData).insert({ id, ...input.details }).select().single());
      case "editRawData":
        return save(db.from(tables.rawData).update(input.details).eq("id", id).select().single());
      case "deleteRawData":
        return save(db.from(tables.rawData).delete().eq("id", id).select().single());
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
