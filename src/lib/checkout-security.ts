import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";
import { publicError, PublicRequestError, requestLocale } from "@/lib/public-request";

const DEVICE_COOKIE = "__Host-teflook-device";
export const DEVICE_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;
const CRAWLER = /\b(?:googlebot[\w-]*|adsbot-google[\w-]*|bingbot|facebookexternalhit|meta-externalagent|tiktok[\w-]*|bytespider)\b/i;
const STATIC_FILE = /\.(?:avif|css|gif|ico|jpe?g|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|wasm|webm|webmanifest|webp|woff2?)$/i;

type CountryPolicy = {
  country_restriction_enabled: boolean;
  country_restriction_mode: "checkout_only" | "full_site";
  allowed_countries: string[];
};

let cachedPolicy: CountryPolicy | null = null;
let expiresAt = 0;

// Fetch context is isolate-local on Workers. Keep only resolved data across requests.
async function countryPolicy() {
  if (Date.now() < expiresAt) return cachedPolicy;
  try {
    const { data, error } = await createServiceRoleSupabaseClient().from("security_settings")
      .select("country_restriction_enabled,country_restriction_mode,allowed_countries")
      .eq("id", true).abortSignal(AbortSignal.timeout(2000)).single();
    if (!error) {
      cachedPolicy = data as CountryPolicy;
      expiresAt = Date.now() + 60_000;
      return cachedPolicy;
    }
  } catch {
    // A settings outage must not interrupt the storefront. Keep the last known policy.
  }
  expiresAt = Date.now() + 5_000;
  return cachedPolicy;
}

export function clientCountry(req: Request) {
  const country = req.headers.get("cf-ipcountry")?.trim().toUpperCase();
  return country && COUNTRY_CODE.test(country) && country !== "XX" ? country : null;
}

export function checkoutDevice(req: NextRequest) {
  const cookie = req.cookies.get(DEVICE_COOKIE)?.value;
  if (cookie && DEVICE_ID.test(cookie)) {
    return { id: cookie, setCookie: (response: NextResponse) => response };
  }
  const id = crypto.randomUUID();
  return {
    id,
    setCookie(response: NextResponse) {
      response.cookies.set(DEVICE_COOKIE, id, {
        httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 90,
      });
      return response;
    },
  };
}

function isVerifiedCrawler(req: NextRequest) {
  if (!CRAWLER.test(req.headers.get("user-agent") ?? "")) return false;
  try {
    const { cf, env } = getCloudflareContext();
    if ((cf as { botManagement?: { verifiedBot?: boolean } } | undefined)?.botManagement?.verifiedBot === true) {
      return true;
    }
    // Free zones can stamp a shared secret on requests matching cf.client.bot.
    const token = (env as { TEFLOOK_CRAWLER_HEADER_TOKEN?: string }).TEFLOOK_CRAWLER_HEADER_TOKEN;
    return Boolean(token && ["teflook.com", "www.teflook.com"].includes(req.nextUrl.hostname) &&
      req.headers.get("x-teflook-verified-bot") === token);
  } catch {
    // Local Next.js does not provide a Cloudflare request context.
    return false;
  }
}

export async function enforceCountry(req: NextRequest, publicApi: boolean) {
  const { pathname } = req.nextUrl;
  const api = pathname.startsWith("/api/");
  if (pathname === ADMIN_BASE_PATH || pathname.startsWith(`${ADMIN_BASE_PATH}/`) ||
      pathname.startsWith("/api/webhooks/") || (api && !publicApi) ||
      pathname === "/api/cron/whatsapp-followups" ||
      /^\/api\/orders\/[^/]+\/whatsapp-image$/.test(pathname) ||
      ["/robots.txt", "/sitemap.xml", "/llms.txt"].includes(pathname) ||
      /^\/(?:_next|images|uploads)\//.test(pathname) ||
      (pathname.lastIndexOf("/") === 0 && STATIC_FILE.test(pathname))) {
    return null;
  }

  const policy = await countryPolicy();
  const checkout = req.method === "POST" && ["/api/orders", "/api/coupons/validate"].includes(pathname);
  if (!policy?.country_restriction_enabled || (policy.country_restriction_mode === "checkout_only" && !checkout) ||
      policy.allowed_countries.includes(clientCountry(req) ?? "") || isVerifiedCrawler(req)) return null;

  const restriction = new PublicRequestError(403, "Ce service n’est pas disponible dans votre pays.",
    "هذه الخدمة غير متاحة في بلدك.");
  const locale = requestLocale(req);
  if (api) return publicError(restriction, locale);
  return new NextResponse(restriction[locale], {
    status: 403, headers: { "Cache-Control": "private, no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}
