import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { R2_BUCKET_NAME, r2Configured } from "@/lib/r2";
import {
  deleteResearchAssetsFromProject2,
  getSupabaseResearchClient,
  RESEARCH_ASSETS_BUCKET,
  uploadResearchAssetToProject2,
} from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const rawEntryId =
      formData.get("researchId") ?? formData.get("entryId") ?? "";
    const entryId = typeof rawEntryId === "string" ? rawEntryId.trim() : "";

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
        { error: "Format non supporté. Utilisez WebP, JPG, PNG, GIF ou SVG." },
        { status: 400 }
      );
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "L'image dépasse 5 Mo." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { url: publicUrl, contentType, size } = await uploadResearchAssetToProject2({
      buffer,
      contentType: file.type,
      fileNameHint: file.name,
      folder: entryId ? `entry-${entryId.slice(0, 8)}` : "entries",
    });

    if (entryId) {
      try {
        const db = getSupabaseResearchClient();
        const { data: row } = await db
          .from("product_research_entries")
          .select("image_urls, thumbnail_url")
          .eq("id", entryId)
          .maybeSingle();

        if (row) {
          const existing = Array.isArray(row.image_urls) ? row.image_urls : [];
          if (!existing.includes(publicUrl)) {
            await db
              .from("product_research_entries")
              .update({
                image_urls: [...existing, publicUrl],
                thumbnail_url: row.thumbnail_url || publicUrl,
                updated_at: new Date().toISOString(),
              })
              .eq("id", entryId);
          }
        }
      } catch {
        // Non-blocking DB array sync
      }
    }

    return NextResponse.json({
      success: true,
      url: publicUrl,
      bucket: r2Configured ? R2_BUCKET_NAME : RESEARCH_ASSETS_BUCKET,
      project: "teflook-research-lab",
      contentType,
      size,
    });
  } catch (err) {
    console.error("POST /api/research/assets error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors de l'upload dans research-assets (Project 2).",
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
    let entryId =
      sp.get("entryId")?.trim() || sp.get("researchId")?.trim() || "";

    if (!url) {
      const body = await req.json().catch(() => null);
      url = typeof body?.url === "string" ? body.url.trim() : "";
      entryId =
        typeof body?.entryId === "string"
          ? body.entryId.trim()
          : typeof body?.researchId === "string"
          ? body.researchId.trim()
          : entryId;
    }

    if (!url) {
      return NextResponse.json(
        { error: "URL de l'image requise." },
        { status: 400 }
      );
    }

    const removedPaths = await deleteResearchAssetsFromProject2([url]);

    if (entryId) {
      try {
        const db = getSupabaseResearchClient();
        const { data: row } = await db
          .from("product_research_entries")
          .select("image_urls, thumbnail_url")
          .eq("id", entryId)
          .maybeSingle();

        if (row) {
          const nextImages = (Array.isArray(row.image_urls) ? row.image_urls : []).filter(
            (u: string) => u !== url
          );
          const nextThumb =
            row.thumbnail_url === url ? nextImages[0] || "" : row.thumbnail_url || "";
          await db
            .from("product_research_entries")
            .update({
              image_urls: nextImages,
              thumbnail_url: nextThumb,
              updated_at: new Date().toISOString(),
            })
            .eq("id", entryId);
        }
      } catch {}
    }

    return NextResponse.json({
      success: true,
      url,
      removedPaths,
    });
  } catch (err) {
    console.error("DELETE /api/research/assets error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de l'image." },
      { status: 500 }
    );
  }
}
