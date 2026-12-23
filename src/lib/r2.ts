import { createHash } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME?.trim() || "teflook-media";
export const R2_CACHE_CONTROL = "public, max-age=31536000, immutable";

const endpoint = process.env.R2_ENDPOINT?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const publicUrl = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, "");
let client: S3Client | undefined;

export const r2Configured = Boolean(endpoint && accessKeyId && secretAccessKey && publicUrl);

function configurationError(message: string) {
  return Object.assign(new Error(message), { code: "R2_CONFIG" });
}

function getClient(): S3Client {
  if (client) return client;
  if (!endpoint || !accessKeyId || !secretAccessKey) {
    const missing = Object.entries({
      R2_ENDPOINT: endpoint,
      R2_ACCESS_KEY_ID: accessKeyId,
      R2_SECRET_ACCESS_KEY: secretAccessKey,
    }).filter(([, value]) => !value).map(([name]) => name);
    throw configurationError(`Cloudflare R2 : variables manquantes (${missing.join(", ")}).`);
  }
  if (!/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com\/?$/i.test(endpoint)) {
    throw configurationError(
      "Cloudflare R2 : R2_ENDPOINT doit être l’URL HTTPS de l’API S3 du compte R2 (identifiant de 32 caractères hexadécimaux)."
    );
  }
  if (R2_BUCKET_NAME.length < 3 || R2_BUCKET_NAME.length > 63 ||
      !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(R2_BUCKET_NAME)) {
    throw configurationError("Cloudflare R2 : renseignez uniquement le nom du bucket dans R2_BUCKET_NAME (par ex. teflook-media).");
  }
  return (client ??= new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
  }));
}

function validatePublicUrl() {
  const mediaUrl = publicUrl && URL.canParse(publicUrl) ? new URL(publicUrl) : null;
  if (!mediaUrl || mediaUrl.protocol !== "https:" || mediaUrl.username || mediaUrl.password ||
      mediaUrl.search || mediaUrl.hash || mediaUrl.hostname.endsWith(".r2.cloudflarestorage.com")) {
    throw configurationError("Cloudflare R2 : R2_PUBLIC_URL doit être l’URL HTTPS publique du bucket ou son domaine personnalisé.");
  }
}

export async function uploadToR2({ buffer, key, contentType, signal }: {
  buffer: Buffer;
  key: string;
  contentType: string;
  signal?: AbortSignal;
}): Promise<string> {
  validatePublicUrl();
  await getClient().send(new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    CacheControl: R2_CACHE_CONTROL,
  }), { abortSignal: signal });
  return `${publicUrl}/${key}`;
}

export async function deleteFromR2(key: string, signal?: AbortSignal): Promise<void> {
  validatePublicUrl();
  await getClient().send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }), { abortSignal: signal });
}

function whatsappAudioObject(key: string) {
  const encoded = process.env.R2_WHATSAPP_AUDIO_ENCRYPTION_KEY?.trim() ?? "";
  const encryptionKey = Buffer.from(encoded, "base64");
  if (encryptionKey.length !== 32 || encryptionKey.toString("base64") !== encoded) {
    throw configurationError("R2_WHATSAPP_AUDIO_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  // The bucket also serves public assets. R2 requires this key to decrypt audio objects.
  return {
    Bucket: R2_BUCKET_NAME,
    Key: key,
    SSECustomerAlgorithm: "AES256",
    SSECustomerKey: encoded,
    SSECustomerKeyMD5: createHash("md5").update(encryptionKey).digest("base64"),
  };
}

export async function uploadWhatsAppAudioToR2(key: string, bytes: Buffer, mime: string, signal: AbortSignal) {
  await getClient().send(new PutObjectCommand({
    ...whatsappAudioObject(key),
    Body: bytes,
    ContentType: mime,
    CacheControl: "private, no-store",
  }), { abortSignal: signal });
}

export function readWhatsAppAudioFromR2(key: string, range: string | undefined, signal: AbortSignal) {
  return getClient().send(new GetObjectCommand({
    ...whatsappAudioObject(key),
    Range: range,
  }), { abortSignal: signal });
}

export async function whatsappAudioSizeInR2(key: string, signal: AbortSignal) {
  const object = await getClient().send(new HeadObjectCommand(whatsappAudioObject(key)), { abortSignal: signal });
  return object.ContentLength;
}

export function getR2ObjectKey(url: string, prefix: string): string | null {
  if (!publicUrl) return null;
  try {
    const base = new URL(`${publicUrl}/`);
    const object = new URL(url);
    const pathPrefix = `${base.pathname}${prefix}/`;
    if (object.origin !== base.origin || !object.pathname.startsWith(pathPrefix)) {
      return null;
    }
    const objectPath = object.pathname.slice(pathPrefix.length);
    return /^[\w-]+\/[\w.-]+$/.test(objectPath) ? `${prefix}/${objectPath}` : null;
  } catch {
    return null;
  }
}
