"use client";

import React from "react";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import { AdminShippingSettingsCard } from "@/components/admin/AdminShippingSettingsCard";

export default function AdminShippingPage() {
  const { isSuperAdmin, permissions } = useAdminPermissions();
  const canEdit = isSuperAdmin || permissions.whatsapp_support.edit || permissions.orders.edit;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="pb-4 border-b border-border">
        <h1 className="font-display text-2xl sm:text-3xl font-black text-foreground">
          Livraison &amp; Tarifs COD
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
          Contrôlez les frais de livraison, le seuil de livraison gratuite et les tarifs par ville en temps réel sur TefLook.com.
        </p>
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      <AdminShippingSettingsCard />
    </div>
  );
}
