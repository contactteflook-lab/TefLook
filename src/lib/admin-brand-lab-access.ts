import { canAccessAdminPath, type AdminPermissions } from "@/lib/admin-rbac";

export function canAccessBrandLab(
  actor: { isSuperAdmin: boolean; permissions: AdminPermissions },
  path: string,
  action: "view" | "edit" | "delete"
) {
  if (actor.isSuperAdmin) return true;
  const { permissions } = actor;
  if (!canAccessAdminPath(path, permissions, false)) return false;
  return action === "view" || permissions.products[action] || permissions.categories[action];
}
