export type OrderRiskLevel = "low" | "medium" | "high";
export type OrderConfirmationStatus = "pending" | "confirmed" | "needs_review";

export const ORDER_REFERENCE = /^CMD-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
export const CONFIRMATION_STORE_PHONE = "212689962734";
export const WHATSAPP_ORDER_CHANGE_STATES = ["awaiting_modification", "awaiting_reconfirm"];

export function whatsAppLink(phone: string, message: string) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function whatsAppConfirmationRequest(body: string, quotedBody?: string) {
  const text = body.normalize("NFKC").toLowerCase()
    .normalize("NFD").replace(/\p{M}/gu, "").trim();
  const affirmative = /^(?:(?:oui|ok)[\s,]+)?(?:(?:je\s+)?confirme(?:\s+(?:(?:ma|la)\s+commande|mon\s+achat))?|oui|ok|1|١|۱|نعم|اه|ايه|اكد|اوكد|كنوكد|نعم\s+(?:اكد|اوكد|كنوكد))(?:[\s,!?.،۔]+(?:merci|chokran|شكرا))?[\s.!?,،۔✅]*$/u.test(text);
  const reference = (value: string): string[] =>
    value.toUpperCase().match(/#CMD-[A-Z0-9]+(?:-[A-Z0-9]+)*(?![\p{L}\p{N}_-])/gu) ?? [];
  const refs = reference(body);

  // Let support handle explicit cancellation or modification requests and ambiguous references.
  if (/\b(?:annul\w*|modifi\w*|changer|ne\s+confirme|pas\s+confirmer|confirme\s+pas)\b|الغاء|نلغي|نبدل|تعديل/u.test(text)) return null;
  const explicitReference = refs.length > 0;
  if (affirmative && quotedBody) refs.push(...reference(quotedBody));
  const uniqueRefs = [...new Set(refs)];
  if (uniqueRefs.length > 1 || (!uniqueRefs.length && !affirmative)) return null;
  return { reference: uniqueRefs[0]?.slice(1) ?? null, explicitReference };
}
