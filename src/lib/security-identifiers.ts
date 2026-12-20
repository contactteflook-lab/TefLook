import { isIP } from "node:net";

export function normalizeSecurityIp(raw: string | null) {
  const ip = raw?.trim() ?? "";
  if (ip.length > 45 || ip.includes("%")) return null;
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version === 6) return new URL(`http://[${ip}]`).hostname.slice(1, -1);
  return null;
}
