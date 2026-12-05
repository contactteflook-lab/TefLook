export type WhatsAppPosition = "right" | "left";

export interface CityShippingRate {
  city: string;
  fee: number;
}

export interface ShippingSettings {
  is_shipping_enabled: boolean;
  standard_shipping_fee: number;
  free_shipping_enabled: boolean;
  free_shipping_threshold: number;
  estimated_delivery_text: string;
  city_rates: CityShippingRate[];
}

export interface SiteSettings {
  whatsapp_phone: string;
  whatsapp_enabled: boolean;
  whatsapp_position: WhatsAppPosition;
  instagram_url: string;
  shipping_settings?: ShippingSettings;
  updated_at?: string;
}

export const DEFAULT_INSTAGRAM_URL = "https://instagram.com/teflook";

export const DEFAULT_SHIPPING_SETTINGS: ShippingSettings = {
  is_shipping_enabled: true,
  standard_shipping_fee: 35,
  free_shipping_enabled: true,
  free_shipping_threshold: 300,
  estimated_delivery_text: "24h à 48h partout au Maroc",
  city_rates: [],
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  whatsapp_phone: "+212600000000",
  whatsapp_enabled: true,
  whatsapp_position: "right",
  instagram_url: DEFAULT_INSTAGRAM_URL,
  shipping_settings: DEFAULT_SHIPPING_SETTINGS,
};

const STORAGE_KEY = "teflook_site_settings_v1";

export function normalizeShippingSettings(raw: unknown): ShippingSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SHIPPING_SETTINGS, city_rates: [] };
  }
  const obj = raw as Record<string, unknown>;
  const standardFee = Number(obj.standard_shipping_fee);
  const threshold = Number(obj.free_shipping_threshold);
  const rawRates = Array.isArray(obj.city_rates) ? obj.city_rates : [];
  const cityRates: CityShippingRate[] = [];

  for (const item of rawRates) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const city = typeof entry.city === "string" ? entry.city.trim() : "";
    const fee = Number(entry.fee);
    if (city && Number.isFinite(fee) && fee >= 0) {
      cityRates.push({ city, fee: Math.round(fee * 100) / 100 });
    }
  }

  return {
    is_shipping_enabled: obj.is_shipping_enabled !== false,
    standard_shipping_fee:
      Number.isFinite(standardFee) && standardFee >= 0
        ? Math.round(standardFee * 100) / 100
        : DEFAULT_SHIPPING_SETTINGS.standard_shipping_fee,
    free_shipping_enabled: obj.free_shipping_enabled !== false,
    free_shipping_threshold:
      Number.isFinite(threshold) && threshold >= 0
        ? Math.round(threshold * 100) / 100
        : DEFAULT_SHIPPING_SETTINGS.free_shipping_threshold,
    estimated_delivery_text:
      typeof obj.estimated_delivery_text === "string" &&
      obj.estimated_delivery_text.trim().length > 0
        ? obj.estimated_delivery_text.trim()
        : DEFAULT_SHIPPING_SETTINGS.estimated_delivery_text,
    city_rates: cityRates,
  };
}

function normalizeCityToken(city: string): string {
  return city
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function calculateShippingFee(
  subtotalAfterDiscountMad: number,
  settings: ShippingSettings = DEFAULT_SHIPPING_SETTINGS,
  selectedCity?: string
): {
  fee: number;
  isFree: boolean;
  reason: "disabled" | "threshold" | "city_rate" | "standard";
} {
  const safeSubtotal = Math.max(0, Number(subtotalAfterDiscountMad) || 0);

  if (!settings.is_shipping_enabled) {
    return { fee: 0, isFree: true, reason: "disabled" };
  }

  if (
    settings.free_shipping_enabled &&
    safeSubtotal >= settings.free_shipping_threshold
  ) {
    return { fee: 0, isFree: true, reason: "threshold" };
  }

  if (selectedCity && settings.city_rates.length > 0) {
    const target = normalizeCityToken(selectedCity);
    const matched = settings.city_rates.find(
      (r) => normalizeCityToken(r.city) === target
    );
    if (matched) {
      return {
        fee: matched.fee,
        isFree: matched.fee <= 0,
        reason: "city_rate",
      };
    }
  }

  return {
    fee: settings.standard_shipping_fee,
    isFree: settings.standard_shipping_fee <= 0,
    reason: "standard",
  };
}

/**
 * Clean and standardize any phone number into a format compatible with WhatsApp wa.me URL.
 * Automatically formats local Moroccan numbers (06XXXXXXXX -> 2126XXXXXXXX).
 */
export function cleanWhatsAppNumber(phone: string): string {
  if (!phone) return "";

  let cleaned = phone.replace(/[\s\-\(\)\+\.]/g, "").trim();

  if (cleaned.startsWith("00")) {
    cleaned = cleaned.substring(2);
  }

  if (/^2120[5-7]\d{8}$/.test(cleaned)) {
    cleaned = `212${cleaned.substring(4)}`;
  }

  if (/^0[5-7]\d{8}$/.test(cleaned)) {
    cleaned = `212${cleaned.substring(1)}`;
  }

  cleaned = cleaned.replace(/\D/g, "");

  return cleaned;
}

/**
 * Normalize an Instagram handle or partial URL into a valid https://instagram.com/... URL.
 */
export function normalizeInstagramUrl(rawUrl: string | undefined | null): string {
  if (!rawUrl) return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("@")) {
    return `https://instagram.com/${trimmed.slice(1).replace(/^\/+/, "")}`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^(www\.)?instagram\.com/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return `https://instagram.com/${trimmed.replace(/^\/+/, "")}`;
}

function normalizePosition(pos: unknown): WhatsAppPosition {
  return pos === "left" ? "left" : "right";
}

/**
 * Fetch live settings from /api/settings (no-store) with localStorage fallback on network failure.
 */
export async function fetchSiteSettings(): Promise<SiteSettings> {
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/settings", {
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (data && !data.error && typeof data.whatsapp_phone === "string" && data.whatsapp_phone.trim()) {
          const normalized: SiteSettings = {
            whatsapp_phone: data.whatsapp_phone.trim(),
            whatsapp_enabled: data.whatsapp_enabled !== false,
            whatsapp_position: normalizePosition(data.whatsapp_position),
            instagram_url:
              typeof data.instagram_url === "string"
                ? data.instagram_url.trim()
                : DEFAULT_INSTAGRAM_URL,
            shipping_settings: normalizeShippingSettings(data.shipping_settings),
            updated_at: data.updated_at,
          };
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
          } catch {}
          return normalized;
        }
      }
    } catch (e) {
      console.warn("fetchSiteSettings network error:", e);
    }

    try {
      const local = localStorage.getItem(STORAGE_KEY);
      if (local) {
        const parsed = JSON.parse(local);
        if (parsed && typeof parsed.whatsapp_phone === "string" && parsed.whatsapp_phone.trim()) {
          return {
            whatsapp_phone: parsed.whatsapp_phone.trim(),
            whatsapp_enabled: parsed.whatsapp_enabled !== false,
            whatsapp_position: normalizePosition(parsed.whatsapp_position),
            instagram_url:
              typeof parsed.instagram_url === "string"
                ? parsed.instagram_url.trim()
                : DEFAULT_INSTAGRAM_URL,
            shipping_settings: normalizeShippingSettings(parsed.shipping_settings),
            updated_at: parsed.updated_at,
          };
        }
      }
    } catch {}
  }

  return DEFAULT_SITE_SETTINGS;
}

/**
 * Save settings to Supabase via /api/settings
 */
export async function saveSiteSettings(
  settings: Partial<SiteSettings>
): Promise<{ success: boolean; data?: SiteSettings; error?: string }> {
  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });

    const json = await res.json();
    if (!res.ok || json.error || !json.success) {
      return {
        success: false,
        error: json.error || "Impossible d'enregistrer les paramètres dans Supabase.",
      };
    }

    const normalizedData: SiteSettings = {
      whatsapp_phone: json.data.whatsapp_phone,
      whatsapp_enabled: json.data.whatsapp_enabled !== false,
      whatsapp_position: normalizePosition(json.data.whatsapp_position),
      instagram_url:
        typeof json.data.instagram_url === "string"
          ? json.data.instagram_url.trim()
          : "",
      shipping_settings: normalizeShippingSettings(json.data.shipping_settings),
      updated_at: json.data.updated_at,
    };

    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizedData));
        window.dispatchEvent(new CustomEvent("teflook:settings-updated", { detail: normalizedData }));
      } catch {}
    }

    return { success: true, data: normalizedData };
  } catch (e) {
    console.error("saveSiteSettings network error:", e);
    return { success: false, error: "Erreur réseau lors de la sauvegarde." };
  }
}
