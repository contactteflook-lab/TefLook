import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME?.trim() || "teflook-media";
export const R2_CACHE_CONTROL = "public, max-age=31536000, immutable";

const endpoint = process.env.R2_ENDPOINT?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const publicUrl = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, "");
let client: S3Client | undefined;

export const r2Configured = Boolean(endpoint && accessKeyId && secretAccessKey && publicUrl);

function getClient(): S3Client {
  if (!endpoint || !accessKeyId || !secretAccessKey || !publicUrl) {
    throw new Error("Cloudflare R2 is missing required environment variables.");
  }
  return (client ??= new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
  }));
}

export async function uploadToR2({ buffer, key, contentType }: {
  buffer: Buffer;
  key: string;
  contentType: string;
}): Promise<string> {
  await getClient().send(new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    CacheControl: R2_CACHE_CONTROL,
  }));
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
