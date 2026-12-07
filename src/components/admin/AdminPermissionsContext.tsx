"use client";

import React, { createContext, useContext } from "react";
import {
  type AdminPermissions,
  type AdminRole,
  DEFAULT_VIEWER_PERMISSIONS,
} from "@/lib/admin-rbac";

export interface AdminPermissionsContextValue {
  email: string;
  fullName: string;
  role: AdminRole;
  isSuperAdmin: boolean;
  permissions: AdminPermissions;
  canUseModeSwitcher: boolean;
}

const AdminPermissionsContext = createContext<AdminPermissionsContextValue>({
  email: "",
  fullName: "",
  role: "viewer",
  isSuperAdmin: false,
  permissions: DEFAULT_VIEWER_PERMISSIONS,
  canUseModeSwitcher: false,
});

export function AdminPermissionsProvider({
  value,
  children,
}: {
  value: AdminPermissionsContextValue;
  children: React.ReactNode;
}) {
  return (
    <AdminPermissionsContext.Provider value={value}>
      {children}
    </AdminPermissionsContext.Provider>
  );
}

export function useAdminPermissions(): AdminPermissionsContextValue {
  return useContext(AdminPermissionsContext);
}
