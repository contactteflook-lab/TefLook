export type WhatsAppLocale = "fr" | "ar";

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
};

export type WhatsAppMessage = {
  id: string;
  direction: "inbound" | "outbound";
  sender_type: "customer" | "bot" | "admin" | "template";
  body: string;
  created_at: string;
  delivery_state: "sending" | "accepted" | "failed" | null;
};

export const hasArabicScript = (value: string) => /[\u0600-\u06FF]/.test(value);

export function normalizeMoroccanPhone(value: string): string | null {
  const digits = value.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/\D/g, "");
  const national = digits.replace(/^(?:00212|212)0?|^0/, "");
  return /^[5-8]\d{8}$/.test(national) ? `212${national}` : null;
}
