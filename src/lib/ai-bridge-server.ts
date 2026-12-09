import { NextResponse } from "next/server";
import { AI_BRIDGE_SCOPES, type AiBridgePermissions, type AiBridgeScope } from "@/lib/ai-bridge";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";

export const AI_BRIDGE_NO_STORE = { "Cache-Control": "private, no-store" };

function getBridgeDatabase() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new Error("AI bridge requires a Supabase service role key");
  }
  return createServiceRoleSupabaseClient();
}

export async function readAiBridgePermissions(): Promise<AiBridgePermissions> {
  const { data, error } = await getBridgeDatabase()
    .from("ai_bridge_permissions")
    .select("key, enabled");
  if (error) throw error;

  return {
    orders_cod: data.some((row) => row.key === "orders_cod" && row.enabled === true),
    products_margins: data.some((row) => row.key === "products_margins" && row.enabled === true),
    traffic_analytics: data.some((row) => row.key === "traffic_analytics" && row.enabled === true),
  };
}

export async function saveAiBridgePermission(key: AiBridgeScope, enabled: boolean) {
  const { error } = await getBridgeDatabase()
    .from("ai_bridge_permissions")
    .upsert({ key, enabled, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw error;
}

export async function respondWithAiBridgeSnapshot() {
  try {
    const { data, error } = await getBridgeDatabase().rpc("ai_bridge_snapshot");
    if (error) throw error;
    // Forward only the recognized scope keys from the aggregate-only RPC.
    const snapshot = Object.fromEntries(
      AI_BRIDGE_SCOPES.filter((key) => Object.hasOwn(data, key)).map((key) => [key, data[key]])
    );
    return NextResponse.json(snapshot, { headers: AI_BRIDGE_NO_STORE });
  } catch {
    return NextResponse.json({ error: "Snapshot unavailable" }, {
      status: 503,
      headers: AI_BRIDGE_NO_STORE,
    });
  }
}
