import sharp from "sharp";

const researchFormats = {
  gif: "image/gif", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heif: "image/avif",
} as const;

export class InvalidResearchImageError extends Error {}

export async function compressResearchImage(buffer: Buffer, declaredType: string) {
  try {
    const image = sharp(buffer, { animated: true, limitInputPixels: 24_000_000, failOn: "warning" });
    const metadata = await image.metadata();
    const format = metadata.format as keyof typeof researchFormats;
    const type = researchFormats[format];
    if (!type || (declaredType === "image/jpg" ? "image/jpeg" : declaredType) !== type ||
        !metadata.width || !metadata.height ||
        metadata.width * (metadata.pageHeight ?? metadata.height) * (metadata.pages ?? 1) > 24_000_000) {
      throw new InvalidResearchImageError();
    }
    if (format === "gif") return { buffer: await image.gif().toBuffer(), contentType: type };
    const resized = await image.rotate().resize({
      width: 1600, height: 1600, fit: "inside", withoutEnlargement: true,
    }).webp({ quality: 82 }).toBuffer();
    return { buffer: resized, contentType: "image/webp" };
  } catch {
    throw new InvalidResearchImageError("Format d’image invalide. Utilisez WebP, JPG, PNG, GIF ou AVIF.");
  }
}

export async function compressImageForStorage(buffer: Buffer, contentType: string) {
  const mimeType = contentType.toLowerCase();
  if (!mimeType.startsWith("image/") || mimeType === "image/svg+xml" || mimeType === "image/gif") {
    return { buffer, contentType };
  }

  try {
    const compressed = await sharp(buffer)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();

    return { buffer: compressed, contentType: "image/webp" };
  } catch {
    return { buffer, contentType };
  }
}

export function extensionFromMime(mimeType: string, fallbackExt = ".webp"): string {
  switch (mimeType.toLowerCase()) {
    case "image/webp":
      return ".webp";
    case "image/jpeg":
    case "image/jpg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/gif":
      return ".gif";
    case "image/svg+xml":
      return ".svg";
    case "image/avif":
      return ".avif";
    default:
      return fallbackExt || ".webp";
  }
}
