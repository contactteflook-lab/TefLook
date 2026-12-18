import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import sharp from "sharp";
import { R2_BUCKET_NAME, r2Configured, uploadToR2 } from "@/lib/r2";
import { GUIDE_IMAGE_MAX_HEIGHT, GUIDE_IMAGE_UPLOAD_LIMIT, GUIDE_IMAGE_WIDTH } from "@/lib/guide-image-upload";
import { PublicRequestError, boundedBody } from "@/lib/public-request";
import { guideAccess, json } from "../access";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const auth = await guideAccess(request, "edit");
  if (!auth.authorized) return auth.response;
  if (!r2Configured || R2_BUCKET_NAME !== "teflook-media") {
    return json({ error: "Le bucket Cloudflare R2 teflook-media doit être configuré." }, 503);
  }
  if (request.headers.get("content-type") !== "image/webp") {
    return json({ error: "Seules les images WebP sont acceptées." }, 415);
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(await (await boundedBody(request, GUIDE_IMAGE_UPLOAD_LIMIT)).arrayBuffer());
    if (buffer.length < 20 || buffer.toString("ascii", 0, 4) !== "RIFF" ||
        buffer.toString("ascii", 8, 12) !== "WEBP" || buffer.readUInt32LE(4) + 8 !== buffer.length) {
      return json({ error: "Image WebP invalide." }, 400);
    }
    const image = sharp(buffer, { limitInputPixels: GUIDE_IMAGE_WIDTH * GUIDE_IMAGE_MAX_HEIGHT, failOn: "warning" });
    const { format, width, height, pages } = await image.metadata();
    if (format !== "webp" || !width || !height || width > GUIDE_IMAGE_WIDTH ||
        height > GUIDE_IMAGE_MAX_HEIGHT || (pages ?? 1) > 1) {
      return json({ error: "L’image doit être un WebP fixe de 1 200 × 1 600 pixels maximum." }, 400);
    }
    await image.stats();
  } catch (error) {
    if (error instanceof PublicRequestError) return json({ error: error.fr }, error.status);
    return json({ error: "Image WebP invalide." }, 400);
  }

  try {
    const url = await uploadToR2({
      buffer, key: "guides/" + randomUUID() + ".webp", contentType: "image/webp",
      signal: AbortSignal.timeout(15_000),
    });
    return json({ url }, 201);
  } catch (error) {
    console.error("Guide image upload", error);
    return json({ error: "Impossible d’envoyer l’image vers Cloudflare R2." }, 502);
  }
}
