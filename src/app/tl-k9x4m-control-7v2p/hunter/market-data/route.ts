import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { defaultScope, emptyMarket, marketSchema, mergeResearchSection, researchSectionSchema, scopeSchema,
  type ResearchDetails } from "../market-model";
import { json, marketAccess } from "./access";
import { normalizeResearchSection } from "../market-research-import";

const workspaceTable = "hunter_market_workspaces";
const preferencesTable = "hunter_market_preferences";
const snapshotColumns = "market,revision,receipt,research_details";
const emptySnapshot = { market: emptyMarket, revision: 0, receipt: null, research_details: null };
const saveVersion = {
  revision: z.number().int().min(0).max(2147483646),
  receipt: z.string().uuid(),
};
const saveSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preferences"), scope: scopeSchema }),
  z.object({ action: z.literal("workspace"), scope: scopeSchema, market: marketSchema, ...saveVersion }),
  z.object({ action: z.literal("research-section"), scope: scopeSchema, research_details: researchSectionSchema, ...saveVersion }),
]);

function dataError(error: unknown) {
  console.error("Hunter market persistence", error);
  const code = (error as { code?: string } | null)?.code;
  if (code === "PGRST205" || code === "42P01") {
    return json({ error: "Appliquez la migration Hunter Phase 1 au projet Supabase Research (projet 2)." }, 503);
  }
  return json({ error: "Impossible d’accéder à la sauvegarde Supabase Research." }, 503);
}

export async function GET(request: NextRequest) {
  const access = await marketAccess(request);
  if (!access.authorized) return access.response;
  try {
    const db = getSupabaseResearchClient();
    const params = request.nextUrl.searchParams;
    if (!params.has("track")) {
      const { data, error } = await db.from(preferencesTable).select("track,country,topic").eq("user_id", access.userId).maybeSingle();
      if (error) return dataError(error);
      return json({ scope: data ?? defaultScope, userId: access.userId, canEdit: access.canEdit });
    }
    const scope = scopeSchema.safeParse(Object.fromEntries(params));
    if (!scope.success) return json({ error: "Sélection invalide." }, 400);
    const { data, error } = await db.from(workspaceTable).select(snapshotColumns).match(scope.data).maybeSingle();
    if (error) return dataError(error);
    return json(data ?? emptySnapshot);
  } catch (error) {
    return dataError(error);
  }
}

export async function PUT(request: NextRequest) {
  const access = await marketAccess(request);
  if (!access.authorized) return access.response;
  const body = saveSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ error: "Données de recherche invalides." }, 400);
  try {
    const db = getSupabaseResearchClient();
    const { scope } = body.data;
    if (body.data.action === "preferences") {
      const { error } = await db.from(preferencesTable).upsert({ user_id: access.userId, ...scope });
      return error ? dataError(error) : json({ scope });
    }
    if (!access.canEdit) return json({ error: "Accès en lecture seule." }, 403);
    const { revision, receipt } = body.data;
    const next = { receipt, revision: revision + 1, updated_at: new Date().toISOString() };
    let values;
    let canWrite = true;
    if (body.data.action === "workspace") {
      values = { market: body.data.market };
    } else {
      // The update below checks the same revision as this read, including extension imports.
      const previous = revision === 0 ? null : await db.from(workspaceTable)
        .select("research_details").match({ ...scope, revision }).maybeSingle();
      if (previous?.error) return dataError(previous.error);
      canWrite = revision === 0 || Boolean(previous?.data);
      if (canWrite) {
        const stored = previous?.data?.research_details as ResearchDetails | null;
        try {
          values = { research_details: mergeResearchSection(stored, normalizeResearchSection(body.data.research_details, stored)) };
        } catch (error) {
          return json({ error: (error as Error).message }, 400);
        }
      }
    }
    if (canWrite && values) {
      const { data, error } = revision === 0
        ? await db.from(workspaceTable).insert({ ...scope, ...values, ...next, market: values.market ?? emptyMarket })
          .select("revision,receipt").single()
        : await db.from(workspaceTable).update({ ...values, ...next }).match({ ...scope, revision }).select("revision,receipt").maybeSingle();
      if (data) return json(data);
      if (error && error.code !== "23505") return dataError(error);
    }

    const current = await db.from(workspaceTable).select(snapshotColumns).match(scope).maybeSingle();
    if (current.error) return dataError(current.error);
    if (current.data?.receipt === receipt) return json({ revision: current.data.revision, receipt });
    return json({
      error: "Cette recherche a été modifiée dans une autre session.",
      current: current.data ?? emptySnapshot,
    }, 409);
  } catch (error) {
    return dataError(error);
  }
}
