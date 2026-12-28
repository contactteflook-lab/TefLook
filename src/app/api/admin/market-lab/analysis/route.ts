import { NextRequest } from "next/server";
import { z } from "zod";
import { isSection } from "@/app/tl-k9x4m-control-7v2p/market-lab/sections";
import { scoreRecord } from "@/lib/market-lab/analysis";
import type { Row } from "@/lib/market-lab/contracts";
import { errorResponse, json, LabError, labAccess, readJson, researchDb, tables } from "@/lib/market-lab/server";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const access = await labAccess(req, true);
    if (access instanceof Response) return access;
    const section = req.nextUrl.searchParams.get("section");
    const parsed = z.object({ id: z.string().uuid() }).safeParse(await readJson(req, 4096));
    if (!isSection(section) || !parsed.success) throw new LabError("invalid_payload", 400);
    const db = researchDb();
    const { data, error } = await db.from(tables.records).select("id,record,analysis,updated_at")
      .eq("section", section).eq("id", parsed.data.id).maybeSingle<Row>();
    if (error) throw error;
    if (!data) throw new LabError("conflict", 409);
    return json(await scoreRecord(section, data));
  } catch (error) {
    return errorResponse(error);
  }
}
