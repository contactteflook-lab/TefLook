import type { SectionId } from "@/app/tl-k9x4m-control-7v2p/market-lab/sections";
import type { Result, ScanInput } from "./contracts";
import { collectAdapter, loadAdapters } from "./connectors";
import { LabError, prepareRecord, researchDb } from "./server";

export async function beginRun(section: SectionId, query: string, trigger: "manual" | "scheduled" | "instagram", slot?: string) {
  const { data, error } = await researchDb().rpc("market_lab_begin_run", {
    p_section: section, p_query: query, p_trigger: trigger, p_slot: slot ?? null,
  });
  if (error) throw error;
  return data as string | null;
}

export async function finishRun(
  id: string, status: "completed" | "partial" | "failed", details: Result[], records: ReturnType<typeof prepareRecord>[],
) {
  const { data, error } = await researchDb().rpc("market_lab_finish_run", {
    p_id: id, p_status: status, p_details: details, p_records: records,
  });
  if (error) throw error;
  return { id, status, details, inserted: Number(data) };
}

export async function runScan(
  section: SectionId, input: ScanInput, trigger: "manual" | "scheduled",
  adapters: Awaited<ReturnType<typeof loadAdapters>>, slot?: string,
) {
  if (!adapters[section].adapters.length) throw new LabError("no_adapter", 409);
  const id = await beginRun(section, input.query, trigger, slot);
  if (!id) throw new LabError("run_conflict", 409);
  try {
    const results = await Promise.all(adapters[section].adapters.map((adapter) => collectAdapter(section, adapter, input)));
    const details = results.map(({ detail }) => detail);
    const healthy = details.filter(({ state }) => state === "live" || state === "cached");
    const status = !healthy.length ? "failed"
      : healthy.length !== details.length || healthy.some(({ code }) => code) ? "partial" : "completed";
    return await finishRun(id, status, details, results.flatMap(({ records }) => records));
  } catch (error) {
    await finishRun(id, "failed", [{ source: "Scan", state: "error", code: "server_error" }], []).catch(() => undefined);
    throw error;
  }
}
