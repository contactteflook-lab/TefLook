import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canAccessBrandLab } from "@/lib/admin-brand-lab-access";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { IMAGE_UPLOAD_LIMIT, InvalidImageError } from "@/lib/image-compress";
import { PublicRequestError, publicBody } from "@/lib/public-request";
import { isResearchAssetId, isResearchRecordId, researchAssetIdFromUrl } from "@/lib/research-asset-id";

type AssetStore = {
  adminPath: string;
  getDb: () => SupabaseClient;
  table: "brand_research_items" | "product_research_entries";
  cover: "cover_image_url" | "thumbnail_url";
  folderPrefix: "doc" | "entry";
  bucket: () => string;
  upload: (params: { buffer: Buffer; contentType: string; fileNameHint: string; folder: string }) =>
    Promise<{ url: string; contentType: string; size: number }>;
  remove: (urls: string[], recordId: string) => Promise<string[]>;
};

const maxBytes = IMAGE_UPLOAD_LIMIT;
const rasterTypes = new Set(["image/webp", "image/jpeg", "image/jpg", "image/png"]);

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function researchAssetHandlers(store: AssetStore) {
  async function readRecord(db: SupabaseClient, id: string) {
    const { data, error } = await db.from(store.table)
      .select(`image_urls,updated_at,cover:${store.cover}`).eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const images: string[] = Array.isArray(data.image_urls)
      ? data.image_urls.filter((value: unknown): value is string => typeof value === "string")
      : [];
    return { images, cover: typeof data.cover === "string" ? data.cover : "", updatedAt: data.updated_at };
  }

  async function writeRecord(db: SupabaseClient, id: string, version: string, images: string[], cover: string) {
    const { data, error } = await db.from(store.table)
      .update({ image_urls: images, [store.cover]: cover, updated_at: new Date().toISOString() })
      .eq("id", id).eq("updated_at", version).select("id").maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async function POST(req: NextRequest) {
    const auth = await requireAdminApiAuth(req);
    if (!auth.authorized) return auth.response;
    if (!canAccessBrandLab(auth, store.adminPath, "edit")) return reply({ error: "Permission insuffisante." }, 403);
    if (Number(req.headers.get("content-length")) > maxBytes + 64 * 1024) {
      return reply({ error: "L'image dépasse 5 Mo." }, 413);
    }
    try {
      const form = await publicBody(req, maxBytes + 64 * 1024, (body) => body.formData());
      const file = form?.get("file");
      const id = form?.get("researchId") ?? form?.get("entryId");
      if (!isResearchRecordId(id) || !(file instanceof File) || !file.size) {
        return reply({ error: "Un dossier de recherche et un fichier image sont requis." }, 400);
      }
      if (file.size > maxBytes) return reply({ error: "L'image dépasse 5 Mo." }, 413);
      if (!rasterTypes.has(file.type)) {
        return reply({ error: "Format non supporté. Utilisez WebP, JPG, PNG." }, 415);
      }
      const db = store.getDb();
      const record = await readRecord(db, id);
      if (!record) return reply({ error: "Dossier de recherche introuvable." }, 404);
      const uploaded = await store.upload({
        buffer: Buffer.from(await file.arrayBuffer()),
        contentType: file.type, fileNameHint: file.name, folder: `${store.folderPrefix}-${id}`,
      });
      try {
        let current: Awaited<ReturnType<typeof readRecord>> = record;
        for (let attempt = 0; current && attempt < 3; attempt++) {
          if (await writeRecord(db, id, current.updatedAt, [...current.images, uploaded.url], current.cover || uploaded.url)) {
            return reply({ success: true, ...uploaded, bucket: store.bucket(), assetId: researchAssetIdFromUrl(uploaded.url) });
          }
          current = await readRecord(db, id);
        }
        // The PATCH that won the race may have removed the record.
        await store.remove([uploaded.url], id);
        return reply({ error: "Le dossier a changé. Réessayez l’envoi." }, 409);
      } catch (error) {
        // An ambiguous database/network result may have committed the attachment.
        const current = await readRecord(db, id).catch(() => undefined);
        if (current !== undefined && !current?.images.includes(uploaded.url)) {
          await store.remove([uploaded.url], id).catch(() => {});
        }
        throw error;
      }
    } catch (error) {
      if (error instanceof PublicRequestError) return reply({ error: error.fr }, error.status);
      if (error instanceof InvalidImageError) return reply({ error: error.message }, 415);
      console.error("Research image upload failed", error);
      return reply({ error: "Erreur lors de l'envoi de l'image." }, 500);
    }
  }

  async function DELETE(req: NextRequest) {
    const auth = await requireAdminApiAuth(req);
    if (!auth.authorized) return auth.response;
    if (!canAccessBrandLab(auth, store.adminPath, "edit")) return reply({ error: "Permission insuffisante." }, 403);
    const body = await req.json().catch(() => null);
    const query = req.nextUrl.searchParams;
    const id = body?.researchId ?? body?.entryId ?? query.get("researchId") ?? query.get("entryId");
    const assetId = body?.assetId ?? query.get("assetId");
    if (!isResearchRecordId(id) || !isResearchAssetId(assetId)) {
      return reply({ error: "Les identifiants du dossier et de l’image sont requis." }, 400);
    }
    try {
      const db = store.getDb();
      const record = await readRecord(db, id);
      if (!record) return reply({ error: "Dossier de recherche introuvable." }, 404);
      const matches = [...new Set([...record.images, record.cover])].filter((url) =>
        researchAssetIdFromUrl(url) === assetId);
      if (matches.length === 0) return reply({ error: "Image introuvable dans ce dossier." }, 404);
      if (matches.length !== 1) return reply({ error: "Identifiant d’image ambigu." }, 409);
      const url = matches[0];
      const removedPaths = await store.remove([url], id);
      let current: Awaited<ReturnType<typeof readRecord>> = record;
      for (let attempt = 0; current && attempt < 3; attempt++) {
        const images = current.images.filter((image) => image !== url);
        const cover = current.cover === url ? images[0] || "" : current.cover;
        if (await writeRecord(db, id, current.updatedAt, images, cover)) {
          return reply({ success: true, url, removedPaths, localRemoved: 0 });
        }
        current = await readRecord(db, id);
      }
      if (!current) return reply({ success: true, url, removedPaths, localRemoved: 0 });
      return reply({ error: "Le dossier a changé. Réessayez la suppression." }, 409);
    } catch (error) {
      console.error("Research image deletion failed", error);
      return reply({ error: "Erreur lors de la suppression de l'image." }, 500);
    }
  }

  return { POST, DELETE };
}
