import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRODUCTS_BUCKET = "products";
const ONE_YEAR_CACHE_CONTROL = "31536000";

function extensionFromMime(mimeType: string, fallbackExt: string): string {
  switch (mimeType) {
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

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });
    }

    // Validate mime type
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

    // Limit size to 10MB
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: "L'image dépasse la taille maximale autorisée (10 Mo)." },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const rawExt = path.extname(file.name);
    const ext = extensionFromMime(file.type, rawExt);
    const cleanBaseName = path
      .basename(file.name, rawExt || ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 30) || "product";
    const uniqueSuffix = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const uniqueFileName = `prod-${uniqueSuffix}-${cleanBaseName}${ext}`;
    const storagePath = `catalog/${uniqueFileName}`;
    const contentType = file.type || "image/webp";

    // 1. Primary path: Upload optimized image directly to Supabase Storage ("products" bucket)
    const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
    const storageClient = hasServiceRole
      ? createServiceRoleSupabaseClient()
      : createRouteSupabaseClient(req).supabase;

    try {
      let { error: uploadError } = await storageClient.storage
        .from(PRODUCTS_BUCKET)
        .upload(storagePath, buffer, {
          contentType,
          cacheControl: ONE_YEAR_CACHE_CONTROL,
          upsert: false,
        });

      // If bucket doesn't exist yet and service role is configured, create it and retry once
      if (
        uploadError &&
        hasServiceRole &&
        /bucket.*not.*found/i.test(uploadError.message || "")
      ) {
        await storageClient.storage.createBucket(PRODUCTS_BUCKET, {
          public: true,
        });
        const retry = await storageClient.storage
          .from(PRODUCTS_BUCKET)
          .upload(storagePath, buffer, {
            contentType,
            cacheControl: ONE_YEAR_CACHE_CONTROL,
            upsert: false,
          });
        uploadError = retry.error;
      }

      if (!uploadError) {
        const { data: publicUrlData } = storageClient.storage
          .from(PRODUCTS_BUCKET)
          .getPublicUrl(storagePath);

        if (publicUrlData?.publicUrl) {
          return NextResponse.json({
            success: true,
            url: publicUrlData.publicUrl,
            storage: "supabase",
            fileName: uniqueFileName,
            contentType,
            cacheControl: ONE_YEAR_CACHE_CONTROL,
            size: file.size,
          });
        }
      } else {
        console.warn("Supabase Storage upload failed, falling back:", uploadError);
      }
    } catch (storageErr) {
      console.warn("Supabase Storage exception, falling back:", storageErr);
    }

    // 2. Fallback: save locally (works in local dev, Docker, VPS)
    try {
      const uploadsDir = path.join(process.cwd(), "public", "uploads");
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const filePath = path.join(uploadsDir, uniqueFileName);
      fs.writeFileSync(filePath, buffer);

      return NextResponse.json({
        success: true,
        url: `/uploads/${uniqueFileName}`,
        storage: "local",
        fileName: uniqueFileName,
        contentType,
        size: file.size,
      });
    } catch (fsError) {
      // 3. Final fallback on read-only serverless filesystems: compressed Data URL
      console.warn(
        "Local filesystem write failed (serverless environment), returning data URL:",
        fsError
      );
      const base64 = buffer.toString("base64");
      const dataUrl = `data:${contentType};base64,${base64}`;

      return NextResponse.json({
        success: true,
        url: dataUrl,
        storage: "inline",
        fileName: uniqueFileName,
        contentType,
        size: file.size,
      });
    }
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors du téléversement de l'image." },
      { status: 500 }
    );
  }
}
