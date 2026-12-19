const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

type ImageInfo = {
  contentType: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  animated?: boolean;
};

function pngInfo(bytes: Buffer): ImageInfo | null {
  if (bytes.length < 45 || bytes.readUInt32BE(8) !== 13 || bytes.toString("latin1", 12, 16) !== "IHDR") return null;

  let hasData = false;
  let animated = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(offset);
    const end = offset + 12 + size;
    if (end > bytes.length) return null;
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    if (type === "IDAT" && size > 0) hasData = true;
    if (type === "acTL") animated = true;
    if (type === "IEND") {
      return hasData && size === 0 && end === bytes.length
        ? { contentType: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), animated }
        : null;
    }
    offset = end;
  }
  return null;
}

function jpegInfo(bytes: Buffer): ImageInfo | null {
  if (bytes.length < 4 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return null;
  let width = 0;
  let height = 0;
  for (let offset = 2; offset < bytes.length - 2;) {
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) return null;
    const size = bytes.readUInt16BE(offset);
    if (size < 2 || offset + size > bytes.length - 2) return null;
    if (marker === 0xda) return size >= 6 && width && height && offset + size < bytes.length - 2
      ? { contentType: "image/jpeg", width, height }
      : null;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (size < 8) return null;
      height = bytes.readUInt16BE(offset + 3);
      width = bytes.readUInt16BE(offset + 5);
    }
    offset += size;
  }
  return null;
}

function webpInfo(bytes: Buffer): ImageInfo | null {
  if (bytes.length < 20 || bytes.toString("latin1", 8, 12) !== "WEBP" ||
      bytes.readUInt32LE(4) + 8 !== bytes.length) return null;

  let canvas: { width: number; height: number } | undefined;
  let image: { width: number; height: number } | undefined;
  let animated = false;
  let hasFrame = false;
  let offset = 12;
  for (; offset + 8 <= bytes.length;) {
    const type = bytes.toString("latin1", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const next = start + size + (size % 2);
    if (next > bytes.length) return null;

    if (type === "VP8X") {
      if (offset !== 12 || size !== 10) return null;
      animated = Boolean(bytes[start] & 2);
      canvas = { width: bytes.readUIntLE(start + 4, 3) + 1, height: bytes.readUIntLE(start + 7, 3) + 1 };
    } else if (type === "VP8 ") {
      if (image || animated || size <= 10 || bytes[start] & 1 || bytes.readUIntBE(start + 3, 3) !== 0x9d012a) return null;
      image = { width: bytes.readUInt16LE(start + 6) & 0x3fff, height: bytes.readUInt16LE(start + 8) & 0x3fff };
    } else if (type === "VP8L") {
      if (image || animated || size <= 5 || bytes[start] !== 0x2f) return null;
      const dimensions = bytes.readUInt32LE(start + 1);
      if (dimensions >>> 29) return null;
      image = { width: (dimensions & 0x3fff) + 1, height: ((dimensions >>> 14) & 0x3fff) + 1 };
    } else if (type === "ANMF") {
      if (!animated || size <= 24) return null;
      hasFrame = true;
    }
    offset = next;
  }

  if (offset !== bytes.length) return null;
  if (animated && canvas && hasFrame) return { contentType: "image/webp", ...canvas, animated };
  if (!image || (canvas && (canvas.width !== image.width || canvas.height !== image.height))) return null;
  return { contentType: "image/webp", ...image };
}

export function rasterImageInfo(buffer: Buffer, declaredType: string) {
  const mime = declaredType.split(";", 1)[0].trim().toLowerCase();
  const type = mime === "image/jpg" ? "image/jpeg" : mime;
  const info = type === "image/png" && buffer.subarray(0, 8).equals(pngSignature) ? pngInfo(buffer)
    : type === "image/jpeg" && buffer[0] === 0xff && buffer[1] === 0xd8 ? jpegInfo(buffer)
    : type === "image/webp" && buffer.toString("latin1", 0, 4) === "RIFF" ? webpInfo(buffer)
    : null;
  return info?.width && info.height ? info : null;
}

export const IMAGE_UPLOAD_LIMIT = 5 * 1024 * 1024;

export class InvalidImageError extends Error {}

export function validateImageForStorage(buffer: Buffer, declaredType: string, maxBytes = IMAGE_UPLOAD_LIMIT) {
  const info = buffer.length <= maxBytes ? rasterImageInfo(buffer, declaredType) : null;
  if (!info || info.width * info.height > 24_000_000) {
    throw new InvalidImageError("Image invalide ou trop volumineuse. Utilisez WebP, JPG ou PNG.");
  }
  return { buffer, contentType: info.contentType };
}

export function extensionFromMime(mimeType: "image/jpeg" | "image/png" | "image/webp") {
  return mimeType === "image/jpeg" ? ".jpg" : mimeType === "image/png" ? ".png" : ".webp";
}
