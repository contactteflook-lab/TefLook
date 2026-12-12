import sharp from "sharp";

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
