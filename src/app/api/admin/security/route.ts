import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { DEVICE_ID } from "@/lib/checkout-security";
import { normalizeSecurityIp } from "@/lib/security-identifiers";
import { blockType, securitySettingsInput } from "@/lib/security-settings";

const PAGE_SIZE = 50;
const noStore = { "Cache-Control": "private, no-store" };
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: noStore });
const denied = () => json({ error: "Permission insuffisante." }, 403);
const invalid = () => json({ error: "Vérifiez les informations saisies." }, 400);
const unavailable = () => json({ error: "Les données de sécurité sont indisponibles." }, 503);

const blockInput = z.union([
  z.object({ type: blockType, orderId: z.string().min(1).max(128) }),
  z.object({ type: blockType, value: z.string().trim().min(1).max(80), reason: z.string().trim().max(250).optional() }),
]);

function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  return !origin || origin === req.nextUrl.origin;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin) return denied();

  const page = Number(req.nextUrl.searchParams.get("page") ?? 0);
  if (!Number.isSafeInteger(page) || page < 0 || page > 1_000_000) return invalid();
  const db = createServiceRoleSupabaseClient();
  const [settings, blocks] = await Promise.all([
    db.from("security_settings").select("*").eq("id", true).single(),
    db.from("security_blocklist").select("id,type,value,reason,created_at")
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
  ]);
  if (settings.error || blocks.error) return unavailable();
  return json({ settings: settings.data, blocks: blocks.data.slice(0, PAGE_SIZE), hasNext: blocks.data.length > PAGE_SIZE });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin || !sameOrigin(req)) return denied();

  const input = securitySettingsInput.safeParse(await req.json().catch(() => null));
  if (!input.success) return invalid();
  const { error } = await createServiceRoleSupabaseClient().from("security_settings")
    .update(input.data).eq("id", true).select("id").single();
  return error ? unavailable() : json({ success: true });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!sameOrigin(req)) return denied();

  const input = blockInput.safeParse(await req.json().catch(() => null));
  if (!input.success) return invalid();
  const { type } = input.data;
  const fromOrder = "orderId" in input.data;
  if (!auth.isSuperAdmin && !(fromOrder && auth.permissions.orders.view && auth.permissions.orders.edit)) return denied();

  const db = createServiceRoleSupabaseClient();
  let raw: string | null;
  let reason: string | null;
  if ("orderId" in input.data) {
    const column = { phone: "customer_phone", ip: "client_ip", device: "client_device_id" }[type];
    const { data, error } = await db.from("orders").select(column).eq("id", input.data.orderId).maybeSingle();
    if (error) return unavailable();
    raw = (data as Record<string, string | null> | null)?.[column] ?? null;
    reason = `Commande #${input.data.orderId}`;
  } else {
    raw = input.data.value;
    reason = input.data.reason || null;
  }
  if (!raw) return invalid();

  let value: string | null;
  if (type === "phone") {
    const { data, error } = await db.rpc("normalize_security_phone", { raw });
    if (error) return unavailable();
    value = typeof data === "string" ? data : null;
  } else if (type === "ip") {
    value = normalizeSecurityIp(raw);
  } else {
    value = raw.toLowerCase();
    if (!DEVICE_ID.test(value)) return invalid();
  }
  if (!value) return invalid();
  const { error } = await db.from("security_blocklist")
    .upsert({ type, value, reason }, { onConflict: "type,value", ignoreDuplicates: true });
  return error ? unavailable() : json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin || !sameOrigin(req)) return denied();

  const id = z.string().uuid().safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return invalid();
  const { error } = await createServiceRoleSupabaseClient().from("security_blocklist").delete().eq("id", id.data);
  return error ? unavailable() : json({ success: true });
}
