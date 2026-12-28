import { instagramPayload, instagramRecords } from "@/lib/market-lab/instagram";
import { beginRun, finishRun } from "@/lib/market-lab/runs";
import {
  claimRateLimit, digest, errorResponse, json, LabError, matchingBearer, prepareRecord, readBearer, readJson, researchDb, tables,
} from "@/lib/market-lab/server";

function extensionOrigin(req: Request) {
  const origin = req.headers.get("origin");
  return origin && /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ? origin : null;
}

function cors(req: Request, response: Response) {
  const origin = extensionOrigin(req);
  response.headers.set("Vary", "Origin");
  if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
  return response;
}

export function OPTIONS(req: Request) {
  if (!extensionOrigin(req)) return cors(req, json({ code: "forbidden" }, 403));
  return cors(req, new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
  } }));
}

export async function POST(req: Request) {
  try {
    if (req.headers.has("origin") && !extensionOrigin(req)) throw new LabError("forbidden", 403);
    const token = readBearer(req);
    const webhookSecret = process.env.MARKET_LAB_INSTAGRAM_WEBHOOK_TOKEN?.trim();
    const webhook = !req.headers.has("origin") && matchingBearer(req, webhookSecret);
    if (!token || (!webhook && !/^mlig_[A-Za-z0-9_-]{43}$/.test(token))) throw new LabError("invalid_token", 401);
    const key = digest(token);
    if (!webhook) {
      const { data, error } = await researchDb().from(tables.tokens).select("created_by")
        .eq("digest", key).gt("expires_at", new Date().toISOString()).maybeSingle();
      if (error) throw error;
      if (!data) throw new LabError("invalid_token", 401);
    }
    if (!await claimRateLimit(`instagram:${key}`, 3)) throw new LabError("rate_limit", 429);
    const parsed = instagramPayload.safeParse(await readJson(req, 512 * 1024));
    if (!parsed.success) {
      return cors(req, json({ code: "invalid_payload", issues: parsed.error.issues.map(({ path, message }) => ({ path, message })) }, 400));
    }
    const records = instagramRecords(parsed.data).map((record) => prepareRecord("persona", record));
    const id = await beginRun("persona", `@${parsed.data.account}`, "instagram");
    if (!id) throw new LabError("run_conflict", 409);
    const detail = { source: "Instagram", state: "live" as const, count: records.length };
    try {
      return cors(req, json(await finishRun(id, "completed", [detail], records), 201));
    } catch (error) {
      await finishRun(id, "failed", [{ source: "Instagram", state: "error", code: "server_error" }], []).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    return cors(req, errorResponse(error));
  }
}
