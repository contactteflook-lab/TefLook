import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { ADMIN_AI_EXPERTS_PATH } from "@/lib/admin-config";
import { canAccessAdminPath } from "@/lib/admin-rbac";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

export async function GET(request: NextRequest) {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) return auth.response;

  if (!canAccessAdminPath(ADMIN_AI_EXPERTS_PATH, auth.permissions, auth.isSuperAdmin)) {
    return NextResponse.json({ error: "AI Experts Team access is required." }, { status: 403, headers });
  }

  const secret = process.env.AI_BRIDGE_SECRET;
  const hubUrl = process.env.AI_EXPERTS_HUB_URL;
  const chatUrl = hubUrl && URL.canParse(hubUrl) ? new URL(hubUrl) : null;
  const isLocalHttp = chatUrl?.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(chatUrl.hostname);

  if (!secret || !chatUrl || chatUrl.username || chatUrl.password ||
      (chatUrl.protocol !== "https:" && !isLocalHttp)) {
    return NextResponse.json({ error: "AI Experts Hub is not configured." }, { status: 503, headers });
  }

  const claims = {
    sub: auth.userId,
    email: auth.email,
    role: auth.isSuperAdmin ? "super_admin" : auth.role,
    exp: Math.floor(Date.now() / 1000) + 5 * 60,
  };
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  chatUrl.pathname = `${chatUrl.pathname.replace(/\/+$/, "")}/chat`;
  chatUrl.search = "";
  chatUrl.hash = "";
  chatUrl.searchParams.set("token", `${payload}.${signature}`);

  // Issue a fresh assertion when the fallback is opened after the iframe token expires.
  if (request.nextUrl.searchParams.get("open") === "1") {
    return NextResponse.redirect(chatUrl, { status: 303, headers });
  }

  return NextResponse.json({ iframeUrl: chatUrl.toString() }, { headers });
}
