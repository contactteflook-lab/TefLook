import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { emptyMarket, marketSchema, researchImageUrl, researchSectionKeys, unique,
  type ResearchDetails } from "@/app/tl-k9x4m-control-7v2p/hunter/market-model";
import { appendResearchImport, mapResearchRows, researchContextKeywords } from "@/app/tl-k9x4m-control-7v2p/hunter/market-research-import";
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
      images: item.images.length ? item.images : (product.images ?? []).filter((url) => researchImageUrl(url, true)).slice(0, 3),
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
  const items = payload.target === "research_details" ? [] : payload.items;
  const researchItems = payload.target === "research_details" ? payload.items : undefined;
  const hasResearch = Boolean(payload.research_details || researchItems);
  const itemKeywords = unique(items.flatMap((item) => item.keyword ? [item.keyword] : []));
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
    if (payload.target === "facebook_library" && payload.enrich && globalThis.navigator?.userAgent !== "Cloudflare-Workers") {
      payload.items = await enrichMeta(payload, request.signal);
    }
    const db = getSupabaseResearchClient();
    for (let attempt = 0; attempt < 5; attempt++) {
      const table = db.from(workspaceTable);
      const read = hasResearch ? table.select("market,revision,research_details") : table.select("market,revision");
      const { data, error } = await read.match(scope).maybeSingle();
      if (error) throw error;
      const storedRevision = data?.revision ?? 0;
      if (payload.revision !== undefined && storedRevision !== payload.revision) {
        return reply({ error: "La révision Hunter a changé. Actualisez la file avant de renvoyer la capture.", revision: storedRevision }, 409);
      }
      const previous = data ? marketSchema.parse(data.market) : emptyMarket;
      const market = payload.target === "research_details" ? previous : mergeImport(previous, payload);
      const marketChanged = JSON.stringify(previous) !== JSON.stringify(market);
      const sectionCounts: Partial<Record<(typeof researchSectionKeys)[number], number>> = {};
      let details = data && "research_details" in data ? data.research_details as ResearchDetails | null : null;
      let added = 0;
      if (hasResearch) {
        const keywords = payload.keywords ?? (itemKeywords.length ? itemKeywords : researchContextKeywords(market));
        for (const section of researchSectionKeys) {
          const rows = payload.research_details?.[section] ?? [];
          const incoming = researchItems
            ? researchItems.flatMap((item) => mapResearchRows(section, item.research_details[section] ?? [], scope, [item.keyword], "extension"))
            : mapResearchRows(section, rows, scope, keywords, "extension");
          if (!incoming.length) continue;
          const result = appendResearchImport(details, section, incoming);
          details = result.details;
          sectionCounts[section] = result.added;
          added += result.added;
        }
      }
      const result = {
        target: payload.target,
        imported: payload.target === "research_details" ? added : payload.items.length,
        ...(hasResearch && { researchImported: sectionCounts }),
        filteredOut, scope,
      };
      if (!marketChanged && !added) return reply({ ...result, revision: storedRevision, unchanged: true });
      const revision = storedRevision + 1;
      const next = {
        ...(marketChanged && { market }),
        ...(added > 0 && { research_details: details }),
        revision, receipt: crypto.randomUUID(), updated_at: new Date().toISOString(),
      };
      const saved = data
        ? await db.from(workspaceTable).update(next).match({ ...scope, revision: storedRevision }).select("revision").maybeSingle()
        : await db.from(workspaceTable).insert({ ...scope, ...next, market }).select("revision").single();
      if (saved.data) return reply({ ...result, revision });
      if (saved.error && saved.error.code !== "23505") throw saved.error;
    }
    return reply({ error: "L’espace a changé pendant la capture. Réessayez l’envoi." }, 409);
  } catch (error) {
    console.error("Hunter extension import", error instanceof Error ? error.name : (error as { code?: string })?.code);
    return reply({ error: "La sauvegarde Hunter est indisponible. Vérifiez Supabase Research et la migration Hunter Phase 1." }, 503);
  }
}
