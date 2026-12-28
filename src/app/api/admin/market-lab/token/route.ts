import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { digest, errorResponse, json, labAccess, researchDb, tables } from "@/lib/market-lab/server";

export async function POST(req: NextRequest) {
  try {
    const access = await labAccess(req, true);
    if (access instanceof Response) return access;
    const token = `mlig_${randomBytes(32).toString("base64url")}`;
    const expiresAt = new Date(Date.now() + 24 * 3_600_000).toISOString();
    const { error } = await researchDb().from(tables.tokens).upsert({
      digest: digest(token), created_by: access.userId, expires_at: expiresAt,
    }, { onConflict: "created_by" });
    if (error) throw error;
    return json({ token, expiresAt }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const access = await labAccess(req, true);
    if (access instanceof Response) return access;
    const { error } = await researchDb().from(tables.tokens).delete().eq("created_by", access.userId);
    if (error) throw error;
    return json({ revoked: true });
  } catch (error) {
    return errorResponse(error);
  }
}
