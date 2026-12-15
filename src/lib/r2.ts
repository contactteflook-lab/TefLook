import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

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
  if (!endpoint || !accessKeyId || !secretAccessKey || !publicUrl) {
    const missing = Object.entries({
      R2_ENDPOINT: endpoint,
      R2_ACCESS_KEY_ID: accessKeyId,
      R2_SECRET_ACCESS_KEY: secretAccessKey,
      R2_PUBLIC_URL: publicUrl,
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
  const mediaUrl = URL.canParse(publicUrl) ? new URL(publicUrl) : null;
  if (!mediaUrl || mediaUrl.protocol !== "https:" || mediaUrl.username || mediaUrl.password ||
      mediaUrl.search || mediaUrl.hash || mediaUrl.hostname.endsWith(".r2.cloudflarestorage.com")) {
    throw configurationError("Cloudflare R2 : R2_PUBLIC_URL doit être l’URL HTTPS publique du bucket ou son domaine personnalisé.");
  }
  return (client ??= new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
  }));
}

export async function uploadToR2({ buffer, key, contentType, signal }: {
  buffer: Buffer;
  key: string;
  contentType: string;
  signal?: AbortSignal;
}): Promise<string> {
  await getClient().send(new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    CacheControl: R2_CACHE_CONTROL,
  }), { abortSignal: signal });
  return `${publicUrl}/${key}`;
}

export async function deleteFromR2(key: string): Promise<void> {
  await getClient().send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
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
