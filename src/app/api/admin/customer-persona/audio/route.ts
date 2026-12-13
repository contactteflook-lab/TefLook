import { NextRequest } from "next/server";
import { PERSONA_AUDIO_MAX_BYTES } from "@/lib/customer-persona";
import { audioMimeByExtension, limitObservationText, matchesAudioFormat, transcribeCustomerAudio } from "@/lib/customer-persona-ingestion";
import { json, withPersonaAccess } from "@/lib/customer-persona-server";

export const runtime = "nodejs";
export const maxDuration = 60;

export function POST(req: NextRequest) {
  return withPersonaAccess(req, true, async (db) => {
    const tooLarge = () => json({ error: "L’audio doit faire au maximum 4 Mo." }, 413);
    if (Number(req.headers.get("content-length")) > PERSONA_AUDIO_MAX_BYTES + 64 * 1024) return tooLarge();
    const form = await req.formData().catch(() => null);
    const file = form?.get("audio");
    if (!(file instanceof File) || !file.size || form?.getAll("audio").length !== 1) {
      return json({ error: "Sélectionnez un fichier audio ou enregistrez un message vocal." }, 400);
    }
    if (file.size > PERSONA_AUDIO_MAX_BYTES) return tooLarge();
    const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
    const mimeType = audioMimeByExtension[extension];
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!mimeType || !matchesAudioFormat(bytes, mimeType)) {
      return json({ error: "Format audio invalide. Formats acceptés : MP3, OGG, Opus, M4A, WAV et WebM." }, 415);
    }
    if (!process.env.GEMINI_API_KEY?.trim()) return json({ error: "Gemini n’est pas configuré." }, 503);

    const result = await transcribeCustomerAudio(bytes, mimeType, true);
    if (!result) return json({ error: "Gemini n’a pas pu traiter cet audio. Réessayez." }, 502);
    if (!result.transcript) return json({ error: "Aucune parole intelligible dans cet audio." }, 422);

    const insights = result.insights ? `Observations client\n${limitObservationText(result.insights, 3500)}\n\n` : "";
    const transcript = `${insights}Transcription\n${result.transcript}`;
    const content = transcript.length > 8000 ? `${limitObservationText(transcript, 7970)}\n[Transcription abrégée]` : transcript;
    const { data, error } = await db.from("customer_persona_raw_data").insert({
      title: "Observation audio", source_channel: "Autre", content, tags: ["Audio"],
    }).select("*").single();
    if (error) throw error;
    return json({ entry: data }, 201);
  });
}
