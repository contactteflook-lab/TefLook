import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { defaultScope, emptyMarket, marketSchema, scopeSchema } from "../market-model";
import { json, marketAccess } from "./access";

const workspaceTable = "hunter_market_workspaces";
const preferencesTable = "hunter_market_preferences";
const saveSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preferences"), scope: scopeSchema }),
  z.object({
    action: z.literal("workspace"), scope: scopeSchema, market: marketSchema,
    revision: z.number().int().min(0).max(2147483646), receipt: z.string().uuid(),
  }),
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
    const { data, error } = await db.from(workspaceTable).select("market,revision,receipt").match(scope.data).maybeSingle();
    if (error) return dataError(error);
    return json(data ?? { market: emptyMarket, revision: 0, receipt: null });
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
    const { revision, market, receipt } = body.data;
    const next = { market, receipt, revision: revision + 1, updated_at: new Date().toISOString() };
    const { data, error } = revision === 0
      ? await db.from(workspaceTable).insert({ ...scope, ...next }).select("revision,receipt").single()
      : await db.from(workspaceTable).update(next).match({ ...scope, revision }).select("revision,receipt").maybeSingle();
    if (data) return json(data);
    if (error && error.code !== "23505") return dataError(error);

    const current = await db.from(workspaceTable).select("market,revision,receipt").match(scope).maybeSingle();
    if (current.error) return dataError(current.error);
    if (current.data?.receipt === receipt) return json({ revision: current.data.revision, receipt });
    return json({
      error: "Cette recherche a été modifiée dans une autre session.",
      current: current.data ?? { market: emptyMarket, revision: 0, receipt: null },
    }, 409);
  } catch (error) {
    return dataError(error);
  }
}
