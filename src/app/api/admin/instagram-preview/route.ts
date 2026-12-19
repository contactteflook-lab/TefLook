import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import {
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { deleteFromR2, r2Configured, uploadToR2 } from "@/lib/r2";
import { PublicRequestError, publicBody } from "@/lib/public-request";
import { InvalidImageError, extensionFromMime, validateImageForStorage } from "@/lib/image-compress";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const BUCKET_NAME = "instagram-preview-assets";
const R2_STORAGE_PREFIX = `r2:${BUCKET_NAME}/`;
const STUDIO_MIGRATION = "20261215000000_repair_instagram_studio.sql";
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const PROFILE_FIELDS =
  "handle, display_name, bio, bio_link, avatar_url, posts_count, followers_count, following_count";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export type InstagramAssetType = "highlight" | "post" | "reel";

export interface InstagramProfileConfig {
  handle: string;
  display_name: string;
  bio: string;
  bio_link: string;
  avatar_url: string | null;
  posts_count: string;
  followers_count: string;
  following_count: string;
}

const DEFAULT_PROFILE: InstagramProfileConfig = {
  handle: "teflook",
  display_name: "Maison TefLook 🇲🇦",
  bio: "Outils et activités sans écran · 3–14 ans\nLivraison Cash on Delivery partout au Maroc 🚚",
  bio_link: "teflook.com",
  avatar_url: null,
  posts_count: "12",
  followers_count: "14,2 K",
  following_count: "48",
};

function profileBio(bio: string | null | undefined): string {
  const oldDefault = "Éveil Montessori & Jouets en Bois Durable\nLivraison Cash on Delivery partout au Maroc 🚚";
  return bio == null || bio === oldDefault ? DEFAULT_PROFILE.bio : bio;
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const msg = (err.message || "").toLowerCase();
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    msg.includes("could not find the table")
  );
}

class StudioRequestError extends Error {
  constructor(message: string, readonly status: number, readonly needsMigration = false) {
    super(message);
  }
}

function studioErrorResponse(error: unknown, action: string) {
  if (error instanceof StudioRequestError) {
    return NextResponse.json(
      { error: error.message, needsMigration: error.needsMigration },
      { status: error.status, headers: NO_STORE_HEADERS }
    );
  }
  console.error(`Studio Instagram — ${action}:`, error);
  const code = error instanceof Error ? error.name : "UNKNOWN";
  return NextResponse.json(
    { error: `${action} : erreur inattendue (${code}). Consultez les journaux de la route Studio Instagram.` },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

function databaseError(
  action: string,
  error: { code?: string; message: string } | null
) {
  if (isMissingTableError(error) || (error && ["42703", "PGRST204", "42P10"].includes(error.code || ""))) {
    return new StudioRequestError(
      `${action} : ${error?.message} Appliquez ${STUDIO_MIGRATION} sur Supabase Account 3.`,
      503,
      true
    );
  }
  if (error?.code === "42501" || /invalid api key|invalid jwt|permission denied/i.test(error?.message || "")) {
    return new StudioRequestError(
      `${action} : accès Supabase refusé. Vérifiez que SUPABASE_SERVICE_ROLE_KEY appartient au projet NEXT_PUBLIC_SUPABASE_URL et dispose des droits Studio.`,
      503
    );
  }
  return new StudioRequestError(
    `${action} : ${error?.message || "Supabase n’a renvoyé aucune ligne."}${error?.code ? ` (${error.code})` : ""}`,
    502
  );
}

function studioSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!url || !URL.canParse(url) || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new StudioRequestError(
      "Supabase Studio : renseignez NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY du projet Account 3.",
      503
    );
  }
  return createServiceRoleSupabaseClient();
}

const studioImageLimit = 10 * 1024 * 1024;

async function readFormData(req: NextRequest) {
  try {
    return await publicBody(req, studioImageLimit + 64 * 1024, (body) => body.formData());
  } catch (error) {
    if (error instanceof PublicRequestError && error.status === 413) throw new StudioRequestError(error.fr, 413);
    throw new StudioRequestError("Formulaire illisible. Renvoyez le formulaire multipart depuis le Studio Instagram.", 400);
  }
}

function isMissingColumnError(err: { code?: string; message?: string } | null, col: string): boolean {
  if (!err) return false;
  const msg = (err.message || "").toLowerCase();
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    (msg.includes(col.toLowerCase()) && (msg.includes("column") || msg.includes("schema cache")))
  );
}

async function cleanupExpiredAssets(
  supabaseAdmin: ReturnType<typeof createServiceRoleSupabaseClient>
): Promise<number> {
  try {
    const nowIso = new Date().toISOString();
    const { data: expiredRows, error: fetchErr } = await supabaseAdmin
      .from("instagram_preview_assets")
      .select("id, storage_path")
      .lt("expires_at", nowIso);

    if (fetchErr || !expiredRows || expiredRows.length === 0) {
      return 0;
    }

    const storagePaths = expiredRows
      .map((r) => r.storage_path)
      .filter((p): p is string => typeof p === "string" && p.length > 0);

    const expiredIds = expiredRows.map((r) => r.id);
    const { error: deleteError } = await supabaseAdmin
      .from("instagram_preview_assets")
      .delete()
      .in("id", expiredIds);
    if (deleteError) throw deleteError;

    await removeStoredImages(supabaseAdmin, storagePaths);
    return expiredIds.length;
  } catch (err) {
    console.warn("cleanupExpiredAssets warning:", err);
    return 0;
  }
}

async function removeStoredImages(
  supabaseAdmin: ReturnType<typeof createServiceRoleSupabaseClient>,
  paths: string[]
): Promise<void> {
  const supabasePaths: string[] = [];
  for (const storagePath of paths) {
    if (storagePath.startsWith(R2_STORAGE_PREFIX)) {
      await deleteFromR2(storagePath.slice("r2:".length)).catch((error) => {
        console.warn("Failed to delete Instagram preview image from R2:", error);
      });
    } else {
      supabasePaths.push(storagePath);
    }
  }
  if (supabasePaths.length > 0) {
    try {
      const { error } = await supabaseAdmin.storage.from(BUCKET_NAME).remove(supabasePaths);
      if (error) console.warn("Failed to delete Instagram preview image from Supabase:", error.message);
    } catch (error) {
      console.warn("Failed to delete Instagram preview image from Supabase:", error);
    }
  }
}

function describeR2Error(error: unknown): string {
  const failure = error as { code?: string; name?: string; message?: string; cause?: { code?: string } } | null;
  const code = failure?.code || failure?.cause?.code || failure?.name || "UNKNOWN";
  if (code === "R2_CONFIG" && failure?.message) return failure.message;
  if (code === "NoSuchBucket" || code === "InvalidBucketName") {
    return `Cloudflare R2 (${code}) : vérifiez R2_BUCKET_NAME et le compte associé à R2_ENDPOINT.`;
  }
  if (["AccessDenied", "InvalidAccessKeyId", "SignatureDoesNotMatch"].includes(code)) {
    return `Cloudflare R2 (${code}) : vérifiez les identifiants R2 et les droits d’écriture sur le bucket.`;
  }
  return `Cloudflare R2 (${code}) : vérifiez l’URL S3 R2_ENDPOINT et la connexion HTTPS au compte R2.`;
}

async function uploadImageToStorage(
  supabaseAdmin: ReturnType<typeof createServiceRoleSupabaseClient>,
  file: File,
  folder: string
): Promise<{ imageUrl: string; storagePath: string; byteLength: number }> {
  const bytes = Buffer.from(await file.arrayBuffer());
  let image: ReturnType<typeof validateImageForStorage>;
  try {
    image = validateImageForStorage(bytes, file.type, studioImageLimit);
  } catch (error) {
    if (error instanceof InvalidImageError) throw new StudioRequestError(error.message, 400);
    throw error;
  }
  const { buffer, contentType } = image;
  const ext = extensionFromMime(contentType);
  const storagePath = `${folder}/${randomUUID()}${ext}`;

  let r2Failure = "";
  if (r2Configured) {
    const key = `${BUCKET_NAME}/${storagePath}`;
    try {
      const imageUrl = await uploadToR2({
        buffer, key, contentType, signal: AbortSignal.timeout(8000),
      });
      return { imageUrl, storagePath: `r2:${key}`, byteLength: buffer.length };
    } catch (error) {
      r2Failure = `${describeR2Error(error)} `;
      console.warn("Studio Instagram utilise Supabase Storage :", r2Failure);
    }
  }

  const bucket = supabaseAdmin.storage.from(BUCKET_NAME);
  const { error } = await bucket.upload(storagePath, buffer, { contentType, upsert: false });
  if (error) {
    const missingBucket = /bucket not found|nosuchbucket/i.test(error.message) ||
      ("error" in error && error.error === "NoSuchBucket");
    throw new StudioRequestError(
      missingBucket
        ? `${r2Failure}Supabase Storage : bucket ${BUCKET_NAME} introuvable. Appliquez ${STUDIO_MIGRATION} sur Supabase Account 3.`
        : `${r2Failure}Supabase Storage (${BUCKET_NAME}) : ${error.message}. Vérifiez la configuration du bucket et la clé service role du projet Account 3.`,
      missingBucket ? 503 : 502,
      missingBucket
    );
  }

  return { imageUrl: bucket.getPublicUrl(storagePath).data.publicUrl, storagePath, byteLength: buffer.length };
}

function validateImageFile(file: File): string | null {
  const validTypes = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
  ]);
  if (!validTypes.has(file.type)) {
    return "Format non supporté. Utilisez JPG, PNG ou WebP.";
  }
  if (file.size === 0) return "Le fichier image est vide.";
  if (file.size > studioImageLimit) {
    return "L'image dépasse 10 Mo.";
  }
  return null;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.instagram_preview.view) {
    return NextResponse.json(
      { error: "Accès refusé : permission instagram_preview.view requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabaseAdmin = studioSupabase();

    // Automatically purge assets older than 30 days on load
    const deletedExpiredCount = await cleanupExpiredAssets(supabaseAdmin);

    let assetsRes = await supabaseAdmin
      .from("instagram_preview_assets")
      .select(
        "id, asset_type, title, caption, image_url, storage_path, original_size, compressed_size, sort_order, show_in_main_grid, created_by, expires_at, created_at"
      )
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

    // Graceful fallback if sort_order or show_in_main_grid column hasn't been added yet
    if (
      assetsRes.error &&
      (isMissingColumnError(assetsRes.error, "sort_order") ||
        isMissingColumnError(assetsRes.error, "show_in_main_grid"))
    ) {
      const fallbackRes = await supabaseAdmin
        .from("instagram_preview_assets")
        .select(
          "id, asset_type, title, caption, image_url, storage_path, original_size, compressed_size, created_by, expires_at, created_at"
        )
        .order("created_at", { ascending: false });
      assetsRes = {
        ...fallbackRes,
        data: fallbackRes.data
          ? fallbackRes.data.map((r, idx) => ({
              ...r,
              sort_order: idx,
              show_in_main_grid: true,
            }))
          : null,
      } as typeof assetsRes;
    }

    if (assetsRes.error) {
      if (isMissingTableError(assetsRes.error)) {
        return NextResponse.json(
          {
            assets: [],
            profile: DEFAULT_PROFILE,
            needsMigration: true,
            deletedExpiredCount: 0,
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: assetsRes.error.message || "Erreur lors du chargement des visuels." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    let profile: InstagramProfileConfig = DEFAULT_PROFILE;
    const { data: profileRow, error: profileErr } = await supabaseAdmin
      .from("instagram_preview_profile")
      .select(
        PROFILE_FIELDS
      )
      .eq("id", "default")
      .maybeSingle();

    if (!profileErr && profileRow) {
      profile = {
        handle: profileRow.handle || DEFAULT_PROFILE.handle,
        display_name: profileRow.display_name ?? DEFAULT_PROFILE.display_name,
        bio: profileBio(profileRow.bio),
        bio_link: profileRow.bio_link ?? DEFAULT_PROFILE.bio_link,
        avatar_url: profileRow.avatar_url || null,
        posts_count: profileRow.posts_count ?? DEFAULT_PROFILE.posts_count,
        followers_count:
          profileRow.followers_count ?? DEFAULT_PROFILE.followers_count,
        following_count:
          profileRow.following_count ?? DEFAULT_PROFILE.following_count,
      };
    } else if (profileErr && isMissingColumnError(profileErr, "posts_count")) {
      const { data: fallbackProfile } = await supabaseAdmin
        .from("instagram_preview_profile")
        .select("handle, display_name, bio, bio_link, avatar_url")
        .eq("id", "default")
        .maybeSingle();
      if (fallbackProfile) {
        profile = {
          ...DEFAULT_PROFILE,
          handle: fallbackProfile.handle || DEFAULT_PROFILE.handle,
          display_name: fallbackProfile.display_name ?? DEFAULT_PROFILE.display_name,
          bio: profileBio(fallbackProfile.bio),
          bio_link: fallbackProfile.bio_link ?? DEFAULT_PROFILE.bio_link,
          avatar_url: fallbackProfile.avatar_url || null,
        };
      }
    } else if (profileErr) {
      return studioErrorResponse(databaseError("Lecture du profil Instagram", profileErr), "Lecture du profil Instagram");
    }

    return NextResponse.json(
      {
        assets: assetsRes.data || [],
        profile,
        needsMigration: Boolean(profileErr),
        deletedExpiredCount,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return studioErrorResponse(err, "Chargement du Studio Instagram");
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.instagram_preview.edit) {
    return NextResponse.json(
      { error: "Accès refusé : permission instagram_preview.edit requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const formData = await readFormData(req);
    const file = formData.get("file");
    const rawType = String(formData.get("asset_type") || "").trim();
    const title = String(formData.get("title") || "").trim().slice(0, 80);
    const caption = String(formData.get("caption") || "").trim().slice(0, 400);
    const showInMainGrid =
      String(formData.get("show_in_main_grid") ?? "true") !== "false";
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Aucun fichier image reçu." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const originalSize = Number(formData.get("original_size") || file.size);

    if (rawType !== "highlight" && rawType !== "post" && rawType !== "reel") {
      return NextResponse.json(
        { error: "Type de visuel invalide (highlight, post ou reel requis)." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const assetType: InstagramAssetType = rawType;

    const fileError = validateImageFile(file);
    if (fileError) {
      return NextResponse.json(
        { error: fileError },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabaseAdmin = studioSupabase();
    await cleanupExpiredAssets(supabaseAdmin);

    const { imageUrl, storagePath: savedStoragePath, byteLength } =
      await uploadImageToStorage(supabaseAdmin, file, assetType);

    const expiresAt = new Date(Date.now() + THIRTY_DAYS_MS).toISOString();

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from("instagram_preview_assets")
      .insert([
        {
          asset_type: assetType,
          title,
          caption,
          image_url: imageUrl,
          storage_path: savedStoragePath,
          original_size: Number.isFinite(originalSize) ? Math.round(originalSize) : 0,
          compressed_size: byteLength,
          sort_order: 0,
          show_in_main_grid: showInMainGrid,
          created_by: auth.email,
          expires_at: expiresAt,
        },
      ])
      .select(
        "id, asset_type, title, caption, image_url, storage_path, original_size, compressed_size, sort_order, show_in_main_grid, created_by, expires_at, created_at"
      )
      .single();

    if (insertErr || !inserted) {
      if (savedStoragePath) {
        await removeStoredImages(supabaseAdmin, [savedStoragePath]);
      }
      throw databaseError("Enregistrement du visuel Instagram", insertErr);
    }

    return NextResponse.json(
      { asset: inserted },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return studioErrorResponse(err, "Téléversement du visuel Instagram");
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.instagram_preview.edit) {
    return NextResponse.json(
      { error: "Accès refusé : permission instagram_preview.edit requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const contentType = req.headers.get("content-type") || "";
    const supabaseAdmin = studioSupabase();

    // JSON body -> reorder assets OR quick toggle show_in_main_grid
    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => null);
      const reorderIds = Array.isArray(body?.reorder)
        ? (body.reorder as unknown[]).filter((x): x is string => typeof x === "string")
        : null;

      if (reorderIds && reorderIds.length > 0) {
        await Promise.all(
          reorderIds.map((id, idx) =>
            supabaseAdmin
              .from("instagram_preview_assets")
              .update({ sort_order: idx })
              .eq("id", id)
          )
        );
        return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
      }

      if (typeof body?.id === "string" && typeof body?.show_in_main_grid === "boolean") {
        const { data: updated, error: toggleErr } = await supabaseAdmin
          .from("instagram_preview_assets")
          .update({ show_in_main_grid: body.show_in_main_grid })
          .eq("id", body.id.trim())
          .select(
            "id, asset_type, title, caption, image_url, storage_path, original_size, compressed_size, sort_order, show_in_main_grid, created_by, expires_at, created_at"
          )
          .single();

        if (toggleErr || !updated) {
          return NextResponse.json(
            { error: toggleErr?.message || "Impossible de mettre à jour le visuel." },
            { status: 500, headers: NO_STORE_HEADERS }
          );
        }
        return NextResponse.json({ asset: updated }, { status: 200, headers: NO_STORE_HEADERS });
      }

      return NextResponse.json(
        { error: "Requête PATCH invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // FormData -> edit asset metadata and/or swap image
    const formData = await readFormData(req);
    const id = String(formData.get("id") || "").trim();
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant du visuel requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("instagram_preview_assets")
      .select("id, asset_type, storage_path")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr) throw databaseError("Lecture du visuel Instagram", fetchErr);
    if (!existing) {
      return NextResponse.json(
        { error: "Visuel introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const rawType = String(formData.get("asset_type") || existing.asset_type).trim();
    if (rawType !== "highlight" && rawType !== "post" && rawType !== "reel") {
      return NextResponse.json(
        { error: "Type de visuel invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const title = String(formData.get("title") ?? "").trim().slice(0, 80);
    const caption = String(formData.get("caption") ?? "").trim().slice(0, 400);
    const showInMainGridRaw = formData.get("show_in_main_grid");
    const file = formData.get("file");

    const updates: Record<string, unknown> = {
      asset_type: rawType,
      title,
      caption,
    };
    if (showInMainGridRaw !== null) {
      updates.show_in_main_grid = String(showInMainGridRaw) !== "false";
    }

    let replacement: Awaited<ReturnType<typeof uploadImageToStorage>> | undefined;
    if (file !== null) {
      if (!(file instanceof File)) throw new StudioRequestError("Le visuel doit être un fichier image.", 400);
      const fileError = validateImageFile(file);
      if (fileError) {
        return NextResponse.json(
          { error: fileError },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const originalSize = Number(formData.get("original_size") || file.size);
      replacement = await uploadImageToStorage(supabaseAdmin, file, rawType);

      updates.image_url = replacement.imageUrl;
      updates.storage_path = replacement.storagePath;
      updates.original_size = Number.isFinite(originalSize) ? Math.round(originalSize) : 0;
      updates.compressed_size = replacement.byteLength;
    }

    let update = supabaseAdmin
      .from("instagram_preview_assets")
      .update(updates)
      .eq("id", id);
    if (replacement) {
      update = existing.storage_path === null
        ? update.is("storage_path", null)
        : update.eq("storage_path", existing.storage_path);
    }
    const { data: updated, error: updateErr } = await update
      .select(
        "id, asset_type, title, caption, image_url, storage_path, original_size, compressed_size, sort_order, show_in_main_grid, created_by, expires_at, created_at"
      )
      .maybeSingle();

    if (updateErr || !updated) {
      if (replacement?.storagePath) {
        await removeStoredImages(supabaseAdmin, [replacement.storagePath]);
      }
      if (updateErr) throw databaseError("Mise à jour du visuel Instagram", updateErr);
      throw new StudioRequestError("Ce visuel a changé pendant l’envoi. Rechargez le Studio et réessayez.", 409);
    }

    if (replacement && existing.storage_path) {
      await removeStoredImages(supabaseAdmin, [existing.storage_path]);
    }

    return NextResponse.json(
      { asset: updated },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return studioErrorResponse(err, "Modification du visuel Instagram");
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.instagram_preview.edit) {
    return NextResponse.json(
      { error: "Accès refusé : permission instagram_preview.edit requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const isJson = req.headers.get("content-type")?.includes("application/json");
    const form = isJson ? null : await readFormData(req);
    const body: unknown = isJson ? await req.json().catch(() => null) : null;
    if (isJson && (!body || typeof body !== "object" || Array.isArray(body))) {
      throw new StudioRequestError("Le profil doit être envoyé sous forme d’objet JSON valide.", 400);
    }
    const avatarFile = form?.get("avatar") ?? null;
    const removeAvatar = form?.get("remove_avatar") === "true";
    if (removeAvatar && !auth.isSuperAdmin && !auth.permissions.instagram_preview.delete) {
      throw new StudioRequestError("La permission instagram_preview.delete est requise pour supprimer l’avatar.", 403);
    }
    if (avatarFile !== null) {
      if (!(avatarFile instanceof File)) throw new StudioRequestError("L’avatar doit être un fichier image.", 400);
      const fileError = validateImageFile(avatarFile);
      if (fileError) throw new StudioRequestError(fileError, 400);
    }

    const limits = {
      handle: 40, display_name: 80, bio: 300, bio_link: 120,
      posts_count: 24, followers_count: 24, following_count: 24,
    };
    const updates: Record<string, string | null> = {};
    for (const [key, limit] of Object.entries(limits)) {
      const value = form ? form.get(key) : (body as Record<string, unknown>)[key];
      if (value === null || value === undefined) continue;
      if (typeof value !== "string") {
        throw new StudioRequestError(`Le champ ${key} doit être du texte.`, 400);
      }
      const text = key === "bio" ? value : value.trim();
      updates[key] = key === "handle"
        ? text.replace(/^@+/, "").slice(0, limit) || DEFAULT_PROFILE.handle
        : text.slice(0, limit) || (key.endsWith("_count") ? "0" : "");
    }
    const changesAvatar = removeAvatar || avatarFile instanceof File;
    if (!changesAvatar && Object.keys(updates).length === 0) {
      throw new StudioRequestError("Aucun champ de profil à enregistrer.", 400);
    }
    updates.updated_at = new Date().toISOString();

    const supabaseAdmin = studioSupabase();
    const profiles = supabaseAdmin.from("instagram_preview_profile");
    const action = changesAvatar ? "Mise à jour de l’avatar Instagram" : "Enregistrement du profil Instagram";

    if (!changesAvatar) {
      const { data, error } = await profiles
        .upsert({ id: "default", ...updates }, { onConflict: "id", defaultToNull: false })
        .select(PROFILE_FIELDS)
        .single();
      if (error || !data) throw databaseError(action, error);
      return NextResponse.json({ profile: data }, { headers: NO_STORE_HEADERS });
    }

    const { data: existing, error: lookupError } = await profiles
      .select("avatar_storage_path")
      .eq("id", "default")
      .maybeSingle();
    if (lookupError) throw databaseError("Lecture de l’avatar Instagram", lookupError);

    const uploaded = !removeAvatar && avatarFile instanceof File
      ? await uploadImageToStorage(supabaseAdmin, avatarFile, "avatar")
      : null;
    updates.avatar_url = uploaded?.imageUrl ?? null;
    updates.avatar_storage_path = uploaded?.storagePath ?? null;

    const previousPath = existing?.avatar_storage_path ?? null;
    let write = existing ? profiles.update(updates).eq("id", "default") : profiles.insert({ id: "default", ...updates });
    if (existing) {
      write = previousPath === null ? write.is("avatar_storage_path", null) : write.eq("avatar_storage_path", previousPath);
    }
    const { data, error } = await write.select(PROFILE_FIELDS).maybeSingle();

    if (error || !data) {
      if (uploaded) await removeStoredImages(supabaseAdmin, [uploaded.storagePath]);
      if (error && error.code !== "23505") throw databaseError(action, error);
      throw new StudioRequestError("L’avatar a changé pendant l’envoi. Rechargez le Studio et réessayez.", 409);
    }
    if (previousPath) await removeStoredImages(supabaseAdmin, [previousPath]);

    return NextResponse.json({ profile: data }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    return studioErrorResponse(err, "Enregistrement du profil Instagram");
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.instagram_preview.delete) {
    return NextResponse.json(
      { error: "Accès refusé : permission instagram_preview.delete requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const url = new URL(req.url);
    const removeAvatar = url.searchParams.get("profile_avatar") === "true";
    const supabaseAdmin = studioSupabase();

    if (removeAvatar) {
      const { data: existingProfile, error: lookupError } = await supabaseAdmin
        .from("instagram_preview_profile")
        .select("avatar_storage_path")
        .eq("id", "default")
        .maybeSingle();

      if (lookupError) throw databaseError("Lecture de l’avatar Instagram", lookupError);

      const previousPath = existingProfile?.avatar_storage_path ?? null;
      const update = supabaseAdmin
        .from("instagram_preview_profile")
        .update({
          avatar_url: null,
          avatar_storage_path: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", "default");
      const { data: removed, error: updateError } = await (previousPath === null
        ? update.is("avatar_storage_path", null)
        : update.eq("avatar_storage_path", previousPath)).select("id").maybeSingle();
      if (updateError) throw databaseError("Suppression de l’avatar Instagram", updateError);
      if (existingProfile && !removed) {
        throw new StudioRequestError("L’avatar a changé. Rechargez le Studio et réessayez.", 409);
      }

      if (previousPath) await removeStoredImages(supabaseAdmin, [previousPath]);

      return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
    }

    const id = url.searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant du visuel requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("instagram_preview_assets")
      .select("id, storage_path")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { error: "Visuel introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const { error: delErr } = await supabaseAdmin
      .from("instagram_preview_assets")
      .delete()
      .eq("id", id);

    if (delErr) {
      return NextResponse.json(
        { error: delErr.message || "Erreur lors de la suppression." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (existing.storage_path) {
      await removeStoredImages(supabaseAdmin, [existing.storage_path]);
    }

    return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    return studioErrorResponse(err, "Suppression dans le Studio Instagram");
  }
}
