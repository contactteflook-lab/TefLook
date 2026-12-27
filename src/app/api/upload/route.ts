import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { PublicRequestError, publicBody } from "@/lib/public-request";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { IMAGE_UPLOAD_LIMIT, InvalidImageError, extensionFromMime, validateImageForStorage } from "@/lib/image-compress";
import { isProductVideoMime, PRODUCT_VIDEO_EXTENSIONS, PRODUCT_VIDEO_MAX_BYTES } from "@/lib/product-media";
import {
  R2_BUCKET_NAME,
  R2_CACHE_CONTROL,
  deleteFromR2,
  getR2ObjectKey,
  r2Configured,
  uploadToR2,
} from "@/lib/r2";
import {
  ONE_YEAR_CACHE_CONTROL,
  PRODUCT_IMAGES_BUCKET,
  uploadBufferToProductImagesStorage,
} from "@/lib/storage-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function uploadProductVideo(req: NextRequest) {
  if (!r2Configured) {
    return NextResponse.json({ error: "Le stockage vidéo R2 doit être configuré." }, { status: 503 });
  }
  const formData = await publicBody(req, PRODUCT_VIDEO_MAX_BYTES + 64 * 1024, (body) => body.formData());
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) {
    return NextResponse.json({ error: "Aucune vidéo reçue." }, { status: 400 });
  }
  if (file.size > PRODUCT_VIDEO_MAX_BYTES) {
    return NextResponse.json({ error: "La vidéo dépasse la taille maximale de 20 Mo." }, { status: 413 });
  }

  const contentType = file.type;
  if (!isProductVideoMime(contentType)) {
    return NextResponse.json({ error: "Formats vidéo acceptés : MP4 et WebM." }, { status: 415 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const matchesContainer = contentType === "video/mp4"
    ? buffer.length >= 16 && buffer.toString("ascii", 4, 8) === "ftyp"
      && !["avif", "avis", "heic", "heix", "mif1", "msf1", "M4A "].includes(buffer.toString("ascii", 8, 12))
    : buffer.length >= 8 && buffer.readUInt32BE(0) === 0x1a45dfa3
      && buffer.subarray(4, 256).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]));
  if (!matchesContainer) {
    return NextResponse.json({ error: "Le contenu de la vidéo ne correspond pas au format annoncé." }, { status: 415 });
  }

  const key = `products/videos/${crypto.randomUUID()}.${PRODUCT_VIDEO_EXTENSIONS[contentType]}`;
  const url = await uploadToR2({ buffer, key, contentType, signal: req.signal });
  return NextResponse.json({ success: true, url, storage: "r2", contentType, size: file.size });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const url = new URL(req.url);
    if (url.searchParams.get("media") === "video") {
      if (!auth.isSuperAdmin && !auth.permissions.products.edit) {
        return NextResponse.json({ error: "Permission insuffisante pour modifier les produits." }, { status: 403 });
      }
      return await uploadProductVideo(req);
    }
    const folderParam = url.searchParams.get("folder");
    const targetParam = url.searchParams.get("target");
    const strictR2 = targetParam === "r2";
    const folder: "products" | "categories" | "catalog" =
      folderParam === "categories"
        ? "categories"
        : folderParam === "catalog"
        ? "catalog"
        : "products";

    if (strictR2 && !r2Configured) {
      return NextResponse.json(
        {
          error:
            "Cloudflare R2 non configuré : vérifiez R2_ENDPOINT, R2_BUCKET_NAME, R2_PUBLIC_URL, R2_ACCESS_KEY_ID et R2_SECRET_ACCESS_KEY.",
        },
        { status: 500 }
      );
    }

    const formData = await publicBody(req, IMAGE_UPLOAD_LIMIT + 64 * 1024, (body) => body.formData());
    const file = formData.get("file");
    if (!(file instanceof File) || !file.size) {
      return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });
    }
    if (file.size > IMAGE_UPLOAD_LIMIT) {
      return NextResponse.json({ error: "L'image dépasse la taille maximale autorisée (5 Mo)." }, { status: 413 });
    }
    const sourceBuffer = Buffer.from(await file.arrayBuffer());

    if (strictR2 || r2Configured || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      const { url: publicUrl, contentType, size } = await uploadBufferToProductImagesStorage({
        buffer: sourceBuffer,
        contentType: file.type,
        fileNameHint: file.name,
        folder,
      });

      return NextResponse.json({
        success: true,
        url: publicUrl,
        bucket: r2Configured ? R2_BUCKET_NAME : PRODUCT_IMAGES_BUCKET,
        storage: r2Configured ? "r2" : "supabase",
        contentType,
        cacheControl: r2Configured ? R2_CACHE_CONTROL : ONE_YEAR_CACHE_CONTROL,
        size,
      });
    }

    // Keep local uploads available for development without object storage credentials.
    if (process.env.NODE_ENV !== "production") {
      const { buffer, contentType } = validateImageForStorage(sourceBuffer, file.type);
      try {
        const rawExt = path.extname(file.name);
        const ext = extensionFromMime(contentType);
        const cleanBaseName =
          path
            .basename(file.name, rawExt || ext)
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .replace(/^_+|_+$/g, "")
            .slice(0, 30) || "product";
        const uniqueFileName = `prod-${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${cleanBaseName}${ext}`;
        const uploadsDir = path.join(process.cwd(), "public", "uploads");
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }
        fs.writeFileSync(path.join(uploadsDir, uniqueFileName), buffer);

        return NextResponse.json({
          success: true,
          url: `/uploads/${uniqueFileName}`,
          storage: "local",
          fileName: uniqueFileName,
          contentType,
          size: buffer.length,
        });
      } catch (fsErr) {
        console.warn("Local upload fallback failed:", fsErr);
      }
    }

    return NextResponse.json(
      {
        error:
          "Échec de l'envoi vers Supabase Storage (product-images). Vérifiez SUPABASE_SERVICE_ROLE_KEY — le stockage Base64 en base est désactivé.",
      },
      { status: 500 }
    );
  } catch (err) {
    if (err instanceof PublicRequestError) return NextResponse.json({ error: err.fr }, { status: err.status });
    if (err instanceof InvalidImageError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("POST /api/upload error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erreur serveur lors de l'upload de l'image.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const urlParam = new URL(req.url).searchParams.get("url")?.trim() || "";
    if (!urlParam) {
      return NextResponse.json({ error: "URL requise." }, { status: 400 });
    }

    if (!r2Configured) {
      return NextResponse.json({ success: true, deletedFromR2: false });
    }

    const r2Key =
      getR2ObjectKey(urlParam, "products") ||
      getR2ObjectKey(urlParam, "catalog") ||
      getR2ObjectKey(urlParam, "categories");

    if (!r2Key) {
      return NextResponse.json({ success: true, deletedFromR2: false });
    }

    await deleteFromR2(r2Key);
    return NextResponse.json({ success: true, deletedFromR2: true, key: r2Key });
  } catch (err) {
    console.warn("DELETE /api/upload R2 cleanup warning:", err);
    return NextResponse.json({ success: true, deletedFromR2: false });
  }
}
