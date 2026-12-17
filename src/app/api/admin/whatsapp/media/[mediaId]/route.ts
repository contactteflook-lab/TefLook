import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";

const unavailable = "Ce fichier audio est introuvable ou a expiré sur WhatsApp.";
const failed = "Impossible de charger le fichier audio WhatsApp pour le moment.";
const cacheControl = "private, no-store";

function mediaError(error: string, status: number, contentRange?: string | null) {
  const headers = new Headers({ "Cache-Control": cacheControl });
  if (contentRange) headers.set("Content-Range", contentRange);
  return NextResponse.json({ error }, { status, headers });
}

function audioMime(value: unknown) {
  const mime = typeof value === "string" ? value.split(";", 1)[0].trim().toLowerCase() : "";
  return /^audio\/[a-z0-9.+-]+$/.test(mime) ? mime : null;
}

// Some media servers ignore Range. Stream the requested slice of a full response in that case.
function streamSlice(body: ReadableStream<Uint8Array>, start: number, end: number) {
  const reader = body.getReader();
  let offset = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (offset <= end) {
        const { done, value } = await reader.read();
        if (done) {
          controller.error(new Error("Incomplete WhatsApp audio response"));
          return;
        }
        const chunkStart = offset;
        offset += value.byteLength;
        if (offset <= start) continue;
        controller.enqueue(value.subarray(Math.max(0, start - chunkStart), end + 1 - chunkStart));
        if (offset > end) {
          controller.close();
          await reader.cancel();
        }
        return;
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ mediaId: string }> }) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) {
    auth.response.headers.set("Cache-Control", cacheControl);
    return auth.response;
  }
  if (!auth.isSuperAdmin && !auth.permissions.whatsapp_support.view) {
    return mediaError("Permission insuffisante.", 403);
  }

  const { mediaId } = await params;
  if (!/^\d{1,32}$/.test(mediaId)) return mediaError("Identifiant audio invalide.", 400);

  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneId) return mediaError(failed, 503);

  const version = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
  const metadataUrl = new URL(`https://graph.facebook.com/${version}/${mediaId}`);
  metadataUrl.searchParams.set("phone_number_id", phoneId);
  const requestedRange = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/i);
  const range = requestedRange && (requestedRange[1] || requestedRange[2]) ? requestedRange : null;
  const requestOptions = {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([req.signal, AbortSignal.timeout(30_000)]),
  } satisfies RequestInit;
  const authHeader = { Authorization: `Bearer ${token}` };

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const metadataResponse = await fetch(metadataUrl, { ...requestOptions, headers: authHeader });
      if (!metadataResponse.ok) {
        await metadataResponse.body?.cancel();
        return [400, 404, 410].includes(metadataResponse.status) ? mediaError(unavailable, 404) : mediaError(failed, 502);
      }
      const metadata: { url?: string; mime_type?: string; file_size?: number } = await metadataResponse.json();
      if (!metadata.url) return mediaError(unavailable, 404);
      const mime = audioMime(metadata.mime_type);
      if (!mime) return mediaError("Ce média WhatsApp n’est pas un fichier audio.", 415);

      const mediaUrl = new URL(metadata.url);
      if (mediaUrl.protocol !== "https:" || mediaUrl.port || mediaUrl.username || mediaUrl.password ||
          !/(^|\.)(facebook\.com|fbcdn\.net|fbsbx\.com)$/.test(mediaUrl.hostname)) {
        return mediaError(failed, 502);
      }

      const audio = await fetch(mediaUrl, {
        ...requestOptions,
        headers: { ...authHeader, "Accept-Encoding": "identity", ...(range ? { Range: range[0] } : {}) },
      });
      if (!audio.ok || !audio.body) {
        await audio.body?.cancel();
        if (audio.status === 404 && attempt === 0) continue;
        if ([404, 410].includes(audio.status)) return mediaError(unavailable, 404);
        if (audio.status === 416) return mediaError("Plage audio indisponible.", 416, audio.headers.get("content-range"));
        return mediaError(failed, 502);
      }

      const upstreamType = audio.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
      const contentEncoding = audio.headers.get("content-encoding");
      const contentRange = audio.headers.get("content-range");
      if ((upstreamType && upstreamType !== "application/octet-stream" && !audioMime(upstreamType)) ||
          (contentEncoding && contentEncoding !== "identity") || (audio.status === 206 && !contentRange)) {
        await audio.body.cancel();
        return mediaError(failed, 502);
      }

      const headers = new Headers({
        "Content-Type": mime,
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
      });
      const contentLength = audio.headers.get("content-length");
      if (contentLength) headers.set("Content-Length", contentLength);
      if (contentRange) headers.set("Content-Range", contentRange);
      const total = Number(contentLength ?? metadata.file_size);
      if (audio.status === 206 || (Number.isSafeInteger(total) && total > 0)) headers.set("Accept-Ranges", "bytes");

      if (range && audio.status === 200 && headers.has("Accept-Ranges")) {
        const [ , first, last ] = range;
        const start = first ? Number(first) : Math.max(0, total - Number(last));
        const end = first && last ? Math.min(Number(last), total - 1) : total - 1;
        if (start >= total || start > end) {
          await audio.body.cancel();
          return mediaError("Plage audio indisponible.", 416, `bytes */${total}`);
        }
        headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
        headers.set("Content-Length", String(end - start + 1));
        return new Response(streamSlice(audio.body, start, end), { status: 206, headers });
      }
      return new Response(audio.body, { status: audio.status, headers });
    }
  } catch {
    return mediaError(failed, 502);
  }
  return mediaError(unavailable, 404);
}
