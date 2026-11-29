import { NextRequest, NextResponse } from "next/server";
import {
  createServiceRoleSupabaseClient,
  isSuperAdminEmail,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { normalizePermissions, type StaffRole } from "@/lib/admin-rbac";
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
    const { data, error } = await supabaseAdmin
      .from("admin_staff_roles")
      .select("id, user_id, email, full_name, role, permissions, is_active, created_at, updated_at")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { error: error.message || "Erreur lors de la récupération de l'équipe." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const staff = (data || []).map((row) => ({
      ...row,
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

    const { data: insertedRow, error: insertError } = await supabaseAdmin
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
      .single();

    if (insertError || !insertedRow) {
      // Rollback auth user on DB insert failure
      await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
      return NextResponse.json(
        {
          error:
            insertError?.message ||
            "Erreur lors de l'enregistrement du rôle dans admin_staff_roles.",
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        member: {
          ...insertedRow,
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
      .select("id, user_id, email, full_name, role, permissions, is_active");
    const { data: existing, error: fetchErr } = id
      ? await lookupQuery.eq("id", id).maybeSingle()
      : await lookupQuery.eq("user_id", userId).maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json(
        { error: "Membre introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const nextRole: StaffRole =
      body?.role === "manager" || body?.role === "viewer"
        ? body.role
        : existing.role;

    const updates: {
      full_name?: string;
      role?: StaffRole;
      permissions?: Json;
      is_active?: boolean;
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
      updates.permissions = normalizePermissions(
        body.permissions,
        nextRole
      ) as unknown as Json;
    }
    if (typeof body?.is_active === "boolean") {
      updates.is_active = body.is_active;
    }

    if (typeof body?.password === "string" && body.password.length > 0) {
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
    }

    const { data: updatedRow, error: updateError } = await supabaseAdmin
      .from("admin_staff_roles")
      .update(updates)
      .eq("id", existing.id)
      .select("id, user_id, email, full_name, role, permissions, is_active, created_at, updated_at")
      .single();

    if (updateError || !updatedRow) {
      return NextResponse.json(
        { error: updateError?.message || "Erreur lors de la mise à jour du membre." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        member: {
          ...updatedRow,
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
      .select("id, user_id");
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

    const { error: deleteRowError } = await supabaseAdmin
      .from("admin_staff_roles")
      .delete()
      .eq("id", existing.id);

    if (deleteRowError) {
      return NextResponse.json(
        { error: deleteRowError.message || "Erreur lors de la suppression." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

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
