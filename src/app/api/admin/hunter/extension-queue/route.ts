import { z } from "zod";
import { getSupabaseResearchClient } from "@/lib/supabase-research";
import { adTargets } from "@/app/tl-k9x4m-control-7v2p/hunter/market-ad-targets";
import { emptyMarket, marketSchema, scopeSchema } from "@/app/tl-k9x4m-control-7v2p/hunter/market-model";
import { extensionAuthError, extensionOptions, extensionReply, workspaceTable } from "../extension-http";

export const runtime = "nodejs";

const querySchema = scopeSchema.extend({
  target: z.enum(["facebook_library", "tiktok_ads"]),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100)).default("20"),
});

export function OPTIONS(request: Request) {
  return extensionOptions(request, "GET");
}

export async function GET(request: Request) {
  const denied = extensionAuthError(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const topic = params.get("topic")?.trim().toLowerCase();
  const parsed = querySchema.safeParse({
    track: params.get("track"), country: params.get("country")?.trim().toUpperCase(),
    topic: topic === "mix e-commerce" ? "mixed" : topic,
    target: params.get("target"), limit: params.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return extensionReply(request, { error: `Paramètre invalide (${parsed.error.issues[0].path.join(".")}).` }, 400);
  }
  const { target, limit, ...scope } = parsed.data;
  try {
    const { data, error } = await getSupabaseResearchClient().from(workspaceTable).select("market").match(scope).maybeSingle();
    if (error) throw error;
    const market = data ? marketSchema.parse(data.market) : emptyMarket;
    const targets = adTargets(market, target === "facebook_library" ? "facebook" : "tiktok", scope.country,
      { mode: "top", limit, capturedOnly: true });
    return extensionReply(request, { keywords: targets.map(({ request }) => request.keyword) });
  } catch (error) {
    console.error("Hunter extension queue", error instanceof Error ? error.name : (error as { code?: string })?.code);
    return extensionReply(request, { error: "La file FILTRE est indisponible. Vérifiez Supabase Research." }, 503);
  }
}
