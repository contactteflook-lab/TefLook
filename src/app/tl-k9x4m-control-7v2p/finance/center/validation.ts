import { FREQUENCY_UNITS, validDay, type Frequency, type Transaction } from "./model";

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const categoryId = /^[a-z0-9-]{1,80}$/;
export const cleanText = (value: unknown) => typeof value === "string" ? value.trim() : "";

export function parseTransaction(input: Record<string, unknown>): Transaction | null {
  const id = cleanText(input.id);
  const title = cleanText(input.title);
  const notes = cleanText(input.notes);
  const category = cleanText(input.category);
  const day = cleanText(input.day);
  const order_id = cleanText(input.order_id) || null;
  const { type, amount } = input;
  if (!uuid.test(id) || !title || title.length > 180 || notes.length > 2000 || !categoryId.test(category)
    || !validDay(day) || (type !== "revenue" && type !== "expense")
    || typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 99999999.99
    || (order_id && (order_id.length > 200 || type !== "revenue"))) return null;

  const charge_type = type === "expense" ? input.charge_type : null;
  if (type === "expense" && charge_type !== "fixed" && charge_type !== "variable") return null;
  let frequency: Frequency | null = null;
  if (charge_type === "fixed") {
    if (!input.frequency || typeof input.frequency !== "object") return null;
    const { value, unit, description } = input.frequency as Partial<Frequency>;
    const period = cleanText(description);
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 9999
      || !unit || !FREQUENCY_UNITS.some(([key]) => key === unit) || !period || period.length > 500) return null;
    frequency = { value, unit, description: period };
  }
  return {
    id, title, category, day, notes, order_id, type, amount: Math.round(amount * 100) / 100,
    charge_type: charge_type === "fixed" || charge_type === "variable" ? charge_type : null, frequency,
  };
}
