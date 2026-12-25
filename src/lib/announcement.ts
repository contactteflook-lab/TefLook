import type { Locale } from "@/lib/teflook-language";

export const ANNOUNCEMENT_TABLE = "announcement_configuration";
export const ANNOUNCEMENT_MAX_MESSAGES = 20;
export const ANNOUNCEMENT_MAX_TEXT_LENGTH = 200;
export const ANNOUNCEMENT_MAX_LINK_LENGTH = 2048;

export type AnnouncementTranslation = {
  text: string;
  href: string;
};

export type AnnouncementMessage = AnnouncementTranslation & {
  id: string;
  visible: boolean;
  ar?: Partial<AnnouncementTranslation>;
};

export type AnnouncementConfig = {
  enabled: boolean;
  messages: AnnouncementMessage[];
};

export type AnnouncementPublication = {
  config: AnnouncementConfig;
  revision: number;
};

export type PublicAnnouncementMessage = Pick<AnnouncementMessage, "id" | "text" | "href" | "ar">;

export function localizeAnnouncementMessage(message: PublicAnnouncementMessage, locale: Locale) {
  const [primary, alternate] = locale === "ar" ? [message.ar, message] : [message, message.ar];
  const translation = primary?.text?.trim() ? primary : alternate;
  return {
    id: message.id,
    text: translation?.text ?? "",
    href: primary?.href?.trim() || alternate?.href?.trim() || "",
  };
}

export function isAnnouncementLink(href: string) {
  if (!href) return true;
  // Reject characters that browsers strip or interpret as URL separators.
  if (href.includes("\\") || [...href].some((character) => character.charCodeAt(0) <= 32)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  return /^https?:\/\//i.test(href) && URL.canParse(href);
}

export function announcementColumns(placement: string | null) {
  return placement === "product"
    ? { config: "product_config", revision: "product_revision", selection: "config:product_config,revision:product_revision" } as const
    : { config: "config", revision: "revision", selection: "config,revision" } as const;
}

export type PublicAnnouncement = {
  configured: boolean;
  messages: PublicAnnouncementMessage[];
};
