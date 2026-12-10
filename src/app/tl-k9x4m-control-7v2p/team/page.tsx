"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPermissions } from "@/components/admin/AdminPermissionsContext";
import { AdminReadOnlyBanner } from "@/components/admin/AdminReadOnlyBanner";
import {
  type AdminPermissions,
  getPresetPermissions,
  type StaffRole,
} from "@/lib/admin-rbac";

interface StaffMember {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  role: StaffRole;
  permissions: AdminPermissions;
  is_active: boolean;
  can_use_mode_switcher: boolean;
  created_at: string;
  updated_at: string;
}

type ModuleConfig = {
  key: keyof AdminPermissions;
  label: string;
  description: string;
  actions: Array<{ key: string; label: string }>;
};

const PERMISSION_MODULES: ModuleConfig[] = [
  {
    key: "overview",
    label: "Vue d'ensemble",
    description: "Tableau de bord principal et KPIs",
    actions: [{ key: "view", label: "Voir" }],
  },
  {
    key: "ai_experts",
    label: "AI Experts Team",
    description: "Accès à l’espace de travail des experts IA",
    actions: [{ key: "view", label: "Voir" }],
  },
  {
    key: "orders",
    label: "Commandes COD",
    description: "Gestion des commandes Cash on Delivery",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
      { key: "delete", label: "Supprimer" },
    ],
  },
  {
    key: "checkout_builder",
    label: "Formulaire Checkout",
    description: "Champs dynamiques du tunnel de commande",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
    ],
  },
  {
    key: "products",
    label: "Catalogue Produits",
    description: "Création, édition et stock des jouets",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
      { key: "delete", label: "Supprimer" },
    ],
  },
  {
    key: "categories",
    label: "Catégories d'éveil",
    description: "Organisation des collections et catégories",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
      { key: "delete", label: "Supprimer" },
    ],
  },
  {
    key: "reviews",
    label: "Avis & Témoignages",
    description: "Modération et badges acheteurs vérifiés",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
      { key: "delete", label: "Supprimer" },
    ],
  },
  {
    key: "newsletter",
    label: "Newsletter / Inscriptions",
    description: "Liste des abonnés newsletter",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
      { key: "delete", label: "Supprimer" },
    ],
  },
  {
    key: "contact_messages",
    label: "Messages de Contact",
    description: "Boîte de réception et statut lu/non lu",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
      { key: "delete", label: "Supprimer" },
    ],
  },
  {
    key: "whatsapp_support",
    label: "Support WhatsApp",
    description: "Numéro WhatsApp, Instagram et liens directs",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
    ],
  },
  {
    key: "instagram_preview",
    label: "Studio Instagram",
    description: "Simulateur mobile @teflook et visuels temporaires",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
      { key: "delete", label: "Supprimer" },
    ],
  },
  {
    key: "team_management",
    label: "Équipe & Accès",
    description: "Gestion des comptes staff et permissions",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
    ],
  },
  {
    key: "funnel_analytics",
    label: "Analytics / Funnel Analytics",
    description: "Taux de conversion et 19 KPIs",
    actions: [
      { key: "view", label: "Voir" },
      { key: "edit", label: "Modifier" },
    ],
  },
];

export default function AdminTeamPage() {
  const { isSuperAdmin, permissions: myPermissions } = useAdminPermissions();
  const canEdit = isSuperAdmin || myPermissions.team_management.edit;

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Modal state (create or edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<StaffRole>("viewer");
  const [canUseModeSwitcher, setCanUseModeSwitcher] = useState(false);
  const [formPermissions, setFormPermissions] = useState<AdminPermissions>(() =>
    getPresetPermissions("viewer")
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Quick password reset modal
  const [pwdModalMember, setPwdModalMember] = useState<StaffMember | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState("");

  // Action loading states
  const [busyId, setBusyId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/staff", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Impossible de charger la liste de l'équipe.");
        setStaff([]);
        return;
      }
      setStaff(Array.isArray(data.staff) ? data.staff : []);
    } catch {
      setError("Erreur réseau lors du chargement de l'équipe.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  function openCreateModal() {
    setEditingMember(null);
    setFullName("");
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setRole("viewer");
    setCanUseModeSwitcher(false);
    setFormPermissions(getPresetPermissions("viewer"));
    setFormError("");
    setModalOpen(true);
  }

  function openEditModal(member: StaffMember) {
    setEditingMember(member);
    setFullName(member.full_name);
    setEmail(member.email);
    setPassword("");
    setShowPassword(false);
    setRole(member.role);
    setCanUseModeSwitcher(Boolean(member.can_use_mode_switcher));
    setFormPermissions(
      JSON.parse(JSON.stringify(member.permissions)) as AdminPermissions
    );
    setFormError("");
    setModalOpen(true);
  }

  function handleRoleChange(nextRole: StaffRole) {
    setRole(nextRole);
    setFormPermissions(getPresetPermissions(nextRole));
  }

  function togglePermission(
    moduleKey: keyof AdminPermissions,
    actionKey: string
  ) {
    setFormPermissions((prev) => {
      const next = JSON.parse(JSON.stringify(prev)) as AdminPermissions;
      const mod = next[moduleKey] as Record<string, boolean>;
      const nextVal = !mod[actionKey];
      mod[actionKey] = nextVal;

      // Keep view consistent: if enabling edit/delete, ensure view is true; if disabling view, disable edit/delete
      if (actionKey === "view" && !nextVal) {
        if ("edit" in mod) mod.edit = false;
        if ("delete" in mod) mod.delete = false;
      } else if (actionKey !== "view" && nextVal && "view" in mod) {
        mod.view = true;
      }

      return next;
    });
  }

  async function handleSaveMember(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !canEdit) return;
    setFormError("");

    if (!fullName.trim()) {
      setFormError("Le nom complet est requis.");
      return;
    }

    if (!editingMember) {
      if (!email.trim()) {
        setFormError("L'adresse e-mail est requise.");
        return;
      }
      if (password.length < 6) {
        setFormError("Le mot de passe doit contenir au moins 6 caractères.");
        return;
      }
    } else if (password && password.length < 6) {
      setFormError("Le nouveau mot de passe doit contenir au moins 6 caractères.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: editingMember ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(
          editingMember
            ? {
                id: editingMember.id,
                full_name: fullName.trim(),
                role,
                permissions: formPermissions,
                can_use_mode_switcher: canUseModeSwitcher,
                ...(password ? { password } : {}),
              }
            : {
                full_name: fullName.trim(),
                email: email.trim().toLowerCase(),
                password,
                role,
                permissions: formPermissions,
                can_use_mode_switcher: canUseModeSwitcher,
              }
        ),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data?.error || "Impossible d'enregistrer le membre.");
        return;
      }

      setModalOpen(false);
      await loadStaff();
      showToast(
        editingMember
          ? "Permissions mises à jour avec succès."
          : "Nouveau membre ajouté à l'équipe."
      );
    } catch {
      setFormError("Erreur réseau lors de l'enregistrement.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(member: StaffMember) {
    if (!canEdit || busyId) return;
    setBusyId(member.id);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          id: member.id,
          is_active: !member.is_active,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Impossible de modifier le statut.");
        return;
      }
      setStaff((prev) =>
        prev.map((m) =>
          m.id === member.id ? { ...m, is_active: !member.is_active } : m
        )
      );
      showToast(
        !member.is_active
          ? `${member.full_name} réactivé.`
          : `${member.full_name} suspendu.`
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteMember(member: StaffMember) {
    if (!canEdit || busyId) return;
    if (
      !window.confirm(
        `Supprimer définitivement le compte de ${member.full_name} (${member.email}) ?`
      )
    ) {
      return;
    }

    setBusyId(member.id);
    try {
      const res = await fetch(`/api/admin/staff?id=${encodeURIComponent(member.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Impossible de supprimer ce membre.");
        return;
      }
      setStaff((prev) => prev.filter((m) => m.id !== member.id));
      showToast(`${member.full_name} supprimé.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!pwdModalMember || pwdSaving || !canEdit) return;
    setPwdError("");
    if (newPassword.length < 6) {
      setPwdError("Le mot de passe doit contenir au moins 6 caractères.");
      return;
    }

    setPwdSaving(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          id: pwdModalMember.id,
          password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPwdError(data?.error || "Impossible de réinitialiser le mot de passe.");
        return;
      }
      setPwdModalMember(null);
      setNewPassword("");
      showToast(`Mot de passe mis à jour pour ${pwdModalMember.full_name}.`);
    } finally {
      setPwdSaving(false);
    }
  }

  function countEnabledPermissions(perms: AdminPermissions): number {
    let count = 0;
    for (const mod of Object.values(perms)) {
      for (const val of Object.values(mod as Record<string, boolean>)) {
        if (val) count += 1;
      }
    }
    return count;
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-[#4B9393]/10 px-3 py-1 text-[11px] font-bold text-[#4B9393] mb-2">
            <ShieldCheck size={13} />
            Contrôle d&apos;accès granulaire (RBAC)
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#1A3C34]">
            Équipe &amp; Accès
          </h1>
          <p className="text-xs sm:text-sm text-[#1A3C34]/70 mt-1">
            Créez des comptes Managers ou Viewers et configurez précisément leurs droits par module.
          </p>
        </div>

        {canEdit && (
          <Button
            onClick={openCreateModal}
            className="h-11 rounded-xl bg-[#4B9393] hover:bg-[#3D7B7B] text-white font-display font-bold text-xs sm:text-sm px-5 shadow-md shadow-[#4B9393]/20 cursor-pointer shrink-0"
          >
            <UserPlus size={17} className="mr-2" />
            Ajouter un membre
          </Button>
        )}
      </div>

      {!canEdit && <AdminReadOnlyBanner />}

      {toast && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#F67D56]/40 bg-[#F67D56]/10 px-4 py-3 text-xs font-bold text-[#D65A32]">
          <ShieldAlert size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Super Admin Info Banner */}
      <div className="rounded-2xl border border-[#4B9393]/20 bg-white p-4 sm:p-5 flex items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="size-10 rounded-xl bg-[#1A3C34] text-white grid place-items-center shrink-0">
            <Shield size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-extrabold text-[#1A3C34]">
                Super Administrateur Principal
              </span>
              <span className="rounded-full bg-[#1A3C34] px-2.5 py-0.5 text-[10px] font-bold text-white">
                Accès Total
              </span>
            </div>
            <p className="text-xs text-[#1A3C34]/65 truncate mt-0.5">
              akmahdi085@gmail.com · Accès permanent et non révocable à tous les modules.
            </p>
          </div>
        </div>
      </div>

      {/* Staff List */}
      <div className="rounded-3xl border border-[#4B9393]/15 bg-white shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-[#4B9393]/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users size={17} className="text-[#4B9393]" />
            <h2 className="font-display text-sm font-extrabold text-[#1A3C34]">
              Membres de l&apos;équipe ({staff.length})
            </h2>
          </div>
        </div>

        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3">
            <LoaderCircle className="animate-spin text-[#4B9393]" size={24} />
            <span className="text-xs font-semibold text-[#1A3C34]/60">
              Chargement des membres...
            </span>
          </div>
        ) : staff.length === 0 ? (
          <div className="p-12 text-center">
            <div className="size-12 rounded-2xl bg-[#F3EFE6] text-[#4B9393] grid place-items-center mx-auto mb-3">
              <Users size={22} />
            </div>
            <p className="text-sm font-bold text-[#1A3C34]">
              Aucun membre d&apos;équipe configuré
            </p>
            <p className="text-xs text-[#1A3C34]/60 mt-1 max-w-sm mx-auto">
              Ajoutez un Manager ou un Viewer pour déléguer la gestion des commandes, produits ou avis.
            </p>
            {canEdit && (
              <Button
                onClick={openCreateModal}
                className="mt-4 rounded-xl bg-[#4B9393] hover:bg-[#3D7B7B] text-white text-xs font-bold cursor-pointer"
              >
                <Plus size={15} className="mr-1.5" />
                Créer un premier accès
              </Button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#4B9393]/10">
            {staff.map((member) => {
              const permCount = countEnabledPermissions(member.permissions);
              const isBusy = busyId === member.id;
              return (
                <div
                  key={member.id}
                  className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                    !member.is_active ? "bg-[#F3EFE6]/45 opacity-75" : "hover:bg-[#F3EFE6]/25"
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div
                      className={`size-10 rounded-full font-bold text-sm grid place-items-center shrink-0 ${
                        member.is_active
                          ? "bg-[#4B9393]/15 text-[#4B9393]"
                          : "bg-gray-200 text-gray-500"
                      }`}
                    >
                      {(member.full_name?.[0] || member.email?.[0] || "U").toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-extrabold text-[#1A3C34] truncate">
                          {member.full_name}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            member.role === "manager"
                              ? "bg-[#4B9393]/15 text-[#4B9393]"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {member.role === "manager" ? "Manager" : "Viewer"}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            member.is_active
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {member.is_active ? "Actif" : "Suspendu"}
                        </span>
                        {member.can_use_mode_switcher && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 text-violet-800 px-2 py-0.5 text-[10px] font-bold">
                            <Sparkles size={10} />
                            Modes C-Suite
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#1A3C34]/65 truncate mt-0.5">
                        {member.email} · {permCount} permission{permCount > 1 ? "s" : ""} activée{permCount > 1 ? "s" : ""}
                      </p>

                      {/* Compact module pills */}
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {PERMISSION_MODULES.map((mod) => {
                          const modPerms = member.permissions[mod.key] as Record<
                            string,
                            boolean
                          >;
                          if (!modPerms?.view) return null;
                          const extras: string[] = [];
                          if (modPerms.edit) extras.push("Édit");
                          if (modPerms.delete) extras.push("Suppr");
                          return (
                            <span
                              key={mod.key}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#4B9393]/20 bg-[#F3EFE6]/60 px-2 py-0.5 text-[10px] font-semibold text-[#1A3C34]"
                            >
                              <span>{mod.label.split(" (")[0]}</span>
                              {extras.length > 0 && (
                                <span className="text-[#4B9393] font-bold">
                                  ({extras.join("+")})
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditModal(member)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#4B9393]/25 bg-white px-3 py-1.5 text-xs font-bold text-[#1A3C34] hover:border-[#4B9393] hover:text-[#4B9393] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Pencil size={13} />
                        <span>Permissions</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setPwdModalMember(member);
                          setNewPassword("");
                          setPwdError("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#4B9393]/25 bg-white px-3 py-1.5 text-xs font-bold text-[#1A3C34] hover:border-[#4B9393] hover:text-[#4B9393] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <KeyRound size={13} />
                        <span>Mot de passe</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleActive(member)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                          member.is_active
                            ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        }`}
                      >
                        {member.is_active ? (
                          <>
                            <UserX size={13} />
                            <span>Suspendre</span>
                          </>
                        ) : (
                          <>
                            <UserCheck size={13} />
                            <span>Activer</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteMember(member)}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-700 hover:bg-red-600 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                        title="Supprimer ce membre"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Staff Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white border border-[#4B9393]/20 shadow-2xl p-6 sm:p-7">
            <div className="flex items-center justify-between pb-4 border-b border-[#4B9393]/15">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#1A3C34]">
                  {editingMember
                    ? `Modifier les accès · ${editingMember.full_name}`
                    : "Nouveau membre d'équipe"}
                </h2>
                <p className="text-xs text-[#1A3C34]/65 mt-0.5">
                  Choisissez un profil de base puis ajustez chaque permission individuellement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="size-8 rounded-full bg-[#F3EFE6] text-[#1A3C34] grid place-items-center hover:bg-[#4B9393] hover:text-white transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="mt-5 space-y-5">
              {formError && (
                <div className="rounded-xl border border-[#F67D56]/40 bg-[#F67D56]/10 p-3 text-xs font-bold text-[#D65A32]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1A3C34] mb-1.5">
                    Nom complet
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ex: Salma Benali"
                    className="w-full h-10 px-3 rounded-xl border border-[#4B9393]/25 bg-[#F3EFE6]/40 text-sm text-[#1A3C34] outline-none focus:border-[#4B9393] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A3C34] mb-1.5">
                    Adresse e-mail
                  </label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingMember)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="salma@teflook.ma"
                    className="w-full h-10 px-3 rounded-xl border border-[#4B9393]/25 bg-[#F3EFE6]/40 text-sm text-[#1A3C34] outline-none focus:border-[#4B9393] focus:bg-white disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1A3C34] mb-1.5">
                    {editingMember
                      ? "Nouveau mot de passe (optionnel)"
                      : "Mot de passe initial"}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required={!editingMember}
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        editingMember ? "Laisser vide pour conserver" : "Min. 6 caractères"
                      }
                      className="w-full h-10 pl-3 pr-9 rounded-xl border border-[#4B9393]/25 bg-[#F3EFE6]/40 text-sm text-[#1A3C34] outline-none focus:border-[#4B9393] focus:bg-white"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#1A3C34]/50 hover:text-[#4B9393] cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A3C34] mb-1.5">
                    Rôle prédéfini
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleRoleChange("manager")}
                      className={`h-10 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        role === "manager"
                          ? "border-[#4B9393] bg-[#4B9393] text-white shadow-xs"
                          : "border-[#4B9393]/25 bg-white text-[#1A3C34] hover:bg-[#F3EFE6]/60"
                      }`}
                    >
                      Manager
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRoleChange("viewer")}
                      className={`h-10 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        role === "viewer"
                          ? "border-[#F67D56] bg-[#F67D56] text-white shadow-xs"
                          : "border-[#4B9393]/25 bg-white text-[#1A3C34] hover:bg-[#F3EFE6]/60"
                      }`}
                    >
                      Viewer (Lecture)
                    </button>
                  </div>
                </div>
              </div>

              {/* C-Suite Mode Switcher Permission Toggle */}
              <div className="rounded-2xl border border-[#4B9393]/25 bg-[#F3EFE6]/45 p-4 flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#1A3C34]">
                    <Sparkles size={14} className="text-[#4B9393]" />
                    <span>
                      Autoriser le sélecteur de modes C-Suite (CEO, CMO, CFO...)
                    </span>
                  </div>
                  <p className="text-[11px] text-[#1A3C34]/65">
                    Désactivé par défaut pour les Managers &amp; Viewers. Lorsqu&apos;il est activé, le membre peut filtrer son espace par vue métier (CEO, CPO, CMO, COO, CFO, CTO) dans les limites de ses permissions.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={canUseModeSwitcher}
                  onClick={() => setCanUseModeSwitcher((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    canUseModeSwitcher ? "bg-[#4B9393]" : "bg-gray-300"
                  }`}
                >
                  <span
                    className={`inline-block size-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      canUseModeSwitcher ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {/* Granular Permission Matrix */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-extrabold text-[#1A3C34] uppercase tracking-wider">
                    Permissions granulaires par module
                  </span>
                  <span className="text-[11px] text-[#1A3C34]/60">
                    Personnalisable par case
                  </span>
                </div>
                <div className="rounded-2xl border border-[#4B9393]/20 divide-y divide-[#4B9393]/10 overflow-hidden">
                  {PERMISSION_MODULES.map((mod) => {
                    const modPerms = formPermissions[mod.key] as Record<
                      string,
                      boolean
                    >;
                    return (
                      <div
                        key={mod.key}
                        className="p-3.5 bg-white hover:bg-[#F3EFE6]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div>
                          <div className="text-xs font-bold text-[#1A3C34]">
                            {mod.label}
                          </div>
                          <div className="text-[11px] text-[#1A3C34]/60">
                            {mod.description}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 flex-wrap">
                          {mod.actions.map((act) => {
                            const checked = Boolean(modPerms?.[act.key]);
                            return (
                              <label
                                key={act.key}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer select-none transition-colors ${
                                  checked
                                    ? "border-[#4B9393] bg-[#4B9393]/10 text-[#1A3C34]"
                                    : "border-gray-200 bg-gray-50 text-[#1A3C34]/60"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    togglePermission(mod.key, act.key)
                                  }
                                  className="accent-[#4B9393] size-3.5 cursor-pointer"
                                />
                                <span>{act.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl text-xs font-bold cursor-pointer"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-[#4B9393] hover:bg-[#3D7B7B] text-white font-display font-bold text-xs px-5 cursor-pointer"
                >
                  {submitting ? (
                    <LoaderCircle className="animate-spin size-4" />
                  ) : editingMember ? (
                    "Enregistrer les modifications"
                  ) : (
                    "Créer le compte"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Password Reset Modal */}
      {pwdModalMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white border border-[#4B9393]/20 shadow-2xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#4B9393]/15">
              <h3 className="font-display text-base font-extrabold text-[#1A3C34]">
                Réinitialiser le mot de passe
              </h3>
              <button
                type="button"
                onClick={() => setPwdModalMember(null)}
                className="size-8 rounded-full bg-[#F3EFE6] text-[#1A3C34] grid place-items-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <p className="text-xs text-[#1A3C34]/70">
                Définir un nouveau mot de passe pour{" "}
                <span className="font-bold text-[#1A3C34]">
                  {pwdModalMember.full_name}
                </span>{" "}
                ({pwdModalMember.email}).
              </p>
              {pwdError && (
                <div className="rounded-xl border border-[#F67D56]/40 bg-[#F67D56]/10 p-2.5 text-xs font-bold text-[#D65A32]">
                  {pwdError}
                </div>
              )}
              <input
                type="password"
                required
                minLength={6}
                autoFocus
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nouveau mot de passe (min. 6 caractères)"
                className="w-full h-10 px-3 rounded-xl border border-[#4B9393]/25 bg-[#F3EFE6]/40 text-sm text-[#1A3C34] outline-none focus:border-[#4B9393] focus:bg-white"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setPwdModalMember(null)}
                  className="rounded-xl text-xs font-bold cursor-pointer"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={pwdSaving}
                  className="rounded-xl bg-[#4B9393] hover:bg-[#3D7B7B] text-white text-xs font-bold cursor-pointer"
                >
                  {pwdSaving ? (
                    <LoaderCircle className="animate-spin size-4" />
                  ) : (
                    "Mettre à jour"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
