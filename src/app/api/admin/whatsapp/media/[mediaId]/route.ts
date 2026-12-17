import { after, NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { readWhatsAppAudioFromR2, whatsappAudioSizeInR2 } from "@/lib/r2";
import { whatsappDb } from "@/lib/whatsapp-server";
import {
  archiveWhatsAppAudio, audioMime, failed, findWhatsAppAudio, openMetaAudio, unavailable, WhatsAppMediaError,
} from "../audio";

export const runtime = "nodejs";
export const maxDuration = 60;

const cacheControl = "private, no-store";
const rangeUnavailable = "Plage audio indisponible.";

function mediaError(error: string, status: number, contentRange?: string | null) {
  const headers = new Headers({ "Cache-Control": cacheControl });
  if (status === 416) headers.set("Accept-Ranges", "bytes");
  if (contentRange) headers.set("Content-Range", contentRange);
  return NextResponse.json({ error }, { status, headers });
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

function audioResponse(
  body: ReadableStream<Uint8Array>,
  mime: string,
  contentLength: string | null,
  contentRange: string | null,
  total: number,
  range: RegExpMatchArray | null,
) {
  const headers = new Headers({
    "Content-Type": mime,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  });
  if (contentLength) headers.set("Content-Length", contentLength);
  const knownSize = Number.isSafeInteger(total) && total > 0;
  if (contentRange || knownSize) headers.set("Accept-Ranges", "bytes");
  if (contentRange) {
    headers.set("Content-Range", contentRange);
    return new Response(body, { status: 206, headers });
  }
  if (range && knownSize) {
    const [, first, last] = range;
    const start = first ? Number(first) : Math.max(0, total - Number(last));
    const end = first && last ? Math.min(Number(last), total - 1) : total - 1;
    if (start >= total || start > end) {
      void body.cancel().catch(() => {});
      return mediaError(rangeUnavailable, 416, `bytes */${total}`);
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(streamSlice(body, start, end), { status: 206, headers });
  }
  return new Response(body, { headers });
}

async function streamArchivedAudio(key: string, range: RegExpMatchArray | null, signal: AbortSignal) {
  try {
    const object = await readWhatsAppAudioFromR2(key, range?.[0], signal);
    const body = object.Body?.transformToWebStream();
    if (!body) return mediaError(failed, 502);
    const mime = audioMime(object.ContentType);
    if (!mime || (object.$metadata.httpStatusCode === 206 && !object.ContentRange)) {
      await body.cancel();
      return mediaError(failed, 502);
    }
    return audioResponse(
      body, mime, object.ContentLength?.toString() ?? null, object.ContentRange ?? null,
      object.ContentLength ?? 0, range,
    );
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status !== 416) throw error;
    const size = await whatsappAudioSizeInR2(key, signal);
    return mediaError(rangeUnavailable, 416, size === undefined ? null : `bytes */${size}`);
  }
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

  const requestedRange = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/i);
  const range = requestedRange && (requestedRange[1] || requestedRange[2]) ? requestedRange : null;
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(30_000)]);

  try {
    const db = whatsappDb();
    const message = await findWhatsAppAudio(db, mediaId, signal);
    if (!message) return mediaError(unavailable, 404);
    if (message.audio_r2_key) {
      const keyPattern = new RegExp(`^whatsapp-audio/\\d{4}/(?:0[1-9]|1[0-2])/${mediaId}\\.[a-z0-9]+$`);
      if (!keyPattern.test(message.audio_r2_key)) return mediaError(failed, 502);
      return await streamArchivedAudio(message.audio_r2_key, range, signal);
    }

    const audio = await openMetaAudio(mediaId, signal, range?.[0]);
    const response = audioResponse(
      audio.body, audio.mime, audio.contentLength, audio.contentRange,
      Number(audio.contentLength ?? audio.fileSize), range,
    );
    // Playback may request a partial body. Backfill fetches a complete copy independently.
    if (response.ok) after(() => archiveWhatsAppAudio(db, mediaId));
    return response;
  } catch (error) {
    if (error instanceof WhatsAppMediaError) {
      return mediaError(error.message, error.status, error.contentRange);
    }
    return mediaError(failed, 502);
  }
}
