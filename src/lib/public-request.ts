import { NextResponse } from "next/server";

export type RequestLocale = "fr" | "ar";
const buckets = new Map<string, { count: number; expires: number }>();

export class PublicRequestError extends Error {
  constructor(
    readonly status: number,
    readonly fr: string,
    readonly ar: string,
  ) {
    super(fr);
  }
}

export function requestLocale(req: Request): RequestLocale {
  const requested = req.headers.get("x-teflook-locale");
  if (requested === "ar" || requested === "fr") return requested;
  return /^ar\b/i.test(req.headers.get("accept-language") ?? "") ? "ar" : "fr";
}

export function publicError(error: PublicRequestError, locale: RequestLocale) {
  return NextResponse.json(
    { error: locale === "ar" ? error.ar : error.fr },
    { status: error.status, headers: { "Cache-Control": "no-store" } },
  );
}

export function limitPublicRequests(req: Request, route: string, max: number, edgeIp?: string | null) {
  // Vercel supplies the edge address. Other proxies must overwrite X-Real-IP.
  const ip = (edgeIp ?? req.headers.get("x-vercel-forwarded-for") ??
    req.headers.get("x-real-ip") ?? "unknown").slice(0, 80);
  const key = `${route}:${ip}`;
  const now = Date.now();
  const prior = buckets.get(key);
  if (prior && prior.expires > now) {
    if (prior.count >= max) {
      const res = publicError(new PublicRequestError(
        429, "Trop de tentatives. Veuillez réessayer dans un instant.",
        "محاولات كثيرة. يرجى إعادة المحاولة بعد قليل.",
      ), requestLocale(req));
      res.headers.set("Retry-After", String(Math.ceil((prior.expires - now) / 1000)));
      return res;
    }
    prior.count++;
    return null;
  }
  if (buckets.size >= 4096) {
    for (const [id, bucket] of buckets) if (bucket.expires <= now) buckets.delete(id);
    if (buckets.size >= 4096) buckets.delete(buckets.keys().next().value!);
  }
  buckets.set(key, { count: 1, expires: now + 60_000 });
  return null;
}

export async function boundedBody(req: Request, maxBytes: number) {
  const tooLarge = new PublicRequestError(413, "Envoi trop volumineux.", "البيانات المرسلة كبيرة جداً.");
  if (Number(req.headers.get("content-length")) > maxBytes) throw tooLarge;
  const reader = req.body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  if (reader) {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => {});
          throw tooLarge;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  return new Response(new Blob(chunks), {
    headers: { "Content-Type": req.headers.get("content-type") ?? "" },
  });
}

export async function publicBody<T>(req: Request, maxBytes: number, parse: (body: Response) => Promise<T>) {
  const body = await boundedBody(req, maxBytes);
  try {
    return await parse(body);
  } catch {
    throw new PublicRequestError(400, "Données invalides.", "البيانات غير صالحة.");
  }
}
