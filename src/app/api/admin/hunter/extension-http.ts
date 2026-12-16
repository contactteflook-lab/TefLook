import { NextResponse } from "next/server";
import { extensionKey, validExtensionKey } from "./extension-import/key";

export const workspaceTable = "hunter_market_workspaces";

function extensionOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return origin && /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ? origin : null;
}

function headersFor(request: Request) {
  const origin = extensionOrigin(request);
  return {
    "Cache-Control": "private, no-store",
    Vary: "Origin",
    ...(origin && { "Access-Control-Allow-Origin": origin }),
  };
}

export function extensionReply(request: Request, body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: headersFor(request) });
}

export function extensionAuthError(request: Request) {
  if (request.headers.has("origin") && !extensionOrigin(request)) {
    return extensionReply(request, { error: "Origine refusée." }, 403);
  }
  if (!extensionKey()) {
    return extensionReply(request, { error: "EXTENSION_SYNC_SECRET doit être configurée sur le serveur TefLook." }, 503);
  }
  if (!validExtensionKey(request.headers.get("x-teflook-ext-key"))) {
    return extensionReply(request, { error: "Clé Extension invalide." }, 401);
  }
}

export function extensionOptions(request: Request, method: "GET" | "POST") {
  if (!extensionOrigin(request)) return new Response(null, { status: 403, headers: headersFor(request) });
  return new Response(null, { status: 204, headers: {
    ...headersFor(request),
    "Access-Control-Allow-Methods": `${method}, OPTIONS`,
    "Access-Control-Allow-Headers": "Content-Type, x-teflook-ext-key",
    "Access-Control-Max-Age": "600",
  } });
}
