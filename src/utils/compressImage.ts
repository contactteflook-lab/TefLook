export interface CompressImageOptions {
  /** Maximum width or height in pixels (proportional resize). Defaults to 1200. */
  maxDimension?: number;
  /** Output compression quality between 0 and 1. Defaults to 0.80. */
  quality?: number;
  /** Soft upper target in bytes for large images before stepping down quality slightly. Defaults to 250KB. */
  targetMaxBytes?: number;
}

export interface CompressedImageResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
  mimeType: string;
  wasCompressed: boolean;
}

let cachedWebPSupport: boolean | null = null;

function supportsWebPEncoding(): boolean {
  if (cachedWebPSupport !== null) return cachedWebPSupport;
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const dataUrl = canvas.toDataURL("image/webp");
    cachedWebPSupport = dataUrl.startsWith("data:image/webp");
    return cachedWebPSupport;
  } catch {
    cachedWebPSupport = false;
    return false;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Impossible de lire l'image "${file.name}".`));
    };
    img.src = objectUrl;
  });
}

function stripFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot <= 0) return fileName || "product-image";
  return fileName.slice(0, lastDot);
}

function extensionForMime(mimeType: string): string {
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/png") return "png";
  return "jpg";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Compresses and proportionally resizes an image file in the browser using HTML5 Canvas.
 * Converts raster images to WebP (preserving PNG alpha transparency) with JPEG fallback,
 * max dimension 1200px, and default 0.80 quality.
 */
export async function compressImage(
  file: File,
  options: CompressImageOptions = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1200;
  const quality = options.quality ?? 0.8;
  const targetMaxBytes = options.targetMaxBytes ?? 250 * 1024;

  // Keep vector SVGs and animated GIFs untouched
  if (
    typeof window === "undefined" ||
    !file.type.startsWith("image/") ||
    file.type === "image/svg+xml" ||
    file.type === "image/gif"
  ) {
    return {
      file,
      originalSize: file.size,
      compressedSize: file.size,
      width: 0,
      height: 0,
      mimeType: file.type || "application/octet-stream",
      wasCompressed: false,
    };
  }

  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;

  try {
    let srcWidth = 0;
    let srcHeight = 0;

    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(file);
        srcWidth = bitmap.width;
        srcHeight = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      imgEl = await loadImageElement(file);
      srcWidth = imgEl.naturalWidth || imgEl.width;
      srcHeight = imgEl.naturalHeight || imgEl.height;
    }

    if (srcWidth <= 0 || srcHeight <= 0) {
      return {
        file,
        originalSize: file.size,
        compressedSize: file.size,
        width: 0,
        height: 0,
        mimeType: file.type,
        wasCompressed: false,
      };
    }

    // Proportional resize capped at maxDimension (never upscale small images)
    const largestSide = Math.max(srcWidth, srcHeight);
    const scale = largestSide > maxDimension ? maxDimension / largestSide : 1;
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canUseWebP = supportsWebPEncoding();
    const isPng = file.type === "image/png";
    // WebP preserves PNG alpha transparency; if browser lacks WebP encoder, keep PNG alpha or use JPEG
    const outputMime = canUseWebP
      ? "image/webp"
      : isPng
        ? "image/png"
        : "image/jpeg";

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d", { alpha: outputMime !== "image/jpeg" });
    if (!ctx) {
      return {
        file,
        originalSize: file.size,
        compressedSize: file.size,
        width: srcWidth,
        height: srcHeight,
        mimeType: file.type,
        wasCompressed: false,
      };
    }

    if (outputMime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetWidth, targetHeight);
    } else {
      ctx.clearRect(0, 0, targetWidth, targetHeight);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    } else if (imgEl) {
      ctx.drawImage(imgEl, 0, 0, targetWidth, targetHeight);
    }

    let blob = await canvasToBlob(canvas, outputMime, quality);

    // If lossy output is still above targetMaxBytes (250KB), step down gently while keeping sharp visuals
    if (
      blob &&
      blob.size > targetMaxBytes &&
      (outputMime === "image/webp" || outputMime === "image/jpeg")
    ) {
      const secondaryQuality = Math.max(0.65, quality - 0.1);
      const smallerBlob = await canvasToBlob(canvas, outputMime, secondaryQuality);
      if (smallerBlob && smallerBlob.size < blob.size) {
        blob = smallerBlob;
      }
      if (blob.size > targetMaxBytes) {
        const tertiaryBlob = await canvasToBlob(canvas, outputMime, 0.65);
        if (tertiaryBlob && tertiaryBlob.size < blob.size) {
          blob = tertiaryBlob;
        }
      }
    }

    if (!blob) {
      return {
        file,
        originalSize: file.size,
        compressedSize: file.size,
        width: srcWidth,
        height: srcHeight,
        mimeType: file.type,
        wasCompressed: false,
      };
    }

    // If original is already in target format, within dimensions, and strictly smaller, keep original
    if (
      file.type === outputMime &&
      scale === 1 &&
      file.size <= blob.size &&
      file.size <= targetMaxBytes
    ) {
      return {
        file,
        originalSize: file.size,
        compressedSize: file.size,
        width: srcWidth,
        height: srcHeight,
        mimeType: file.type,
        wasCompressed: false,
      };
    }

    const baseName = stripFileExtension(file.name);
    const outExt = extensionForMime(outputMime);
    const compressedFile = new File([blob], `${baseName}.${outExt}`, {
      type: outputMime,
      lastModified: Date.now(),
    });

    return {
      file: compressedFile,
      originalSize: file.size,
      compressedSize: compressedFile.size,
      width: targetWidth,
      height: targetHeight,
      mimeType: outputMime,
      wasCompressed: true,
    };
  } finally {
    if (bitmap && typeof bitmap.close === "function") {
      bitmap.close();
    }
  }
}

/**
 * Compresses multiple image files in parallel using HTML5 Canvas.
 */
export async function compressImages(
  files: File[],
  options: CompressImageOptions = {}
): Promise<CompressedImageResult[]> {
  return Promise.all(files.map((file) => compressImage(file, options)));
}
