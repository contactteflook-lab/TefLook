import { NextRequest, NextResponse } from "next/server";
import {
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { deleteFromR2, r2Configured, uploadToR2 } from "@/lib/r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const BUCKET_NAME = "instagram-preview-assets";
const R2_STORAGE_PREFIX = `r2:${BUCKET_NAME}/`;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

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
  bio: "Éveil Montessori & Jouets en Bois Durable\nLivraison Cash on Delivery partout au Maroc 🚚",
  bio_link: "teflook.com",
  avatar_url: null,
  posts_count: "12",
  followers_count: "14,2 K",
  following_count: "48",
};

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const msg = (err.message || "").toLowerCase();
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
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
    await supabaseAdmin.storage.from(BUCKET_NAME).remove(supabasePaths).catch(() => {});
  }
}

async function ensureStorageBucket(
  supabaseAdmin: ReturnType<typeof createServiceRoleSupabaseClient>
): Promise<boolean> {
  try {
    const { data: buckets, error } = await supabaseAdmin.storage.listBuckets();
    if (error) return false;
    if (buckets?.some((b) => b.name === BUCKET_NAME)) return true;

    const { error: createErr } = await supabaseAdmin.storage.createBucket(
      BUCKET_NAME,
      {
        public: true,
        fileSizeLimit: 10 * 1024 * 1024,
        allowedMimeTypes: ["image/webp", "image/jpeg", "image/png", "image/avif"],
      }
    );
    return !createErr;
  } catch {
    return false;
  }
}

async function uploadImageToStorage(
  supabaseAdmin: ReturnType<typeof createServiceRoleSupabaseClient>,
  file: File,
  folder: string
): Promise<{ imageUrl: string; storagePath: string | null; byteLength: number }> {
  const bytes = await file.arrayBuffer();
  const buffer = Buffer.from(bytes);

  const ext =
    file.type === "image/webp"
      ? "webp"
      : file.type === "image/png"
        ? "png"
        : file.type === "image/avif"
          ? "avif"
          : "jpg";
  const storagePath = `${folder}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  if (r2Configured) {
    const key = `${BUCKET_NAME}/${storagePath}`;
    const imageUrl = await uploadToR2({ buffer, key, contentType: file.type });
    return { imageUrl, storagePath: `r2:${key}`, byteLength: buffer.length };
  }

  let imageUrl = "";
  let savedStoragePath: string | null = null;

  const bucketReady = await ensureStorageBucket(supabaseAdmin);
  if (bucketReady) {
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(BUCKET_NAME)
      .upload(storagePath, buffer, {
        contentType: file.type,
        upsert: false,
      });

    if (!uploadErr) {
      const { data: publicUrlData } = supabaseAdmin.storage
        .from(BUCKET_NAME)
        .getPublicUrl(storagePath);
      if (publicUrlData?.publicUrl) {
        imageUrl = publicUrlData.publicUrl;
        savedStoragePath = storagePath;
      }
    }
  }

  if (!imageUrl) {
    imageUrl = `data:${file.type};base64,${buffer.toString("base64")}`;
  }

  return { imageUrl, storagePath: savedStoragePath, byteLength: buffer.length };
}

function validateImageFile(file: File): string | null {
  const validTypes = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
  ]);
  if (!validTypes.has(file.type)) {
    return "Format non supporté. Utilisez JPG, PNG, WebP ou AVIF.";
  }
  if (file.size > 10 * 1024 * 1024) {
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
    const supabaseAdmin = createServiceRoleSupabaseClient();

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
        "handle, display_name, bio, bio_link, avatar_url, posts_count, followers_count, following_count"
      )
      .eq("id", "default")
      .maybeSingle();

    if (!profileErr && profileRow) {
      profile = {
        handle: profileRow.handle || DEFAULT_PROFILE.handle,
        display_name: profileRow.display_name ?? DEFAULT_PROFILE.display_name,
        bio: profileRow.bio ?? DEFAULT_PROFILE.bio,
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
          bio: fallbackProfile.bio ?? DEFAULT_PROFILE.bio,
          bio_link: fallbackProfile.bio_link ?? DEFAULT_PROFILE.bio_link,
          avatar_url: fallbackProfile.avatar_url || null,
        };
      }
    }

    return NextResponse.json(
      {
        assets: assetsRes.data || [],
        profile,
        needsMigration: false,
        deletedExpiredCount,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/admin/instagram-preview exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors du chargement du studio Instagram." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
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
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const rawType = String(formData.get("asset_type") || "").trim();
    const title = String(formData.get("title") || "").trim().slice(0, 80);
    const caption = String(formData.get("caption") || "").trim().slice(0, 400);
    const showInMainGrid =
      String(formData.get("show_in_main_grid") ?? "true") !== "false";
    const originalSize = Number(formData.get("original_size") || file?.size || 0);
    const compressedSize = Number(formData.get("compressed_size") || file?.size || 0);

    if (!file) {
      return NextResponse.json(
        { error: "Aucun fichier image reçu." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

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

    const supabaseAdmin = createServiceRoleSupabaseClient();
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
          compressed_size: Number.isFinite(compressedSize) ? Math.round(compressedSize) : byteLength,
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
      if (isMissingTableError(insertErr)) {
        return NextResponse.json(
          {
            error:
              "La table Supabase instagram_preview_assets est introuvable. Exécutez la migration SQL.",
            needsMigration: true,
          },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: insertErr?.message || "Erreur lors de l'enregistrement du visuel." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { asset: inserted },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/instagram-preview exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors du téléversement." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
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
    const supabaseAdmin = createServiceRoleSupabaseClient();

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
    const formData = await req.formData();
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

    if (fetchErr || !existing) {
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
    const file = formData.get("file") as File | null;

    const updates: Record<string, unknown> = {
      asset_type: rawType,
      title,
      caption,
    };
    if (showInMainGridRaw !== null) {
      updates.show_in_main_grid = String(showInMainGridRaw) !== "false";
    }

    let replacement: Awaited<ReturnType<typeof uploadImageToStorage>> | undefined;
    if (file && file.size > 0) {
      const fileError = validateImageFile(file);
      if (fileError) {
        return NextResponse.json(
          { error: fileError },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const originalSize = Number(formData.get("original_size") || file.size);
      const compressedSize = Number(formData.get("compressed_size") || file.size);

      replacement = await uploadImageToStorage(supabaseAdmin, file, rawType);

      updates.image_url = replacement.imageUrl;
      updates.storage_path = replacement.storagePath;
      updates.original_size = Number.isFinite(originalSize) ? Math.round(originalSize) : 0;
      updates.compressed_size = Number.isFinite(compressedSize) ? Math.round(compressedSize) : replacement.byteLength;
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from("instagram_preview_assets")
      .update(updates)
      .eq("id", id)
      .select(
        "id, asset_type, title, caption, image_url, storage_path, original_size, compressed_size, sort_order, show_in_main_grid, created_by, expires_at, created_at"
      )
      .single();

    if (updateErr || !updated) {
      if (replacement?.storagePath) {
        await removeStoredImages(supabaseAdmin, [replacement.storagePath]);
      }
      return NextResponse.json(
        { error: updateErr?.message || "Erreur lors de la mise à jour du visuel." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (replacement && existing.storage_path) {
      await removeStoredImages(supabaseAdmin, [existing.storage_path]);
    }

    return NextResponse.json(
      { asset: updated },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/admin/instagram-preview exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la modification." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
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
    const formData = await req.formData();
    const handle = String(formData.get("handle") || "teflook")
      .trim()
      .replace(/^@+/, "")
      .slice(0, 40) || "teflook";
    const displayName = String(formData.get("display_name") ?? "").trim().slice(0, 80);
    const bio = String(formData.get("bio") ?? "").slice(0, 300);
    const bioLink = String(formData.get("bio_link") ?? "").trim().slice(0, 120);
    const postsCount = String(formData.get("posts_count") ?? "12").trim().slice(0, 24);
    const followersCount = String(formData.get("followers_count") ?? "14,2 K").trim().slice(0, 24);
    const followingCount = String(formData.get("following_count") ?? "48").trim().slice(0, 24);
    const removeAvatar = String(formData.get("remove_avatar") || "") === "true";
    const avatarFile = formData.get("avatar") as File | null;

    const supabaseAdmin = createServiceRoleSupabaseClient();

    const { data: existingProfile } = await supabaseAdmin
      .from("instagram_preview_profile")
      .select("avatar_url, avatar_storage_path")
      .eq("id", "default")
      .maybeSingle();

    let nextAvatarUrl: string | null = existingProfile?.avatar_url || null;
    const previousAvatarStoragePath: string | null = existingProfile?.avatar_storage_path || null;
    let nextAvatarStoragePath = previousAvatarStoragePath;

    if (removeAvatar) {
      nextAvatarUrl = null;
      nextAvatarStoragePath = null;
    } else if (avatarFile && avatarFile.size > 0) {
      const fileError = validateImageFile(avatarFile);
      if (fileError) {
        return NextResponse.json(
          { error: fileError },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const uploaded = await uploadImageToStorage(supabaseAdmin, avatarFile, "avatar");
      nextAvatarUrl = uploaded.imageUrl;
      nextAvatarStoragePath = uploaded.storagePath;
    }

    const { data: savedProfile, error: upsertErr } = await supabaseAdmin
      .from("instagram_preview_profile")
      .upsert(
        {
          id: "default",
          handle,
          display_name: displayName,
          bio,
          bio_link: bioLink,
          avatar_url: nextAvatarUrl,
          avatar_storage_path: nextAvatarStoragePath,
          posts_count: postsCount || "0",
          followers_count: followersCount || "0",
          following_count: followingCount || "0",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      )
      .select(
        "handle, display_name, bio, bio_link, avatar_url, posts_count, followers_count, following_count"
      )
      .single();

    if (upsertErr || !savedProfile) {
      if (nextAvatarStoragePath && nextAvatarStoragePath !== previousAvatarStoragePath) {
        await removeStoredImages(supabaseAdmin, [nextAvatarStoragePath]);
      }
      if (isMissingTableError(upsertErr)) {
        return NextResponse.json(
          {
            error:
              "La table Supabase instagram_preview_profile est introuvable. Exécutez la migration SQL.",
            needsMigration: true,
          },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: upsertErr?.message || "Erreur lors de l'enregistrement du profil." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (previousAvatarStoragePath && previousAvatarStoragePath !== nextAvatarStoragePath) {
      await removeStoredImages(supabaseAdmin, [previousAvatarStoragePath]);
    }

    return NextResponse.json(
      { profile: savedProfile },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PUT /api/admin/instagram-preview exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la sauvegarde du profil." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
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
    const supabaseAdmin = createServiceRoleSupabaseClient();

    if (removeAvatar) {
      const { data: existingProfile } = await supabaseAdmin
        .from("instagram_preview_profile")
        .select("avatar_storage_path")
        .eq("id", "default")
        .maybeSingle();

      const { error: updateError } = await supabaseAdmin
        .from("instagram_preview_profile")
        .update({
          avatar_url: null,
          avatar_storage_path: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", "default");
      if (updateError) throw updateError;

      if (existingProfile?.avatar_storage_path) {
        await removeStoredImages(supabaseAdmin, [existingProfile.avatar_storage_path]);
      }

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
    console.error("DELETE /api/admin/instagram-preview exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la suppression." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
