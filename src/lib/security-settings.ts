import { z } from "zod";

export const securityLimits = [
  { key: "max_orders_per_device_window", label: "Commandes par appareil", min: 1, max: 100 },
  { key: "device_window_minutes", label: "Fenêtre par appareil (min)", min: 1, max: 1440 },
  { key: "max_orders_per_ip_hour", label: "Commandes par IP sur une heure", min: 1, max: 100 },
  { key: "duplicate_cooldown_minutes", label: "Délai avant de recommander le même produit (min)", min: 0, max: 1440 },
] as const;

const limit = (index: number) => {
  const { min, max } = securityLimits[index];
  return z.number().int().min(min).max(max);
};

export const securitySettingsInput = z.object({
  country_restriction_enabled: z.boolean(),
  country_restriction_mode: z.enum(["checkout_only", "full_site"]),
  allowed_countries: z.array(z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/)).min(1).max(250)
    .transform((countries) => [...new Set(countries)]),
  max_orders_per_device_window: limit(0),
  device_window_minutes: limit(1),
  max_orders_per_ip_hour: limit(2),
  duplicate_cooldown_minutes: limit(3),
  block_fake_ma_phones: z.boolean(),
});

export const blockType = z.enum(["phone", "ip", "device"]);
export type BlockType = z.infer<typeof blockType>;
export type SecuritySettings = z.infer<typeof securitySettingsInput>;
export type SecurityBlock = {
  id: string;
  type: BlockType;
  value: string;
  reason: string | null;
  created_at: string;
};
