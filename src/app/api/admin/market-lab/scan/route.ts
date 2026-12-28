import { NextRequest } from "next/server";
import { isSection } from "@/app/tl-k9x4m-control-7v2p/market-lab/sections";
import { loadAdapters } from "@/lib/market-lab/connectors";
import { scanInput } from "@/lib/market-lab/contracts";
import { runScan } from "@/lib/market-lab/runs";
import { errorResponse, json, LabError, labAccess, readJson } from "@/lib/market-lab/server";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const access = await labAccess(req, true);
    if (access instanceof Response) return access;
    const section = req.nextUrl.searchParams.get("section");
    const input = scanInput.safeParse(await readJson(req, 4096));
    if (!isSection(section) || !input.success) throw new LabError("invalid_payload", 400);
    return json(await runScan(section, input.data, "manual", await loadAdapters()));
  } catch (error) {
    return errorResponse(error);
  }
}
