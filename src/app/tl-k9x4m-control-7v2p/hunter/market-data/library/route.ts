import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { emptyMarket, mergeResearchSection, type ResearchDetails } from "../../market-model";
import { libraryCommand, sessionColumns, snapshotColumns, type SessionSave } from "../../market-library-model";
import { normalizeResearchSection } from "../../market-research-import";
import { json, marketAccess } from "../access";

type Database = ReturnType<typeof getSupabaseResearchClient>;
const sessions = "hunter_market_sessions";
const folders = "hunter_market_folders";
const uuid = z.string().uuid();
const missing = (error: unknown) => ["42P01", "PGRST205"].includes((error as { code?: string } | null)?.code ?? "");
const notFound = () => json({ error: "Cette recherche ou ce dossier est introuvable." }, 404);

function failure(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  if (code === "23503") return json({ error: "Le dossier sélectionné n’existe plus." }, 409);
  if (code === "23505") return json({ error: "Cet identifiant est déjà utilisé." }, 409);
  console.error("Hunter market library", error);
  return json({ error: "La bibliothèque Supabase est indisponible." }, 503);
}

async function list(db: Database, table: string, columns: string) {
  const pageSize = 500;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from(table).select(columns).order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function GET(request: NextRequest) {
  const access = await marketAccess(request);
  if (!access.authorized) return access.response;
  const identity = { userId: access.userId, canEdit: access.canEdit };
  const id = request.nextUrl.searchParams.get("id");
  try {
    const db = getSupabaseResearchClient();
    if (id !== null) {
      if (!uuid.safeParse(id).success) return json({ error: "Identifiant invalide." }, 400);
      const { data, error } = await db.from(sessions).select(snapshotColumns).eq("id", id).maybeSingle();
      if (error) throw error;
      return data ? json(data) : notFound();
    }
    const [sessionRows, folderRows] = await Promise.all([list(db, sessions, sessionColumns), list(db, folders, "id,name")]);
    return json({ ...identity, available: true, sessions: sessionRows, folders: folderRows });
  } catch (error) {
    if (id === null && missing(error)) return json({ ...identity, available: false });
    return failure(error);
  }
}

async function save(db: Database, command: SessionSave) {
  const { id, revision, receipt } = command;
  async function read() {
    const { data, error } = await db.from(sessions)
      .select("market,revision,receipt,research_details,archived_at").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  }
  function conflict(current: NonNullable<Awaited<ReturnType<typeof read>>>) {
    const { archived_at, ...snapshot } = current;
    if (snapshot.receipt === receipt) return json({ revision: snapshot.revision, receipt });
    if (archived_at) return json({ error: "Restaurez cette recherche avant de la modifier." }, 409);
    return json({ error: "Cette recherche a été modifiée dans une autre session.", current: snapshot }, 409);
  }
  const current = await read();
  if (!current) return notFound();
  if (current.archived_at || current.receipt === receipt || current.revision !== revision) return conflict(current);
  let values;
  try {
    const previous = current.research_details as ResearchDetails | null;
    values = command.action === "workspace" ? { market: command.market } : {
      research_details: mergeResearchSection(previous, normalizeResearchSection(command.research_details, previous)),
    };
  } catch (error) {
    return json({ error: (error as Error).message }, 400);
  }
  const { data, error } = await db.from(sessions).update({ ...values, revision: revision + 1, receipt })
    .eq("id", id).eq("revision", revision).is("archived_at", null).select("revision,receipt").maybeSingle();
  if (error) throw error;
  if (data) return json(data);
  const latest = await read();
  return latest ? conflict(latest) : notFound();
}

export async function PUT(request: NextRequest) {
  const access = await marketAccess(request, true);
  if (!access.authorized) return access.response;
  const parsed = libraryCommand.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Données de bibliothèque invalides." }, 400);
  const command = parsed.data;
  try {
    const db = getSupabaseResearchClient();
    switch (command.action) {
      case "workspace":
      case "research-section":
        return await save(db, command);
      case "create":
      case "duplicate": {
        let values = command.action === "create"
          ? { ...command.scope, folder_id: command.folder_id, market: command.content?.market ?? emptyMarket,
              research_details: command.content?.research_details ?? null }
          : undefined;
        if (command.action === "duplicate") {
          const { data, error } = await db.from(sessions)
            .select("track,country,topic,folder_id,market,research_details").eq("id", command.source).maybeSingle();
          if (error) throw error;
          if (!data) return notFound();
          values = data;
        }
        const archived_at = command.action === "create" && command.archived ? new Date().toISOString() : null;
        const { error } = await db.from(sessions).insert({ ...values, id: command.id, name: command.name, archived_at });
        if (error) throw error;
        return json({ ok: true });
      }
      case "move": {
        const { error } = await db.from(sessions).update({ folder_id: command.folder_id }).in("id", command.ids);
        if (error) throw error;
        return json({ ok: true });
      }
      case "rename":
      case "archive":
      case "delete": {
        const table = db.from(sessions);
        const action = command.action === "delete" ? table.delete() : table.update(command.action === "rename"
          ? { name: command.name } : { archived_at: command.archived ? new Date().toISOString() : null });
        const { data, error } = await action.eq("id", command.id).select("id").maybeSingle();
        if (error) throw error;
        return data || command.action === "delete" ? json({ ok: true }) : notFound();
      }
      case "create-folder":
      case "rename-folder":
      case "delete-folder": {
        const table = db.from(folders);
        const { data, error } = await (command.action === "create-folder" ? table.insert({ id: command.id, name: command.name })
          : command.action === "rename-folder" ? table.update({ name: command.name }).eq("id", command.id)
            : table.delete().eq("id", command.id)).select("id").maybeSingle();
        if (error) throw error;
        return data || command.action === "delete-folder" ? json({ ok: true }) : notFound();
      }
    }
  } catch (error) {
    return failure(error);
  }
}
