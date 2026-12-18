const emailPattern = /^([\p{L}\p{N}.!#$%&'*+\/=?^_`{|}~-]+)@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62})$/iu;
const gmail = new Set(["gmail.com", "googlemail.com"]);
const disposableDomains = new Set([
  "10minutemail.com", "10minutemail.net", "20minutemail.com", "dispostable.com",
  "emailondeck.com", "fakeinbox.com", "getnada.com", "grr.la", "guerrillamail.biz",
  "guerrillamail.com", "guerrillamail.de", "guerrillamail.info", "guerrillamail.net",
  "guerrillamail.org", "guerrillamailblock.com", "inboxbear.com", "maildrop.cc",
  "mailinator.com", "mailinator.net", "mailnesia.com", "mintemail.com", "mohmal.com",
  "sharklasers.com", "spam4.me", "temp-mail.io", "temp-mail.org", "tempmail.com",
  "tempmail.net", "tempmailo.com", "throwawaymail.com", "trashmail.com", "trashmail.net",
  "yopmail.com", "yopmail.fr", "yopmail.net", "yopmail.org",
]);

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  const match = emailPattern.exec(email);
  if (email.length > 200 || !match) return null;
  const [, local, domain] = match;
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..") || domain.endsWith("-")) return null;
  if (!gmail.has(domain)) return email;
  const mailbox = local.split("+", 1)[0].replaceAll(".", "");
  return mailbox ? mailbox + "@gmail.com" : null;
}

export function isDisposableEmail(email: string) {
  const domains = email.split("@").at(-1)?.split(".") ?? [];
  return domains.some((_, index) => disposableDomains.has(domains.slice(index).join(".")));
}
