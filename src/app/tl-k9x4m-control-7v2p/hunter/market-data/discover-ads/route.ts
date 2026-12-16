import type { NextRequest } from "next/server";
import { z } from "zod";
import { adDiscoveryBatchSize, adDiscoveryTimeoutMs, adKeyword } from "../../market-ad-model";
import { scopeSchema } from "../../market-model";
import { json, marketAccess } from "../access";
import { discoverFacebook } from "./facebook";
import { discoverTikTok } from "./tiktok";

export const runtime = "nodejs";
export const maxDuration = 10;

const input = z.object({
  platform: z.enum(["tiktok", "facebook"]),
  keywords: z.array(adKeyword).min(1).max(adDiscoveryBatchSize),
  scope: scopeSchema,
});

export async function POST(request: NextRequest) {
  const access = await marketAccess(request, true);
  if (!access.authorized) return access.response;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Recherche publicitaire invalide." }, 400);
  const { platform, keywords, scope } = parsed.data;
  const timeout = AbortSignal.timeout(adDiscoveryTimeoutMs);
  const signal = AbortSignal.any([timeout, request.signal]);
  const discover = platform === "tiktok" ? discoverTikTok : discoverFacebook;
  const results = await Promise.all(keywords.map(async (keyword) => {
    try {
      return await discover(keyword, scope.country, signal);
    } catch {
      return { ads: [], notice: "Une source publicitaire n’a pas répondu pour un mot-clé." };
    }
  }));
  return json({ results, notice: timeout.aborted ? "Délai des sources publicitaires atteint pour ce lot." : undefined });
}
