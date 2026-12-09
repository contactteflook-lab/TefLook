import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { AI_BRIDGE_SCOPES } from "@/lib/ai-bridge";
import {
  AI_BRIDGE_NO_STORE,
  readAiBridgePermissions,
  respondWithAiBridgeSnapshot,
  saveAiBridgePermission,
} from "@/lib/ai-bridge-server";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: AI_BRIDGE_NO_STORE });
}

async function requireBridgeAdmin(request: NextRequest) {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) {
    auth.response.headers.set("Cache-Control", AI_BRIDGE_NO_STORE["Cache-Control"]);
    return auth.response;
  }
  if (!auth.isSuperAdmin) return json({ error: "Accès réservé aux administrateurs principaux." }, 403);
}

export async function GET(request: NextRequest) {
  const denied = await requireBridgeAdmin(request);
  if (denied) return denied;

  if (request.nextUrl.searchParams.get("preview") === "1") {
    return respondWithAiBridgeSnapshot();
  }

  try {
    return json(await readAiBridgePermissions());
  } catch {
    return json({ error: "Autorisations indisponibles." }, 503);
  }
}

export async function PATCH(request: NextRequest) {
  const denied = await requireBridgeAdmin(request);
  if (denied) return denied;

  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ error: "Une requête JSON est requise." }, 415);
  }

  const body = await request.json().catch(() => null);
  const key = AI_BRIDGE_SCOPES.find((scope) => scope === body?.key);
  const enabled = body?.enabled;
  if (!key || typeof enabled !== "boolean") {
    return json({ error: "Autorisation invalide." }, 400);
  }

  try {
    await saveAiBridgePermission(key, enabled);
    return json({ key, enabled });
  } catch {
    return json({ error: "Impossible d’enregistrer l’autorisation." }, 503);
  }
}
