import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { compressImageForStorage, extensionFromMime } from "@/lib/image-compress";
import { ONE_YEAR_CACHE_CONTROL } from "@/lib/storage-images";
import { R2_BUCKET_NAME, R2_CACHE_CONTROL, r2Configured } from "@/lib/r2";
import {
  deleteResearchStorageUrls,
  RESEARCH_ASSETS_BUCKET,
  uploadBufferToResearchAssetsStorage,
} from "@/lib/storage-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getDbClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const researchIdRaw = formData.get("researchId");
    const researchId =
      typeof researchIdRaw === "string" ? researchIdRaw.trim() : "";

    if (!file) {
      return NextResponse.json(
        { error: "Aucun fichier image reçu." },
        { status: 400 }
      );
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
            "Format non supporté. Utilisez WebP, JPG, PNG, GIF, SVG ou AVIF.",
        },
        { status: 400 }
      );
    }

    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: "L'image dépasse 5 Mo." },
        { status: 400 }
      );
    }

    const sourceBuffer = Buffer.from(await file.arrayBuffer());

    if (r2Configured || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      const { url: publicUrl, contentType, size } = await uploadBufferToResearchAssetsStorage({
        buffer: sourceBuffer,
        contentType: file.type,
        fileNameHint: file.name,
        folder: researchId ? `doc-${researchId.slice(0, 8)}` : "docs",
      });

      // Optionally append to tracked image_urls array immediately if researchId provided
      if (researchId) {
        try {
          const db = getDbClient(req);
          const { data: row } = await db
            .from("brand_research_items")
            .select("image_urls, cover_image_url")
            .eq("id", researchId)
            .maybeSingle();

          if (row) {
            const existing = Array.isArray(row.image_urls) ? row.image_urls : [];
            if (!existing.includes(publicUrl)) {
              await db
                .from("brand_research_items")
                .update({
                  image_urls: [...existing, publicUrl],
                  cover_image_url: row.cover_image_url || publicUrl,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", researchId);
            }
          }
        } catch {
          // Ignore if column not yet migrated; PATCH save handles tracking cleanly
        }
      }

      return NextResponse.json({
        success: true,
        url: publicUrl,
        bucket: r2Configured ? R2_BUCKET_NAME : RESEARCH_ASSETS_BUCKET,
        storage: r2Configured ? "r2" : "supabase",
        contentType,
        cacheControl: r2Configured ? R2_CACHE_CONTROL : ONE_YEAR_CACHE_CONTROL,
        size,
      });
    }

    // Local dev fallback when SUPABASE_SERVICE_ROLE_KEY is absent
    if (process.env.NODE_ENV !== "production") {
      const { buffer, contentType } = await compressImageForStorage(sourceBuffer, file.type);
      const rawExt = path.extname(file.name);
      const ext = extensionFromMime(contentType, rawExt);
      const cleanBaseName =
        path
          .basename(file.name, rawExt || ext)
          .replace(/[^a-zA-Z0-9_-]/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 24) || "doc";
      const uniqueFileName = `research-${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${cleanBaseName}${ext}`;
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
    }

    return NextResponse.json(
      {
        error:
          "SUPABASE_SERVICE_ROLE_KEY manquante : impossible d'envoyer vers research-assets.",
      },
      { status: 500 }
    );
  } catch (err) {
    console.error("POST /api/admin/research/assets error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors de l'upload vers research-assets.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const sp = new URL(req.url).searchParams;
    let url = sp.get("url")?.trim() || "";
    let researchId = sp.get("researchId")?.trim() || "";

    if (!url) {
      const body = await req.json().catch(() => null);
      url = typeof body?.url === "string" ? body.url.trim() : "";
      researchId =
        typeof body?.researchId === "string" ? body.researchId.trim() : researchId;
    }

    if (!url) {
      return NextResponse.json(
        { error: "URL de l'image requise." },
        { status: 400 }
      );
    }

    const cleanup = await deleteResearchStorageUrls([url]);

    if (researchId) {
      try {
        const db = getDbClient(req);
        const { data: row } = await db
          .from("brand_research_items")
          .select("image_urls, cover_image_url")
          .eq("id", researchId)
          .maybeSingle();

        if (row) {
          const nextImages = (Array.isArray(row.image_urls) ? row.image_urls : []).filter(
            (u: string) => u !== url
          );
          const nextCover =
            row.cover_image_url === url ? nextImages[0] || "" : row.cover_image_url || "";
          await db
            .from("brand_research_items")
            .update({
              image_urls: nextImages,
              cover_image_url: nextCover,
              updated_at: new Date().toISOString(),
            })
            .eq("id", researchId);
        }
      } catch {
        // Ignore if columns are not yet added
      }
    }

    return NextResponse.json({
      success: true,
      url,
      removedPaths: cleanup.removedPaths,
      localRemoved: cleanup.localRemoved,
    });
  } catch (err) {
    console.error("DELETE /api/admin/research/assets error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de l'image." },
      { status: 500 }
    );
  }
}
