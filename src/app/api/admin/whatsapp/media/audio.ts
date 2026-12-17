import { uploadWhatsAppAudioToR2 } from "@/lib/r2";
import { checkDb, type WhatsAppDb } from "@/lib/whatsapp-server";

const maxAudioBytes = 16 * 1024 * 1024;
const extensions: Record<string, string> = {
  "audio/aac": "aac",
  "audio/amr": "amr",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

export const unavailable = "Ce fichier audio est introuvable ou a expiré sur WhatsApp.";
export const failed = "Impossible de charger le fichier audio WhatsApp pour le moment.";

export class WhatsAppMediaError extends Error {
  constructor(message: string, readonly status: number, readonly contentRange?: string | null) {
    super(message);
  }
}

export function audioMime(value: unknown) {
  const mime = typeof value === "string" ? value.split(";", 1)[0].trim().toLowerCase() : "";
  return /^audio\/[a-z0-9.+-]+$/.test(mime) ? mime : null;
}

export async function openMetaAudio(mediaId: string, signal: AbortSignal, range?: string) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneId) throw new WhatsAppMediaError(failed, 503);

  const version = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
  const metadataUrl = new URL(`https://graph.facebook.com/${version}/${mediaId}`);
  metadataUrl.searchParams.set("phone_number_id", phoneId);
  const options = { cache: "no-store", redirect: "error", signal } satisfies RequestInit;
  const auth = { Authorization: `Bearer ${token}` };

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(metadataUrl, { ...options, headers: auth });
    if (!response.ok) {
      await response.body?.cancel();
      if ([400, 404, 410].includes(response.status)) throw new WhatsAppMediaError(unavailable, 404);
      throw new WhatsAppMediaError(failed, 502);
    }
    const metadata: { url?: string; mime_type?: string; file_size?: number } = await response.json();
    if (!metadata.url) throw new WhatsAppMediaError(unavailable, 404);
    const mime = audioMime(metadata.mime_type);
    if (!mime) throw new WhatsAppMediaError("Ce média WhatsApp n’est pas un fichier audio.", 415);

    const mediaUrl = new URL(metadata.url);
    if (mediaUrl.protocol !== "https:" || mediaUrl.port || mediaUrl.username || mediaUrl.password ||
        !/(^|\.)(facebook\.com|fbcdn\.net|fbsbx\.com)$/.test(mediaUrl.hostname)) {
      throw new WhatsAppMediaError(failed, 502);
    }

    const audio = await fetch(mediaUrl, {
      ...options,
      headers: { ...auth, "Accept-Encoding": "identity", ...(range ? { Range: range } : {}) },
    });
    if (!audio.ok || !audio.body) {
      await audio.body?.cancel();
      if (audio.status === 404 && attempt === 0) continue;
      if ([404, 410].includes(audio.status)) throw new WhatsAppMediaError(unavailable, 404);
      if (audio.status === 416) {
        throw new WhatsAppMediaError("Plage audio indisponible.", 416, audio.headers.get("content-range"));
      }
      throw new WhatsAppMediaError(failed, 502);
    }

    const upstreamType = audio.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    const encoding = audio.headers.get("content-encoding");
    const contentRange = audio.headers.get("content-range");
    if ((upstreamType && upstreamType !== "application/octet-stream" && !audioMime(upstreamType)) ||
        (encoding && encoding !== "identity") || (audio.status === 206 && !contentRange)) {
      await audio.body.cancel();
      throw new WhatsAppMediaError(failed, 502);
    }
    return {
      body: audio.body,
      mime,
      status: audio.status,
      contentRange,
      contentLength: audio.headers.get("content-length"),
      fileSize: metadata.file_size,
    };
  }
  throw new WhatsAppMediaError(unavailable, 404);
}

export async function findWhatsAppAudio(db: WhatsAppDb, mediaId: string, signal: AbortSignal, metaMessageId?: string) {
  const query = db.from("whatsapp_messages").select("id,created_at,audio_r2_key")
    .eq("direction", "inbound").eq("audio_metadata->>media_id", mediaId);
  if (metaMessageId) query.eq("meta_message_id", metaMessageId);
  const { data, error } = await query.order("audio_r2_key", { nullsFirst: false })
    .order("created_at", { ascending: false }).limit(1).abortSignal(signal).maybeSingle();
  checkDb(error);
  return data;
}

export async function archiveWhatsAppAudio(db: WhatsAppDb, mediaId: string, metaMessageId?: string) {
  try {
    const signal = AbortSignal.timeout(12_000);
    const message = await findWhatsAppAudio(db, mediaId, signal, metaMessageId);
    if (!message || message.audio_r2_key) return;

    const audio = await openMetaAudio(mediaId, signal);
    if (audio.status !== 200 || audio.contentRange || Number(audio.contentLength) > maxAudioBytes ||
        Number(audio.fileSize) > maxAudioBytes) {
      await audio.body.cancel();
      throw new Error("Invalid WhatsApp audio archive size");
    }

    const reader = audio.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxAudioBytes) {
          await reader.cancel();
          throw new Error("WhatsApp audio archive exceeds size limit");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (!size || (audio.contentLength && size !== Number(audio.contentLength)) ||
        (audio.fileSize && size !== Number(audio.fileSize))) {
      throw new Error("Incomplete WhatsApp audio archive");
    }

    const month = new Date(message.created_at).toISOString().slice(0, 7).replace("-", "/");
    const extension = extensions[audio.mime] ?? "bin";
    const key = `whatsapp-audio/${month}/${mediaId}.${extension}`;
    await uploadWhatsAppAudioToR2(key, Buffer.concat(chunks, size), audio.mime, signal);
    const { error } = await db.from("whatsapp_messages").update({ audio_r2_key: key })
      .eq("id", message.id).is("audio_r2_key", null).abortSignal(signal);
    checkDb(error);
  } catch (error) {
    console.warn("WhatsApp audio archival failed", error instanceof WhatsAppMediaError
      ? `Meta HTTP ${error.status}` : error instanceof Error ? error.name : "unknown");
  }
}
