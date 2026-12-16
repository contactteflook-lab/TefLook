"use client";

import React from "react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { AdminShippingSettingsCard } from "@/components/admin/AdminShippingSettingsCard";

export default function AdminShippingPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.whatsapp_support.edit || permissions.orders.edit;

  return (
    <div className="admin-settings-cards max-w-4xl space-y-4 md:space-y-6">
      <div className="pb-4 border-b border-border">
        <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
          Livraison & tarifs
        </h1>
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      <AdminShippingSettingsCard />
    </div>
  );
}
