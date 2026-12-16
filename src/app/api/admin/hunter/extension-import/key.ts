import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const secret = () => process.env.EXTENSION_SYNC_SECRET?.trim();

export function extensionKey() {
  const configured = secret();
  return configured && createHmac("sha256", configured).update("teflook:hunter:extension-import:v1").digest("hex");
}

export function validExtensionKey(candidate: string | null) {
  const configured = secret();
  if (!configured || !candidate) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const provided = digest(candidate);
  const matchesIssuedKey = timingSafeEqual(provided, digest(extensionKey()!));
  const matchesConfiguredSecret = timingSafeEqual(provided, digest(configured));
  return matchesIssuedKey || matchesConfiguredSecret;
}
