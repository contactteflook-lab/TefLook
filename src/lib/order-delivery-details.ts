export type DeliveryDetails = { phone: string; city: string; address: string; email: string };

export function deliveryEmailKey(fields: Record<string, unknown> | undefined, configuredKeys: string[]) {
  return configuredKeys.find((key) => typeof fields?.[key] === "string" && fields[key])
    ?? (typeof fields?.email === "string" ? "email" : configuredKeys[0] || "email");
}
