import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_MARKET_LAB_PATH } from "@/lib/admin-config";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { canAccessAdminPath, canEditCustomerPersonas } from "@/lib/admin-rbac";
import { supabaseResearch } from "@/lib/supabase-research";
import { normalizeRecord, type MarketResearchRecord } from "@/app/tl-k9x4m-control-7v2p/market-lab/records";
import type { SectionId } from "@/app/tl-k9x4m-control-7v2p/market-lab/sections";

export const tables = {
  records: "market_lab_records",
  runs: "market_lab_runs",
  connectors: "market_lab_connectors",
  cache: "market_lab_cache",
  tokens: "market_lab_ingestion_tokens",
};

export class LabError extends Error {
  constructor(public code: string, public status: number, message?: string) {
    super(message ?? code);
  }
}

export function researchDb() {
  const storefront = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const research = process.env.NEXT_PUBLIC_RESEARCH_SUPABASE_URL?.trim();
  if (!supabaseResearch || !research ||
      (storefront && new URL(research).hostname === new URL(storefront).hostname) ||
      process.env.RESEARCH_SUPABASE_SERVICE_ROLE_KEY?.trim() === process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new LabError("research_config", 503);
  }
  return supabaseResearch;
}

export async function labAccess(req: NextRequest, write: boolean) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const canEdit = canEditCustomerPersonas(auth.permissions, auth.isSuperAdmin);
  if (!canAccessAdminPath(ADMIN_MARKET_LAB_PATH, auth.permissions, auth.isSuperAdmin) || (write && !canEdit)) {
    return json({ code: "forbidden" }, 403);
  }
  if (write && req.headers.get("sec-fetch-site") === "cross-site") return json({ code: "forbidden" }, 403);
  return { userId: auth.userId, canEdit };
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(error: unknown) {
  if (error instanceof LabError) return json({ code: error.code, error: error.message }, error.status);
  const code = (error as { code?: string } | null)?.code;
  if (["42P01", "42703", "PGRST202", "PGRST204", "PGRST205"].includes(code ?? "")) {
    return json({ code: "migration_required" }, 503);
  }
  if (code === "23505" || code === "PT409") return json({ code: "conflict" }, 409);
  console.error("Market Lab operation failed", code ?? "unexpected");
  return json({ code: "server_error" }, 500);
}

export async function readJson(request: Request | Response, maxBytes = 2 * 1024 * 1024): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > maxBytes) {
    throw new LabError("invalid_payload", 400);
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new LabError("payload_too_large", 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof LabError) throw error;
    throw new LabError("invalid_payload", 400);
  } finally {
    reader.releaseLock();
  }
}

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function matchingBearer(req: Request, secret?: string) {
  const token = readBearer(req);
  return Boolean(secret && token && timingSafeEqual(Buffer.from(digest(token)), Buffer.from(digest(secret))));
}

export function readBearer(req: Request) {
  return /^Bearer ([^\s]{24,512})$/i.exec(req.headers.get("authorization") ?? "")?.[1];
}

export function prepareRecord(section: SectionId, value: unknown) {
  let record: MarketResearchRecord;
  try {
    record = normalizeRecord(section, value);
  } catch (error) {
    throw new LabError("invalid_record", 400, error instanceof Error ? error.message : undefined);
  }
  const { source, rawRef, signals, fetchedAt } = record;
  // Preserve changed evidence such as prices while discarding repeated collections of identical evidence.
  // An Instagram snapshot is a dated observation, so the timestamp is part of its identity.
  const identity = [source.toLowerCase(), rawRef, signals, section === "persona" ? fetchedAt : null];
  return { record, fingerprint: digest(JSON.stringify(identity)) };
}

export async function claimRateLimit(key: string, seconds: number) {
  const { data, error } = await researchDb().rpc("market_lab_claim", { p_key: key, p_seconds: seconds });
  if (error) throw error;
  return data === true;
}
