import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import {
  HERO_CONFIGURATION_ID, HERO_CONFIGURATION_TABLE,
  HERO_IMAGE_MAX_BYTES, HERO_MAX_DIMENSION, HERO_MAX_INTERVAL, HERO_MAX_SLIDES,
  HERO_MIN_INTERVAL, HERO_VIDEO_MAX_BYTES, HERO_VIDEO_MAX_SECONDS,
} from "@/lib/hero";
import { validHeroMp4 } from "@/lib/hero-mp4";
import { rasterImageInfo } from "@/lib/image-compress";
import { boundedBody, publicBody, PublicRequestError } from "@/lib/public-request";
import { deleteFromR2, r2Configured, uploadToR2 } from "@/lib/r2";

const bucket = "hero-media";
const uuid = z.string().uuid();
const focal = z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), zoom: z.number().min(1).max(3) });
const group = z.object({
  type: z.enum(["image", "video"]),
  slides: z.array(z.object({ id: uuid, focalDesktop: focal, focalMobile: focal })).max(HERO_MAX_SLIDES),
});
const intervalSeconds = z.number().finite().min(HERO_MIN_INTERVAL).max(HERO_MAX_INTERVAL);
const config = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("shared"), intervalSeconds, shared: group }),
  z.object({ mode: z.literal("separate"), intervalSeconds, desktop: group, mobile: group }),
]);
const publication = z.object({ revision: z.number().int().min(0), batch: uuid, config });
type Db = ReturnType<typeof createServiceRoleSupabaseClient>;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function adminAction(
  request: NextRequest,
  write: boolean,
  action: (db: Db, editor: string) => Promise<NextResponse>,
) {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) return auth.response;
  const permissions = auth.permissions.whatsapp_support;
  if (!auth.isSuperAdmin && (!permissions.view || (write && !permissions.edit))) {
    return json({ error: "Accès refusé." }, 403);
  }
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? request.nextUrl.host;
  if (write && ((origin && origin !== request.nextUrl.protocol + "//" + host) ||
      request.headers.get("sec-fetch-site") === "cross-site")) {
    return json({ error: "Origine invalide." }, 403);
  }
  try {
    return await action(createServiceRoleSupabaseClient(), auth.userId);
  } catch (error) {
    if (error instanceof PublicRequestError) return json({ error: error.fr }, error.status);
    console.error("Hero administration", error);
    return json({ error: "Le service Hero est indisponible. Vérifiez la migration Supabase et le stockage." }, 503);
  }
}

async function cleanOrphans(db: Db, batch: string, editor: string) {
  try {
    const retired = await db.rpc("retire_hero_uploads", { upload_batch: batch, editor });
    if (retired.error) throw retired.error;
    for (;;) {
      const { data, error } = await db.from("hero_media").select("id, backend, object_key")
        .eq("state", "retired").limit(24);
      if (error) throw error;
      if (!data.length) return false;

      const results = await Promise.allSettled(data.map(async (media) => {
        if (media.backend === "r2") {
          await deleteFromR2(media.object_key, AbortSignal.timeout(10_000));
        } else {
          const { error: storageError } = await db.storage.from(bucket).remove([media.object_key]);
          if (storageError) throw storageError;
        }
        const { error: rowError } = await db.from("hero_media").delete().eq("state", "retired").eq("id", media.id);
        if (rowError) throw rowError;
      }));
      const errors = results.filter((result) => result.status === "rejected");
      if (errors.length) {
        console.error("Hero storage cleanup", errors);
        return true;
      }
    }
  } catch (error) {
    console.error("Hero orphan reconciliation", error);
    return true;
  }
}

export function GET(request: NextRequest) {
  return adminAction(request, false, async (db) => {
    const { data, error } = await db.from(HERO_CONFIGURATION_TABLE).select("config, revision")
      .eq("id", HERO_CONFIGURATION_ID).single();
    if (error) throw error;
    return json(data);
  });
}

export function POST(request: NextRequest) {
  return adminAction(request, true, async (db, editor) => {
    const batch = uuid.safeParse(request.nextUrl.searchParams.get("batch"));
    if (!batch.success) return json({ error: "Envoi invalide." }, 400);
    const mime = request.headers.get("content-type");
    if (mime !== "image/webp" && mime !== "video/mp4") {
      return json({ error: "Formats pris en charge : WebP et MP4 H.264." }, 415);
    }
    const type = mime === "image/webp" ? "image" : "video";
    const limit = type === "image" ? HERO_IMAGE_MAX_BYTES : HERO_VIDEO_MAX_BYTES;
    const buffer = Buffer.from(await (await boundedBody(request, limit)).arrayBuffer());
    if (type === "image") {
      const image = rasterImageInfo(buffer, mime);
      if (!image || image.animated || Math.max(image.width, image.height) > HERO_MAX_DIMENSION) {
        return json({ error: "L’image doit être un WebP fixe de 1 920 px maximum par côté." }, 400);
      }
    } else if (!validHeroMp4(buffer.buffer, buffer.byteOffset, buffer.byteLength)) {
      return json({ error: `Vidéo MP4 H.264 invalide. Limites de 1 920 px par côté, 4 Mo et ${HERO_VIDEO_MAX_SECONDS} s.` }, 400);
    }

    const id = randomUUID();
    const key = `${bucket}/${id}.${type === "image" ? "webp" : "mp4"}`;
    const backend = r2Configured ? "r2" : "supabase";
    const { error } = await db.from("hero_media").insert({
      id, batch: batch.data, owner_id: editor, type, backend, object_key: key,
    });
    if (error) throw error;

    let url: string;
    if (backend === "r2") {
      url = await uploadToR2({ buffer, key, contentType: mime, signal: AbortSignal.timeout(25_000) });
    } else {
      const storage = db.storage.from(bucket);
      const { error: uploadError } = await storage.upload(key, buffer, { contentType: mime, cacheControl: "31536000" });
      if (uploadError) throw uploadError;
      url = storage.getPublicUrl(key).data.publicUrl;
    }

    const ready = await db.from("hero_media").update({ state: "ready", url }).eq("id", id)
      .eq("state", "uploading").select("id").single();
    if (ready.error) throw ready.error;
    return json({ id }, 201);
  });
}

export function PUT(request: NextRequest) {
  return adminAction(request, true, async (db, editor) => {
    const parsed = publication.safeParse(await publicBody(request, 16_384, (body) => body.json()));
    if (!parsed.success) return json({ error: "Configuration Hero invalide." }, 400);
    const { revision, batch, config } = parsed.data;
    const { data, error } = await db.rpc("publish_hero", {
      expected_revision: revision, draft: config, upload_batch: batch, editor,
    });
    if (error?.code === "40001") return json({ error: "Le Hero a été modifié ailleurs. Rechargez la configuration avant de réessayer." }, 409);
    if (error?.code === "22023") return json({ error: "Un média n’est plus disponible. Rechargez la configuration avant de réessayer." }, 400);
    if (error) throw error;
    const cleanupPending = await cleanOrphans(db, batch, editor);
    return json({ ...data, cleanupPending });
  });
}

export function DELETE(request: NextRequest) {
  return adminAction(request, true, async (db, editor) => {
    const batch = uuid.safeParse(request.nextUrl.searchParams.get("batch"));
    if (!batch.success) return json({ error: "Envoi invalide." }, 400);
    const cleanupPending = await cleanOrphans(db, batch.data, editor);
    return json({ cleanupPending });
  });
}
