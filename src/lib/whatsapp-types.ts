export type WhatsAppLocale = "fr" | "ar";

export const ORDER_TEMPLATES = ["confirmation", "reminder", "shipped"] as const;
export type OrderTemplate = (typeof ORDER_TEMPLATES)[number];
export type WhatsAppInboxOrder = { id: string; createdAt: string; locale: WhatsAppLocale };

export const WHATSAPP_SITUATIONS = [
  "Nouvelle demande", "En attente client", "Intervention humaine", "Objection / Hésitation",
  "Confirmé", "Annulé / Problème", "SAV",
] as const;

export const WHATSAPP_FUNNEL_STAGES = [
  "Découverte", "Qualification", "Décision / Objection", "Commande Confirmée", "Expédiée / Livrée", "Rétention",
] as const;

export const WHATSAPP_CLASSIFICATION_FILTERS = [
  { field: "situation", label: "Situation" },
  { field: "funnel_stage", label: "Étape du parcours" },
  { field: "matched_persona_type", label: "Type de persona" },
] as const;

export type WhatsAppStatus =
  | "pending" | "sent_fr" | "sent_ar" | "reminder_sent" | "awaiting_modification"
  | "awaiting_reconfirm" | "confirmed_wa" | "cancelled_wa" | "no_whatsapp"
  | "needs_call" | "failed";

export type WhatsAppConversation = {
  id: string;
  phone: string;
  order_id: string | null;
  locale: WhatsAppLocale;
  mode: "bot" | "human";
  pending_action: "none" | "modifying_order";
  pending_order_id: string | null;
  last_message_at: string;
  last_inbound_at: string | null;
  inbound_revision: number;
  unread_count: number;
  ai_contact_name: string | null;
  ai_name_confidence: number | null;
  manual_contact_name: string | null;
  situation: (typeof WHATSAPP_SITUATIONS)[number] | null;
  funnel_stage: (typeof WHATSAPP_FUNNEL_STAGES)[number] | null;
  matched_persona_id: string | null;
  matched_persona_type: string | null;
  matched_priority_tier: 1 | 2 | 3 | 4 | null;
  inbox_analysis_revision: number;
};

export type WhatsAppReplyReference = {
  reply_to_message_id: string | null;
  reply_to_wamid: string | null;
  reply_to_preview: string | null;
};

export type WhatsAppMessage = WhatsAppReplyReference & {
  id: string;
  direction: "inbound" | "outbound";
  sender_type: "customer" | "bot" | "admin" | "template";
  body: string;
  created_at: string;
  delivery_state: "sending" | "accepted" | "failed" | null;
  delivery_error: string | null;
};

export function whatsAppReplyPreview(body: string) {
  const characters = Array.from(body.replace(/\s+/g, " ").trim());
  return characters.length > 240 ? `${characters.slice(0, 239).join("")}…` : characters.join("");
}

export const hasArabicScript = (value: string) => /[\u0600-\u06FF]/.test(value);

export function normalizeMoroccanPhone(value: string): string | null {
  const digits = value.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/\D/g, "");
  const national = digits.replace(/^(?:00212|212)0?|^0/, "");
  return /^[5-8]\d{8}$/.test(national) ? `212${national}` : null;
}
