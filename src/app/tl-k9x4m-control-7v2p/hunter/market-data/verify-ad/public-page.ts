import { Resolver } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { webUrl } from "../../market-ad-model";

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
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

async function resolvePublic(host: string, signal: AbortSignal) {
  if (isIP(host)) return publicAddress(host);
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const records = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    for (const result of records) {
      if (result.status !== "fulfilled") continue;
      for (const address of result.value) {
        const target = publicAddress(address);
        if (target) return target;
      }
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function readPublicPage(initial: URL, allowed: (url: URL) => boolean = () => true,
  parentSignal?: AbortSignal, image = false) {
  const timeout = AbortSignal.timeout(8_000);
  const signal = parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;
  let url = initial;
  for (let hop = 0; hop < 5; hop++) {
    signal.throwIfAborted();
    // Resolve each destination once and pin the connection to that address, including redirects.
    const host = url.hostname.replace(/^\[|\]$|\.$/g, "");
    if (!allowed(url) || url.port || (!isIP(host) && !host.includes(".")) || /\.(?:localhost|local|internal|lan|home\.arpa)$/i.test(host)) break;
    const target = await resolvePublic(host, signal);
    signal.throwIfAborted();
    if (!target) break;

    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const response = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
      const request = send(url, {
        signal, agent: false, family: target.family,
        lookup: (_host, _options, callback) => callback(null, target.address, target.family),
        headers: { Accept: image ? "image/*" : "text/html,application/xhtml+xml", "User-Agent": "TefLook-Hunter/1.0",
          ...(image && { Range: "bytes=0-511" }) },
      }, resolve);
      request.on("error", reject);
      request.end();
    });
    const status = response.statusCode ?? 0;
    const type = response.headers["content-type"] ?? "";
    if ([301, 302, 303, 307, 308].includes(status)) {
      const next = response.headers.location && webUrl(response.headers.location, url);
      response.destroy();
      if (!next || (url.protocol === "https:" && next.protocol !== "https:")) break;
      url = next;
      continue;
    }
    if (image) {
      response.destroy();
      return { status, url, html: "", isImage: (status === 200 || status === 206) && /^image\//i.test(type) };
    }
    if (status !== 200 || (type && !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type))) {
      response.destroy();
      return { status, url, html: "" };
    }

    const encoding = response.headers["content-encoding"];
    const decoder = encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress()
      : encoding === "deflate" ? createInflate() : undefined;
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      const stream = decoder ? response.pipe(decoder) : response;
      if (decoder) response.on("error", (error) => decoder.destroy(error));
      for await (const chunk of stream) {
        const bytes = Buffer.from(chunk);
        chunks.push(bytes.subarray(0, maxBytes - length));
        length += bytes.length;
        if (length >= maxBytes) break;
      }
    } finally {
      response.destroy();
      decoder?.destroy();
    }
    const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? "utf-8";
    let decoderText: TextDecoder;
    try { decoderText = new TextDecoder(charset); } catch { decoderText = new TextDecoder(); }
    return { status, url, html: decoderText.decode(Buffer.concat(chunks)) };
  }
  throw new Error("Destination unavailable");
}
