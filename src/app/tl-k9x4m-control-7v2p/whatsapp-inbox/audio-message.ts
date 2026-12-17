export type WhatsAppAudioFields = {
  persona_source?: string | null;
  audio_metadata?: {
    media_id: string | null;
    mime_type: string | null;
    is_voice: boolean;
  } | null;
};

export const AUDIO_PREVIEW = "Message vocal";

export function isWhatsAppAudioMessage(message: WhatsAppAudioFields & { body: string }) {
  return Boolean(message.audio_metadata) || message.persona_source === "audio" ||
    message.persona_source === "audio_unavailable" || (!message.persona_source && message.body.trim() === "[audio]");
}
