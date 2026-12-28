import { z } from "zod";
import { isSection } from "@/app/tl-k9x4m-control-7v2p/market-lab/sections";
import { loadAdapters } from "@/lib/market-lab/connectors";
import { scoreScheduledRecord } from "@/lib/market-lab/analysis";
import { scanInput } from "@/lib/market-lab/contracts";
import { runScan } from "@/lib/market-lab/runs";
import { errorResponse, json, LabError, matchingBearer, researchDb, tables } from "@/lib/market-lab/server";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!matchingBearer(req, process.env.CRON_SECRET?.trim())) return json({ code: "forbidden" }, 401);
  try {
    const parsed = z.record(scanInput).safeParse(JSON.parse(process.env.MARKET_LAB_SCHEDULE?.trim() || "{}"));
    if (!parsed.success || Object.keys(parsed.data).some((section) => !isSection(section))) {
      throw new LabError("invalid_schedule", 503);
    }
    const jobs = Object.entries(parsed.data);
    const ai = (process.env.MARKET_LAB_AUTO_SCORE ?? "").split(",").map((item) => item.trim()).filter(Boolean);
    if (!ai.every(isSection)) throw new LabError("invalid_schedule", 503);
    if (!jobs.length && !ai.length) return json({ skipped: true, code: "no_schedule" });
    const config = jobs.length ? await loadAdapters() : null;
    const now = new Date();
    const slot = `${now.toISOString().slice(0, 10)}T00:00:00Z`;
    const expired = await researchDb().from(tables.cache).delete().lt("expires_at", now.toISOString());
    if (expired.error) throw expired.error;
    const results = await Promise.all(jobs.map(async ([section, input]) => {
      if (!config || !isSection(section)) return { section, code: "invalid_schedule" };
      try {
        return { section, ...await runScan(section, input, "scheduled", config, slot) };
      } catch (error) {
        return { section, code: error instanceof LabError ? error.code : "server_error" };
      }
    }));
    return json({ results, analysis: await scoreScheduledRecord(ai) });
  } catch (error) {
    return errorResponse(error instanceof SyntaxError ? new LabError("invalid_schedule", 503) : error);
  }
}
