import { NextRequest, NextResponse } from "next/server";
import { ADMIN_HUNTER_PATH } from "@/lib/admin-config";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { canAccessAdminPath } from "@/lib/admin-rbac";

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function marketAccess(request: NextRequest, edit = false) {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) return auth;
  const canView = canAccessAdminPath(ADMIN_HUNTER_PATH, auth.permissions, auth.isSuperAdmin);
  const canEdit = auth.isSuperAdmin || auth.role === "manager" || auth.permissions.products.edit || auth.permissions.categories.edit;
  if (!canView || (edit && !canEdit)) return { authorized: false as const, response: json({ error: "Accès refusé." }, 403) };
  return { ...auth, canEdit };
}
