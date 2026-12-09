import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { AI_BRIDGE_NO_STORE, respondWithAiBridgeSnapshot } from "@/lib/ai-bridge-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.AI_BRIDGE_SECRET;
  const token = request.headers.get("authorization")?.match(/^Bearer ([^\s,]+)$/i)?.[1];
  if (!secret?.trim() || !token || !timingSafeEqual(
    createHash("sha256").update(token).digest(),
    createHash("sha256").update(secret).digest()
  )) {
    return NextResponse.json({ error: "Unauthorized" }, {
      status: 401,
      headers: { ...AI_BRIDGE_NO_STORE, "WWW-Authenticate": "Bearer" },
    });
  }

  return respondWithAiBridgeSnapshot();
}
