import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { compressImageForStorage, extensionFromMime } from "@/lib/image-compress";
import {
  R2_BUCKET_NAME,
  R2_CACHE_CONTROL,
  deleteFromR2,
  getR2ObjectKey,
  r2Configured,
} from "@/lib/r2";
import {
  ONE_YEAR_CACHE_CONTROL,
  PRODUCT_IMAGES_BUCKET,
  uploadBufferToProductImagesStorage,
} from "@/lib/storage-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const url = new URL(req.url);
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

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });
    }

    const validTypes = [
      "image/webp",
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/gif",
      "image/svg+xml",
      "image/avif",
    ];
    if (!validTypes.includes(file.type)) {
      return NextResponse.json(
        {
          error:
            "Format de fichier non supporté. Veuillez sélectionner une image (WebP, JPG, PNG, GIF, SVG).",
        },
        { status: 400 }
      );
    }

    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: "L'image dépasse la taille maximale autorisée (5 Mo)." },
        { status: 400 }
      );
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
      try {
        const { buffer, contentType } = await compressImageForStorage(sourceBuffer, file.type);
        const rawExt = path.extname(file.name);
        const ext = extensionFromMime(contentType, rawExt);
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
