import { NextRequest, NextResponse } from "next/server";
import {
  createServiceRoleSupabaseClient,
  isSuperAdminEmail,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { normalizePermissions, type AdminPermissions, type PermissionModuleKey, type StaffRole } from "@/lib/admin-rbac";
import type { Json } from "@/types/database.types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type StaffActor = { userId: string; isSuperAdmin: boolean; role: string; permissions: AdminPermissions };

function canGrant(actor: StaffActor, role: string, permissions: AdminPermissions) {
  if (actor.isSuperAdmin) return true;
  if (actor.role !== "manager" || role !== "viewer") return false;
  return (Object.keys(permissions) as PermissionModuleKey[]).every((module) => {
    const own = actor.permissions[module] as Record<string, boolean>;
    return Object.entries(permissions[module]).every(([action, enabled]) => !enabled || own[action]);
  });
}

async function canManageTarget(
  db: ReturnType<typeof createServiceRoleSupabaseClient>,
  actor: StaffActor,
  target: { user_id: string; role: string; permissions: unknown }
) {
  if (actor.userId === target.user_id || target.role === "admin") return false;
  if (!canGrant(actor, target.role, normalizePermissions(target.permissions, target.role === "manager" ? "manager" : "viewer"))) return false;
  const { data, error } = await db.auth.admin.getUserById(target.user_id);
  const user = data?.user;
  // An orphaned staff row can be cleaned up by a super-admin.
  if (error) return actor.isSuperAdmin && error.code === "user_not_found";
  return user?.id === target.user_id && Boolean(user.email) && !isSuperAdminEmail(user.email);
}

function staffMutationDenied() {
  return NextResponse.json({ error: "Modification de ce compte ou de ces permissions non autorisée." },
    { status: 403, headers: NO_STORE_HEADERS });
}

function hasServiceRoleKey(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.team_management.view) {
    return NextResponse.json(
      { error: "Accès refusé : permission team_management.view requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasServiceRoleKey()) {
    return NextResponse.json(
      { error: "Configuration serveur incomplète : SUPABASE_SERVICE_ROLE_KEY manquante." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabaseAdmin = createServiceRoleSupabaseClient();
    let res = await supabaseAdmin
      .from("admin_staff_roles")
      .select("id, user_id, email, full_name, role, permissions, is_active, can_use_mode_switcher, created_at, updated_at")
      .order("created_at", { ascending: false });

    if (
      res.error &&
      (res.error.code === "42703" ||
        res.error.code === "PGRST204" ||
        (res.error.message || "").toLowerCase().includes("can_use_mode_switcher"))
    ) {
      res = (await supabaseAdmin
        .from("admin_staff_roles")
        .select("id, user_id, email, full_name, role, permissions, is_active, created_at, updated_at")
        .order("created_at", { ascending: false })) as typeof res;
    }

    if (res.error) {
      return NextResponse.json(
        { error: res.error.message || "Erreur lors de la récupération de l'équipe." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const staff = (res.data || []).map((row: Record<string, any>) => ({
      ...row,
      can_use_mode_switcher: Boolean(row.can_use_mode_switcher),
      permissions: normalizePermissions(row.permissions, row.role),
    }));

    return NextResponse.json({ staff }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("GET /api/admin/staff exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors du chargement de l'équipe." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.team_management.edit) {
    return NextResponse.json(
      { error: "Accès refusé : permission team_management.edit requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasServiceRoleKey()) {
    return NextResponse.json(
      { error: "Configuration serveur incomplète : SUPABASE_SERVICE_ROLE_KEY manquante." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const fullName = typeof body?.full_name === "string" ? body.full_name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const role: StaffRole = body?.role === "manager" ? "manager" : "viewer";
    const permissions = normalizePermissions(body?.permissions, role);
    const canUseModeSwitcher = Boolean(body?.can_use_mode_switcher);
    if (!canGrant(auth, role, permissions) || (!auth.isSuperAdmin && canUseModeSwitcher)) {
      return staffMutationDenied();
    }

    if (!fullName) {
      return NextResponse.json(
        { error: "Le nom complet est requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json(
        { error: "Adresse e-mail invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (isSuperAdminEmail(email)) {
      return NextResponse.json(
        { error: "Cette adresse appartient déjà au Super Admin principal." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!password || password.length < 6) {
      return NextResponse.json(
        { error: "Le mot de passe doit contenir au moins 6 caractères." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabaseAdmin = createServiceRoleSupabaseClient();

    // Create Auth user with confirmed email
    const { data: createdAuth, error: authError } =
      await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role },
      });

    if (authError || !createdAuth?.user?.id) {
      return NextResponse.json(
        {
          error:
            authError?.message ||
            "Impossible de créer le compte utilisateur Supabase.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const userId = createdAuth.user.id;

    let insertRes = await supabaseAdmin
      .from("admin_staff_roles")
      .insert([
        {
          user_id: userId,
          email,
          full_name: fullName,
          role,
          permissions: permissions as unknown as Json,
          is_active: true,
          can_use_mode_switcher: canUseModeSwitcher,
        },
      ])
      .select("id, user_id, email, full_name, role, permissions, is_active, can_use_mode_switcher, created_at, updated_at")
      .single();

    if (
      insertRes.error &&
      (insertRes.error.code === "42703" ||
        insertRes.error.code === "PGRST204" ||
        (insertRes.error.message || "").toLowerCase().includes("can_use_mode_switcher"))
    ) {
      insertRes = (await supabaseAdmin
        .from("admin_staff_roles")
        .insert([
          {
            user_id: userId,
            email,
            full_name: fullName,
            role,
            permissions: permissions as unknown as Json,
            is_active: true,
          },
        ])
        .select("id, user_id, email, full_name, role, permissions, is_active, created_at, updated_at")
        .single()) as typeof insertRes;
    }

    const insertedRow = insertRes.data as Record<string, any> | null;
    if (insertRes.error || !insertedRow) {
      // Rollback auth user on DB insert failure
      await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
      return NextResponse.json(
        {
          error:
            insertRes.error?.message ||
            "Erreur lors de l'enregistrement du rôle dans admin_staff_roles.",
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        member: {
          ...insertedRow,
          can_use_mode_switcher: Boolean(insertedRow.can_use_mode_switcher),
          permissions: normalizePermissions(insertedRow.permissions, insertedRow.role),
        },
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/staff exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la création du membre." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.team_management.edit) {
    return NextResponse.json(
      { error: "Accès refusé : permission team_management.edit requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasServiceRoleKey()) {
    return NextResponse.json(
      { error: "Configuration serveur incomplète : SUPABASE_SERVICE_ROLE_KEY manquante." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    const userId = typeof body?.user_id === "string" ? body.user_id.trim() : "";

    if (!id && !userId) {
      return NextResponse.json(
        { error: "Identifiant du membre requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabaseAdmin = createServiceRoleSupabaseClient();

    // Fetch existing row first
    const lookupQuery = supabaseAdmin
      .from("admin_staff_roles")
      .select("id, user_id, email, full_name, role, permissions, is_active, updated_at");
    const { data: existing, error: fetchErr } = id
      ? await lookupQuery.eq("id", id).maybeSingle()
      : await lookupQuery.eq("user_id", userId).maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { error: "Membre introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (!(await canManageTarget(supabaseAdmin, auth, existing))) return staffMutationDenied();
    const resettingPassword = typeof body?.password === "string" && body.password.length > 0;
    if (resettingPassword && !auth.isSuperAdmin) return staffMutationDenied();

    const nextRole: StaffRole =
      body?.role === "manager" || body?.role === "viewer"
        ? body.role
        : existing.role === "manager" ? "manager" : "viewer";
    const nextPermissions = normalizePermissions(
      body?.permissions && typeof body.permissions === "object" ? body.permissions : existing.permissions,
      nextRole
    );
    if (!canGrant(auth, nextRole, nextPermissions) || (!auth.isSuperAdmin && body?.can_use_mode_switcher === true)) {
      return staffMutationDenied();
    }

    const updates: {
      full_name?: string;
      role?: StaffRole;
      permissions?: Json;
      is_active?: boolean;
      can_use_mode_switcher?: boolean;
      updated_at: string;
    } = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body?.full_name === "string" && body.full_name.trim()) {
      updates.full_name = body.full_name.trim();
    }
    if (body?.role === "manager" || body?.role === "viewer") {
      updates.role = body.role;
    }
    if (body?.permissions && typeof body.permissions === "object") {
      updates.permissions = nextPermissions as unknown as Json;
    }
    if (typeof body?.is_active === "boolean") {
      updates.is_active = body.is_active;
    }
    if (typeof body?.can_use_mode_switcher === "boolean") {
      updates.can_use_mode_switcher = body.can_use_mode_switcher;
    }

    if (resettingPassword) {
      if (Object.keys(updates).length > 1) {
        return NextResponse.json({ error: "Réinitialisez le mot de passe séparément des autres changements." },
          { status: 400, headers: NO_STORE_HEADERS });
      }
      if (body.password.length < 6) {
        return NextResponse.json(
          { error: "Le nouveau mot de passe doit contenir au moins 6 caractères." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const { error: pwdError } = await supabaseAdmin.auth.admin.updateUserById(
        existing.user_id,
        { password: body.password }
      );

      if (pwdError) {
        return NextResponse.json(
          { error: pwdError.message || "Impossible de réinitialiser le mot de passe." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
    }

    let updateRes = await supabaseAdmin
      .from("admin_staff_roles")
      .update(updates)
      .eq("id", existing.id)
      .eq("updated_at", existing.updated_at)
      .select("id, user_id, email, full_name, role, permissions, is_active, can_use_mode_switcher, created_at, updated_at")
      .single();

    if (
      updateRes.error &&
      (updateRes.error.code === "42703" ||
        updateRes.error.code === "PGRST204" ||
        (updateRes.error.message || "").toLowerCase().includes("can_use_mode_switcher"))
    ) {
      const { can_use_mode_switcher: _ignored, ...compatUpdates } = updates;
      updateRes = (await supabaseAdmin
        .from("admin_staff_roles")
        .update(compatUpdates)
        .eq("id", existing.id)
        .eq("updated_at", existing.updated_at)
        .select("id, user_id, email, full_name, role, permissions, is_active, created_at, updated_at")
        .single()) as typeof updateRes;
    }

    const updatedRow = updateRes.data as Record<string, any> | null;
    if (updateRes.error || !updatedRow) {
      if (updateRes.error?.code === "PGRST116") {
        return NextResponse.json({ error: "Le compte a changé. Actualisez la liste." },
          { status: 409, headers: NO_STORE_HEADERS });
      }
      return NextResponse.json(
        { error: updateRes.error?.message || "Erreur lors de la mise à jour du membre." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        member: {
          ...updatedRow,
          can_use_mode_switcher: Boolean(updatedRow.can_use_mode_switcher),
          permissions: normalizePermissions(updatedRow.permissions, updatedRow.role),
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/admin/staff exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la mise à jour du membre." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!auth.isSuperAdmin && !auth.permissions.team_management.edit) {
    return NextResponse.json(
      { error: "Accès refusé : permission team_management.edit requise." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasServiceRoleKey()) {
    return NextResponse.json(
      { error: "Configuration serveur incomplète : SUPABASE_SERVICE_ROLE_KEY manquante." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const url = new URL(req.url);
    const body = await req.json().catch(() => null);
    const id =
      url.searchParams.get("id")?.trim() ||
      (typeof body?.id === "string" ? body.id.trim() : "");
    const userIdParam =
      url.searchParams.get("user_id")?.trim() ||
      (typeof body?.user_id === "string" ? body.user_id.trim() : "");

    if (!id && !userIdParam) {
      return NextResponse.json(
        { error: "Identifiant du membre requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabaseAdmin = createServiceRoleSupabaseClient();

    const lookupQuery = supabaseAdmin
      .from("admin_staff_roles")
      .select("id, user_id, role, permissions, updated_at");
    const { data: existing, error: fetchErr } = id
      ? await lookupQuery.eq("id", id).maybeSingle()
      : await lookupQuery.eq("user_id", userIdParam).maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { error: "Membre introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (existing.user_id === auth.userId) {
      return NextResponse.json(
        { error: "Vous ne pouvez pas supprimer votre propre compte." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!(await canManageTarget(supabaseAdmin, auth, existing))) return staffMutationDenied();

    const { data: deleted, error: deleteRowError } = await supabaseAdmin
      .from("admin_staff_roles")
      .delete()
      .eq("id", existing.id)
      .eq("updated_at", existing.updated_at)
      .select("id")
      .maybeSingle();

    if (deleteRowError) {
      return NextResponse.json(
        { error: deleteRowError.message || "Erreur lors de la suppression." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    if (!deleted) return NextResponse.json({ error: "Le compte a changé. Actualisez la liste." },
      { status: 409, headers: NO_STORE_HEADERS });

    const { error: deleteAuthError } = await supabaseAdmin.auth.admin.deleteUser(
      existing.user_id
    );
    if (deleteAuthError) {
      console.warn("deleteUser warning:", deleteAuthError.message);
    }

    return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("DELETE /api/admin/staff exception:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la suppression du membre." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
