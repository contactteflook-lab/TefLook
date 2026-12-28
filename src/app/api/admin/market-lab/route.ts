import { NextRequest } from "next/server";
import { z } from "zod";
import { isSection, sectionIds } from "@/app/tl-k9x4m-control-7v2p/market-lab/sections";
import { connectorStatus, loadAdapters } from "@/lib/market-lab/connectors";
import type { Run } from "@/lib/market-lab/contracts";
import { errorResponse, json, LabError, labAccess, prepareRecord, readJson, researchDb, tables } from "@/lib/market-lab/server";
import { geminiKey } from "@/lib/market-lab/analysis";

const rowFields = "id,record,analysis,updated_at";
const rowVersion = z.object({ id: z.string().uuid(), updated_at: z.string().datetime({ offset: true }) });
const pageSize = 200;

export async function GET(req: NextRequest) {
  try {
    const access = await labAccess(req, false);
    if (access instanceof Response) return access;
    const section = req.nextUrl.searchParams.get("section");
    const after = req.nextUrl.searchParams.get("after");
    if (!isSection(section) || (after && !rowVersion.shape.id.safeParse(after).success)) return json({ code: "invalid_payload" }, 400);
    const db = researchDb();
    let query = db.from(tables.records).select(rowFields).eq("section", section).order("id").limit(pageSize + 1);
    if (after) query = query.gt("id", after);
    const page = await query;
    if (page.error) throw page.error;
    const rows = page.data.slice(0, pageSize);
    const next = page.data.length > pageSize ? rows.at(-1)?.id : null;
    if (after) return json({ rows, next });

    const [config, histories] = await Promise.all([
      loadAdapters(),
      Promise.all(sectionIds.map(async (id) => {
        const { data, error } = await db.from(tables.runs)
          .select("id,query,trigger,status,inserted,details,started_at")
          .eq("section", id).order("started_at", { ascending: false }).limit(id === section ? 15 : 3);
        if (error) throw error;
        return [id, data] as const;
      })),
    ]);
    const history = Object.fromEntries(histories) as Record<typeof section, Run[]>;
    const connectors = Object.fromEntries(sectionIds.map((id) => {
      const { adapters, unavailable } = config[id];
      const recent = history[id].find((run) => run.status !== "running" && Date.parse(run.started_at) > Date.now() - 48 * 3_600_000);
      return [id, {
        status: connectorStatus(adapters.length, unavailable.length, recent?.details),
        scan: adapters.length > 0,
        active: adapters.map(({ label }) => label),
        unavailable,
      }];
    }));
    return json({ rows, next, history: history[section], connectors, canEdit: access.canEdit, ai: Boolean(geminiKey()) });
  } catch (error) {
    return errorResponse(error);
  }
}

const mutation = z.discriminatedUnion("action", [
  z.object({ action: z.literal("import"), records: z.array(z.unknown()).min(1).max(2000) }),
  rowVersion.extend({ action: z.literal("edit"), record: z.unknown() }),
  rowVersion.extend({ action: z.literal("delete") }),
]);

export async function POST(req: NextRequest) {
  try {
    const access = await labAccess(req, true);
    if (access instanceof Response) return access;
    const section = req.nextUrl.searchParams.get("section");
    const input = mutation.safeParse(await readJson(req, 5 * 1024 * 1024));
    if (!isSection(section) || !input.success) throw new LabError("invalid_payload", 400);
    const action = input.data;
    const db = researchDb();
    if (action.action === "import") {
      const records = action.records.map((record) => ({ section, ...prepareRecord(section, record) }));
      const { count, error } = await db.from(tables.records).upsert(records, {
        onConflict: "section,fingerprint", ignoreDuplicates: true, count: "exact",
      });
      if (error) throw error;
      return json({ inserted: count ?? 0, duplicates: records.length - (count ?? 0) });
    }
    const table = db.from(tables.records);
    const operation = action.action === "delete" ? table.delete()
      : table.update({ ...prepareRecord(section, action.record), analysis: null, updated_at: new Date().toISOString() });
    const { data, error } = await operation.eq("id", action.id).eq("section", section)
      .eq("updated_at", action.updated_at).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new LabError("conflict", 409);
    return json({ id: data.id });
  } catch (error) {
    return errorResponse(error);
  }
}
