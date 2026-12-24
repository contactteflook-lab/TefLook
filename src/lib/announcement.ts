export const ANNOUNCEMENT_TABLE = "announcement_configuration";
export const ANNOUNCEMENT_MAX_MESSAGES = 20;
export const ANNOUNCEMENT_MAX_TEXT_LENGTH = 200;
export const ANNOUNCEMENT_MAX_LINK_LENGTH = 2048;

export type AnnouncementMessage = {
  id: string;
  text: string;
  href: string;
  visible: boolean;
};

export type AnnouncementConfig = {
  enabled: boolean;
  messages: AnnouncementMessage[];
};

export type AnnouncementPublication = {
  config: AnnouncementConfig;
  revision: number;
};

export type PublicAnnouncementMessage = Pick<AnnouncementMessage, "id" | "text" | "href">;

export function isAnnouncementLink(href: string) {
  if (!href) return true;
  // Reject characters that browsers strip or interpret as URL separators.
  if (href.includes("\\") || [...href].some((character) => character.charCodeAt(0) <= 32)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  return /^https?:\/\//i.test(href) && URL.canParse(href);
}
