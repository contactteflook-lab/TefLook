import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { emptyMarket, marketSchema } from "@/app/tl-k9x4m-control-7v2p/hunter/market-model";
import { checkProduct } from "@/app/tl-k9x4m-control-7v2p/hunter/market-data/verify-ad/check";
import { extensionAuthError, extensionOptions, extensionReply, workspaceTable } from "../extension-http";
import { ecommerceDecisions } from "./ecommerce";
import { mergeImport, payloadSchema, type Payload } from "./payload";

export const runtime = "nodejs";

const maxBytes = 1_000_000;

export function OPTIONS(request: Request) {
  return extensionOptions(request, "POST");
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
  const reply = (body: unknown, status = 200) => extensionReply(request, body, status);
  const denied = extensionAuthError(request);
  if (denied) return denied;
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
  let filteredOut: number | undefined;
  try {
    if ((payload.target === "facebook_library" || payload.target === "tiktok_ads") && payload.filterEcommerceOnly) {
      try {
        const keep = await ecommerceDecisions(payload, request.signal);
        const originalCount = payload.items.length;
        if (payload.target === "facebook_library") payload.items = payload.items.filter((_, index) => keep[index]);
        else payload.items = payload.items.filter((_, index) => keep[index]);
        filteredOut = originalCount - payload.items.length;
      } catch (error) {
        console.error("Hunter extension Gemini filter", error instanceof Error ? error.name : undefined);
        return reply({ error: "Le filtre Gemini est indisponible ou a renvoyé une réponse invalide. Réessayez l’envoi." }, 503);
      }
    }
    if (payload.target === "facebook_library" && payload.enrich) payload.items = await enrichMeta(payload, request.signal);
    const db = getSupabaseResearchClient();
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, error } = await db.from(workspaceTable).select("market,revision").match(scope).maybeSingle();
      if (error) throw error;
      const previous = data ? marketSchema.parse(data.market) : emptyMarket;
      const market = mergeImport(previous, payload);
      if (JSON.stringify(previous) === JSON.stringify(market)) {
        return reply({ imported: payload.items.length, filteredOut, scope, revision: data?.revision ?? 0, unchanged: true });
      }
      const revision = (data?.revision ?? 0) + 1;
      const next = { market, revision, receipt: crypto.randomUUID(), updated_at: new Date().toISOString() };
      const saved = data
        ? await db.from(workspaceTable).update(next).match({ ...scope, revision: data.revision }).select("revision").maybeSingle()
        : await db.from(workspaceTable).insert({ ...scope, ...next }).select("revision").single();
      if (saved.data) return reply({ imported: payload.items.length, filteredOut, scope, revision });
      if (saved.error && saved.error.code !== "23505") throw saved.error;
    }
    return reply({ error: "L’espace a changé pendant la capture. Réessayez l’envoi." }, 409);
  } catch (error) {
    console.error("Hunter extension import", error instanceof Error ? error.name : (error as { code?: string })?.code);
    return reply({ error: "La sauvegarde Hunter est indisponible. Vérifiez Supabase Research et la migration Hunter Phase 1." }, 503);
  }
}
