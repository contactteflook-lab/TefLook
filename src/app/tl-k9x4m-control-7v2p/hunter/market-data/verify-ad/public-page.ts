import { Resolver } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { webUrl } from "../../market-ad-model";

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["168.63.129.16", 32], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) nonPublic.addSubnet(network, prefix);

const maxBytes = 1_500_000;
const globalIPv6 = new BlockList();
globalIPv6.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  nonPublic.addSubnet(network, prefix, "ipv6");
}

function publicAddress(address: string) {
  const family = isIP(address);
  if (family === 4 && !nonPublic.check(address)) return { address, family };
  if (family === 6 && globalIPv6.check(address, "ipv6") && !nonPublic.check(address, "ipv6")) return { address, family };
}

function publicHost(url: URL) {
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.port) return;
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (isIP(host)) return publicAddress(host) ? host : undefined;
  if (host.length > 253 || !/\.[a-z][a-z\d-]*$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|lan|home\.arpa|localdomain|test|invalid|example|onion)$/.test(host) ||
      host.split(".").some((label) => !/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(label))) return;
  return host;
}

async function resolvePublic(host: string, signal: AbortSignal) {
  if (isIP(host)) return publicAddress(host);
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const records = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    signal.throwIfAborted();
    const addresses = records.flatMap((result) => result.status === "fulfilled" ? result.value : []);
    const targets = addresses.map(publicAddress);
    if (targets.some((target) => !target)) return;
    return targets[0];
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

async function requestPinned(
  url: URL, host: string, address: string, signal: AbortSignal, headers: Record<string, string>,
) {
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    // On Node, connect to the validated IP while preserving the original Host and TLS identity.
    const request = send({
      hostname: address,
      servername: isIP(host) ? "" : host,
      path: url.pathname + url.search,
      signal,
      agent: false,
      headers: { ...headers, Host: url.host },
    }, resolve);
    request.on("error", reject);
    request.end();
  });
  const responseHeaders = new Headers();
  for (const name of ["location", "content-type", "content-length"]) {
    const value = response.headers[name];
    if (typeof value === "string") responseHeaders.set(name, value);
  }
  const status = response.statusCode ?? 502;
  if (status !== 200) {
    response.destroy();
    return { status, headers: responseHeaders, body: null };
  }
  const encoding = response.headers["content-encoding"];
  const decoder = encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress()
    : encoding === "deflate" ? createInflate() : undefined;
  if (decoder) {
    response.on("error", (error) => decoder.destroy(error));
    decoder.once("close", () => response.destroy());
    response.pipe(decoder);
  }
  const body = Readable.toWeb(decoder ?? response, { strategy: { highWaterMark: 1 } }) as ReadableStream<Uint8Array>;
  return { status, headers: responseHeaders, body };
}

export async function readPublicPage(initial: URL, allowed: (url: URL) => boolean = () => true,
  parentSignal?: AbortSignal, image = false) {
  const timeout = AbortSignal.timeout(8_000);
  const signal = parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;
  const workers = globalThis.navigator?.userAgent === "Cloudflare-Workers";
  const headers = {
    Accept: image ? "image/*" : "text/html,application/xhtml+xml",
    "User-Agent": "TefLook-Hunter/1.0",
    ...(image && { Range: "bytes=0-511" }),
  };
  let url = initial;
  for (let hop = 0; hop < 5; hop++) {
    signal.throwIfAborted();
    const host = publicHost(url);
    if (!host || !allowed(url)) break;
    const target = await resolvePublic(host, signal);
    signal.throwIfAborted();
    if (!target) break;

    // Global fetch on deployed Workers also blocks private destinations at connection time.
    const response = workers
      ? await fetch(url, { headers, signal, redirect: "manual", cache: "no-store" })
      : await requestPinned(url, host, target.address, signal, headers);
    const { status, body } = response;
    const type = response.headers.get("content-type") ?? "";
    if ([301, 302, 303, 307, 308].includes(status)) {
      await body?.cancel().catch(() => {});
      const location = response.headers.get("location");
      const next = location && webUrl(location, url);
      if (!next || (url.protocol === "https:" && next.protocol !== "https:")) break;
      url = next;
      continue;
    }
    if (image || status !== 200 || (type && !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type)) ||
        Number(response.headers.get("content-length")) > maxBytes) {
      await body?.cancel().catch(() => {});
      return { status, url, html: "", ...(image && { isImage: (status === 200 || status === 206) && /^image\//i.test(type) }) };
    }
    if (!body) return { status, url, html: "" };

    const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? "utf-8";
    let decoder: TextDecoder;
    try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
    const reader = body.getReader();
    let html = "";
    let remaining = maxBytes;
    try {
      while (remaining > 0) {
        const { value, done } = await reader.read();
        if (done) break;
        html += decoder.decode(value.subarray(0, remaining), { stream: true });
        remaining -= value.byteLength;
      }
      return { status, url, html: html + decoder.decode() };
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
  throw new Error("Destination unavailable");
}
