import { NextResponse } from "next/server";
import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { emptyMarket, marketSchema } from "@/app/tl-k9x4m-control-7v2p/hunter/market-model";
import { checkProduct } from "@/app/tl-k9x4m-control-7v2p/hunter/market-data/verify-ad/check";
import { extensionKey, validExtensionKey } from "./key";
import { mergeImport, payloadSchema, type Payload } from "./payload";

export const runtime = "nodejs";

const maxBytes = 1_000_000;
const workspaceTable = "hunter_market_workspaces";

function extensionOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return origin && /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ? origin : null;
}

function headersFor(request: Request) {
  const origin = extensionOrigin(request);
  return {
    "Cache-Control": "private, no-store",
    Vary: "Origin",
    ...(origin && { "Access-Control-Allow-Origin": origin }),
  };
}

export function OPTIONS(request: Request) {
  if (!extensionOrigin(request)) return new Response(null, { status: 403, headers: headersFor(request) });
  return new Response(null, { status: 204, headers: {
    ...headersFor(request),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-teflook-ext-key",
    "Access-Control-Max-Age": "600",
  } });
}

async function readPayload(request: Request) {
  if (Number(request.headers.get("content-length")) > maxBytes) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode()) as unknown;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        return undefined;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function enrichMeta(payload: Extract<Payload, { target: "facebook_library" }>, signal: AbortSignal) {
  const urls = [...new Set(payload.items.filter((item) => item.productLink && (!item.productName || !item.images.length))
    .map((item) => item.productLink))].slice(0, 4);
  const products = new Map(await Promise.all(urls.map(async (url) => [url, await checkProduct(url, signal)] as const)));
  return payload.items.map((item) => {
    const product = products.get(item.productLink);
    if (product?.productStatus !== "verified" || !product.isProduct) return item;
    return {
      ...item,
      productName: item.productName || product.productName?.slice(0, 500) || "",
      images: item.images.length ? item.images : (product.images ?? []).slice(0, 3),
    };
  });
}

export async function POST(request: Request) {
  const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: headersFor(request) });
  if (request.headers.has("origin") && !extensionOrigin(request)) return reply({ error: "Origine refusée." }, 403);
  if (!extensionKey()) return reply({ error: "EXTENSION_SYNC_SECRET doit être configurée sur le serveur TefLook." }, 503);
  if (!validExtensionKey(request.headers.get("x-teflook-ext-key"))) return reply({ error: "Clé Extension invalide." }, 401);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reply({ error: "Envoyez un document JSON." }, 415);
  }
  const raw = await readPayload(request);
  if (raw === undefined) return reply({ error: "Capture trop volumineuse. Limite de 1 Mo." }, 413);
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return reply({ error: `Capture invalide (${issue.path.join(".") || "JSON"}). ${issue.message}` }, 400);
  }
  const payload = parsed.data;
  const { track, country, topic } = payload;
  const scope = { track, country, topic };
  try {
    if (payload.target === "facebook_library" && payload.enrich) payload.items = await enrichMeta(payload, request.signal);
    const db = getSupabaseResearchClient();
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, error } = await db.from(workspaceTable).select("market,revision").match(scope).maybeSingle();
      if (error) throw error;
      const previous = data ? marketSchema.parse(data.market) : emptyMarket;
      const market = mergeImport(previous, payload);
      if (JSON.stringify(previous) === JSON.stringify(market)) {
        return reply({ imported: payload.items.length, scope, revision: data?.revision ?? 0, unchanged: true });
      }
      const revision = (data?.revision ?? 0) + 1;
      const next = { market, revision, receipt: crypto.randomUUID(), updated_at: new Date().toISOString() };
      const saved = data
        ? await db.from(workspaceTable).update(next).match({ ...scope, revision: data.revision }).select("revision").maybeSingle()
        : await db.from(workspaceTable).insert({ ...scope, ...next }).select("revision").single();
      if (saved.data) return reply({ imported: payload.items.length, scope, revision });
      if (saved.error && saved.error.code !== "23505") throw saved.error;
    }
    return reply({ error: "L’espace a changé pendant la capture. Réessayez l’envoi." }, 409);
  } catch (error) {
    console.error("Hunter extension import", error instanceof Error ? error.name : (error as { code?: string })?.code);
    return reply({ error: "La sauvegarde Hunter est indisponible. Vérifiez Supabase Research et la migration Hunter Phase 1." }, 503);
  }
}
