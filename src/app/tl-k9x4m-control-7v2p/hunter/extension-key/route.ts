import type { NextRequest } from "next/server";
import { extensionKey } from "@/app/api/admin/hunter/extension-import/key";
import { json, marketAccess } from "../market-data/access";

export async function POST(request: NextRequest) {
  const access = await marketAccess(request, true);
  if (!access.authorized) return access.response;
  const key = extensionKey();
  return key ? json({ key }) : json({ error: "Configurez EXTENSION_SYNC_SECRET sur le serveur TefLook." }, 503);
}
