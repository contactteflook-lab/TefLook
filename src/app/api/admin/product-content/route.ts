import { after, type NextRequest } from "next/server";
import type { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { PRODUCT_MEDIA_LIMIT, youtubeVideoId, type ProductBlock } from "@/lib/product-content";
import {
  cleanupProductContentMedia, PRODUCT_CONTENT_BUCKET, PRODUCT_CONTENT_MEDIA_TABLE,
  PRODUCT_CONTENT_TABLE, productContentJson as json, sanitizeProductBlock,
} from "@/lib/product-content-server";
import { publicBody, PublicRequestError } from "@/lib/public-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Db = ReturnType<typeof createServiceRoleSupabaseClient>;

async function adminAction(request: NextRequest, action: (db: Db, id: string) => Promise<Response>) {
  const { createServiceRoleSupabaseClient, requireAdminApiAuth } = await import("@/lib/admin-auth-server");
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const write = request.method !== "GET";
  const permissions = auth.permissions.products;
  if (!auth.isSuperAdmin && (!permissions.view || (write && !permissions.edit))) {
    return json({ error: "Accès refusé." }, 403);
  }
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? request.nextUrl.host;
  if (write && ((origin && origin !== request.nextUrl.protocol + "//" + host)
    || request.headers.get("sec-fetch-site") === "cross-site")) {
    return json({ error: "Origine invalide." }, 403);
  }
  const id = request.nextUrl.searchParams.get("id")?.trim();
  if (!id || id.length > 200) return json({ error: "Produit invalide." }, 400);
  try {
    const db = createServiceRoleSupabaseClient();
    if (request.method !== "DELETE") {
      const { data, error } = await db.from("products").select("id").eq("id", id).maybeSingle();
      if (error && error.code !== "22P02") throw error;
      if (!data) return json({ error: "Produit introuvable." }, 404);
    }
    return await action(db, id);
  } catch (error) {
    if (error instanceof PublicRequestError) return json({ error: error.fr }, error.status);
    console.error("Product content administration", error);
    return json({ error: "Contenu produit indisponible. Vérifiez la migration Supabase et le stockage." }, 503);
  }
}

export function GET(request: NextRequest) {
  return adminAction(request, async (db, id) => {
    const { data, error } = await db.from(PRODUCT_CONTENT_TABLE).select("blocks, revision").eq("product_id", id)
      .maybeSingle<{ blocks: ProductBlock[]; revision: number }>();
    if (error) throw error;
    after(() => cleanupProductContentMedia(db));
    if (!data) return json({ blocks: [], revision: 0 });
    return json({ ...data, blocks: await Promise.all(data.blocks.map(sanitizeProductBlock)) });
  });
}

export function PUT(request: NextRequest) {
  return adminAction(request, async (db, id) => {
    const body = await publicBody(request, 3 * 1024 * 1024, (body) => body.json());
    const { productContentPublicationSchema } = await import("@/lib/product-content-validation");
    const input = productContentPublicationSchema.safeParse(body);
    if (!input.success) return json({ error: "Vérifiez les blocs, leurs réglages et les liens YouTube." }, 400);
    const blocks = await Promise.all(input.data.blocks.map(async (block) => {
      if (block.type === "richText") return sanitizeProductBlock(block);
      if (block.type === "youtube") return {
        ...block,
        video: youtubeVideoId(block.video) ?? "",
        ar: block.ar && { ...block.ar, video: youtubeVideoId(block.ar.video ?? "") ?? "" },
      };
      if (block.type === "image" || block.type === "gif") return { ...block, src: "" };
      return block;
    }));
    if (blocks.some((block) => (block.type === "image" || block.type === "gif") && !block.mediaId)) {
      return json({ error: "Sélectionnez un fichier pour chaque image ou GIF." }, 400);
    }
    const { data, error } = await db.rpc("publish_product_content", {
      product_key: id, expected_revision: input.data.revision, draft: blocks,
    });
    if (error?.code === "40001") return json({ error: "Une autre version a été publiée. Fermez et rouvrez la fiche pour la charger." }, 409);
    if (error?.code === "22023") return json({ error: "Un fichier a expiré. Sélectionnez-le de nouveau." }, 400);
    if (error?.code === "P0002") return json({ error: "Produit introuvable." }, 404);
    if (error) throw error;
    after(() => cleanupProductContentMedia(db, id));
    return json(data);
  });
}

function validGif(bytes: Buffer) {
  if (bytes.length < 20 || !/^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6)) || bytes.at(-1) !== 0x3b) return false;
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  return width > 0 && height > 0 && width <= 4096 && height <= 4096;
}

export function POST(request: NextRequest) {
  return adminAction(request, async (db, id) => {
    const form = await publicBody(request, PRODUCT_MEDIA_LIMIT + 16 * 1024, (body) => body.formData());
    const file = form.get("file");
    const kind = form.get("kind");
    const { z } = await import("zod");
    const mediaId = z.string().uuid().safeParse(form.get("mediaId"));
    if (!(file instanceof File) || !file.size || file.size > PRODUCT_MEDIA_LIMIT ||
      (kind !== "image" && kind !== "gif") || !mediaId.success) {
      return json({ error: "Sélectionnez un fichier de 4 Mo maximum." }, 400);
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = kind === "gif" ? "image/gif" : "image/webp";
    const image = kind === "image" ? (await import("@/lib/image-compress")).rasterImageInfo(bytes, mime) : null;
    const valid = kind === "gif" ? validGif(bytes) : image && !image.animated && image.width <= 4096 && image.height <= 4096;
    if (file.type !== mime || !valid) return json({ error: "Fichier GIF ou WebP invalide." }, 400);

    const { r2Configured, uploadToR2 } = await import("@/lib/r2");
    const objectKey = `product-content/${crypto.randomUUID()}.${kind === "gif" ? "gif" : "webp"}`;
    const table = db.from(PRODUCT_CONTENT_MEDIA_TABLE);
    const { error } = await table.insert({
      id: mediaId.data, product_id: id, kind, object_key: objectKey,
      backend: r2Configured ? "r2" : "supabase", state: "uploading",
    });
    if (error) throw error;

    try {
      let url: string;
      if (r2Configured) {
        url = await uploadToR2({ buffer: bytes, key: objectKey, contentType: mime, signal: AbortSignal.timeout(20_000) });
      } else {
        const bucket = db.storage.from(PRODUCT_CONTENT_BUCKET);
        const { error } = await bucket.upload(objectKey, bytes, { contentType: mime, cacheControl: "31536000" });
        if (error) throw error;
        url = bucket.getPublicUrl(objectKey).data.publicUrl;
      }
      const { data, error } = await table.update({ state: "ready", url })
        .eq("id", mediaId.data).eq("state", "uploading").select("id").single();
      if (error || !data) throw error;
      return json({ mediaId: data.id });
    } catch (error) {
      await table.update({ state: "retired" }).eq("id", mediaId.data).eq("state", "uploading");
      after(() => cleanupProductContentMedia(db, id));
      throw error;
    }
  });
}

export function DELETE(request: NextRequest) {
  return adminAction(request, async (db, id) => {
    const body = await publicBody(request, 4096, (body) => body.json());
    const { z } = await import("zod");
    const ids = z.array(z.string().uuid()).max(16).safeParse(body);
    if (!ids.success || !ids.data.length) return json({ error: "Médias invalides." }, 400);

    const { error } = await db.from(PRODUCT_CONTENT_MEDIA_TABLE).update({ state: "retired" })
      .eq("product_id", id).eq("state", "ready").in("id", ids.data);
    if (error) throw error;
    after(() => cleanupProductContentMedia(db, id));
    return json({ success: true });
  });
}
