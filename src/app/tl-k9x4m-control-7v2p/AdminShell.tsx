"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  Cpu,
  Crown,
  ExternalLink,
  Layers,
  LoaderCircle,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Sun,
  Truck,
  Wallet,
} from "lucide-react";
import { checkAdminSession, logoutAdmin } from "@/lib/admin-auth";
import { ADMIN_LOGIN_PATH } from "@/lib/admin-config";
import { connectAdminFcmBridge } from "@/lib/admin-fcm-client";
import {
  type AdminPermissions,
  type AdminRole,
  canAccessAdminPath,
  DEFAULT_VIEWER_PERMISSIONS,
  getFirstPermittedAdminPath,
} from "@/lib/admin-rbac";
import {
  getLandingPathForMode,
  getWorkspaceModeDefinition,
  isPathnameAllowedInMode,
  isValidWorkspaceMode,
  WORKSPACE_MODE_STORAGE_KEY,
  WORKSPACE_MODES,
  type WorkspaceMode,
} from "@/lib/csuite-modes";
import { Button } from "@/components/ui/button";
import { AdminNotificationsBell } from "@/components/admin/AdminNotificationsBell";
import { AdminPermissionsProvider } from "@/components/admin/AdminPermissionsContext";
import { AdminPwaInstallBanner } from "@/components/admin/AdminPwaInstallBanner";
import { AdminAiAssistant } from "@/components/admin/AdminAiAssistant";
import { ArabicKeyboardProvider } from "@/components/admin/ArabicVirtualKeyboard";
import { ResetConfirmProvider } from "@/components/admin/ResetConfirmBanner";
import {
  AdminCommandPalette,
  AdminSidebar,
} from "@/components/admin/AdminSidebar";

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sessionState, setSessionState] = useState<{
    checked: boolean;
    authenticated: boolean;
    email: string;
    fullName: string;
    role: AdminRole;
    isSuperAdmin: boolean;
    permissions: AdminPermissions;
    canUseModeSwitcher: boolean;
  }>({
    checked: false,
    authenticated: false,
    email: "",
    fullName: "",
    role: "viewer",
    isSuperAdmin: false,
    permissions: DEFAULT_VIEWER_PERMISSIONS,
    canUseModeSwitcher: false,
  });
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("admin");
  const hasVerifiedAdminPath = useRef(false);
  const defaultWorkspaceOverride = useRef(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const fcmBridge = useRef<ReturnType<typeof connectAdminFcmBridge> | null>(null);

  const toggleSidebarCollapsed = React.useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("isSidebarCollapsed", String(next));
      } catch {}
      return next;
    });
  }, []);

  // Restore saved desktop sidebar collapse preference on mount
  useEffect(() => {
    try {
      const savedCollapse = window.localStorage.getItem("isSidebarCollapsed");
      if (savedCollapse === "true") {
        setIsSidebarCollapsed(true);
      }
    } catch {}
  }, []);

  // Auto-close mobile/tablet drawer and mode menu whenever route changes
  useEffect(() => {
    setMobileSidebarOpen(false);
    setModeMenuOpen(false);
  }, [pathname]);

  // Close mode dropdown on outside click
  useEffect(() => {
    if (!modeMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        modeMenuRef.current &&
        !modeMenuRef.current.contains(e.target as Node)
      ) {
        setModeMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [modeMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        // Ignore Ctrl+B when actively typing inside a rich editor or input
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.isContentEditable ||
            target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA")
        ) {
          return;
        }
        e.preventDefault();
        toggleSidebarCollapsed();
      } else if (e.key === "Escape") {
        setCmdkOpen(false);
        setMobileSidebarOpen(false);
        setModeMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebarCollapsed]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("teflook_admin_theme");
      if (saved === "light" || saved === "dark") {
        setTheme(saved);
      } else if (
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: light)").matches
      ) {
        setTheme("light");
      }
    } catch {}
  }, []);

  function toggleTheme() {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem("teflook_admin_theme", next);
      } catch {}
      return next;
    });
  }

  const isLoginRoute = pathname === ADMIN_LOGIN_PATH;

  useEffect(() => {
    if (isLoginRoute) return;

    let cancelled = false;
    const verify = async () => {
      const status = await checkAdminSession();
      if (cancelled) return;

      if (!status.authenticated) {
        setSessionState((prev) => ({
          ...prev,
          checked: true,
          authenticated: false,
        }));
        router.replace(ADMIN_LOGIN_PATH);
        return;
      }

      const role: AdminRole = status.role ?? "viewer";
      const isSuperAdmin = Boolean(status.isSuperAdmin);
      const permissions = status.permissions ?? DEFAULT_VIEWER_PERMISSIONS;
      const canUseModeSwitcher = Boolean(
        isSuperAdmin || status.canUseModeSwitcher
      );

      setSessionState({
        checked: true,
        authenticated: true,
        email: status.email || "",
        fullName: status.fullName || status.email || "Staff TefLook",
        role,
        isSuperAdmin,
        permissions,
        canUseModeSwitcher,
      });

      if (!canAccessAdminPath(pathname, permissions, isSuperAdmin)) {
        const fallback = getFirstPermittedAdminPath(permissions, isSuperAdmin);
        if (fallback !== pathname) {
          router.replace(fallback);
        }
        return;
      }

      const isEntryPath = !hasVerifiedAdminPath.current;
      hasVerifiedAdminPath.current = true;
      if (canUseModeSwitcher && !defaultWorkspaceOverride.current) {
        try {
          const savedMode = window.localStorage.getItem(
            WORKSPACE_MODE_STORAGE_KEY
          );
          if (isValidWorkspaceMode(savedMode)) {
            setWorkspaceMode(savedMode);
            const searchSection =
              typeof window !== "undefined"
                ? new URLSearchParams(window.location.search).get("section")
                : null;
            if (
              savedMode !== "admin" &&
              !isPathnameAllowedInMode(pathname, savedMode, searchSection)
            ) {
              // Honor authorized direct links, including launches from a push alert.
              if (isEntryPath) {
                defaultWorkspaceOverride.current = true;
                setWorkspaceMode("admin");
                return;
              }
              const target = getLandingPathForMode(
                savedMode,
                permissions,
                isSuperAdmin
              );
              if (target && target !== pathname) {
                router.replace(target);
              }
            }
          }
        } catch {}
      } else {
        setWorkspaceMode("admin");
      }
    };

    void verify();
    return () => {
      cancelled = true;
    };
  }, [isLoginRoute, pathname, router]);

  // Fetch live pending COD orders count badge for Commandes COD nav link
  useEffect(() => {
    if (!sessionState.authenticated || isLoginRoute) return;
    let active = true;
    const fetchPending = async () => {
      try {
        const res = await fetch("/api/orders", { cache: "no-store" });
        if (!res.ok) return;
        const orders = await res.json();
        if (active && Array.isArray(orders)) {
          const pending = orders.filter(
            (o: { status?: string }) => (o.status || "pending") === "pending"
          ).length;
          setPendingOrdersCount(pending);
        }
      } catch {}
    };
    void fetchPending();
    window.addEventListener("teflook:cod-order-created", fetchPending);
    return () => {
      active = false;
      window.removeEventListener("teflook:cod-order-created", fetchPending);
    };
  }, [sessionState.authenticated, isLoginRoute]);

  useEffect(() => {
    if (isLoginRoute || !sessionState.authenticated) return;

    const bridge = connectAdminFcmBridge((url) => router.push(url));
    fcmBridge.current = bridge;
    return () => {
      bridge.disconnect();
      fcmBridge.current = null;
    };
  }, [isLoginRoute, router, sessionState.authenticated, sessionState.email]);

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await fcmBridge.current?.unregister().catch(() => {
      console.warn("Could not remove this device's Android push registration");
    });
    await logoutAdmin();
  }

  if (isLoginRoute) {
    return <>{children}</>;
  }

  if (!sessionState.checked || !sessionState.authenticated) {
    return (
      <div className="min-h-screen grid place-items-center bg-[#F3EFE6]">
        <div className="flex flex-col items-center gap-3">
          <div className="size-8 rounded-full border-2 border-[#4B9393] border-t-transparent animate-spin" />
          <span className="text-xs font-semibold text-[#1A3C34]/70">
            Vérification de la session admin...
          </span>
        </div>
      </div>
    );
  }

  const canUseModeSwitcher =
    sessionState.isSuperAdmin || sessionState.canUseModeSwitcher;
  const effectiveWorkspaceMode: WorkspaceMode = canUseModeSwitcher
    ? workspaceMode
    : "admin";
  const activeModeDef = getWorkspaceModeDefinition(effectiveWorkspaceMode);

  const MODE_ICONS: Record<
    WorkspaceMode,
    React.ComponentType<{ size?: number; className?: string }>
  > = {
    admin: ShieldCheck,
    ceo: Crown,
    cpo: Layers,
    cmo: Megaphone,
    coo: Truck,
    cfo: Wallet,
    cto: Cpu,
  };
  const ActiveModeIcon = MODE_ICONS[effectiveWorkspaceMode];

  function handleSelectWorkspaceMode(nextMode: WorkspaceMode) {
    setModeMenuOpen(false);
    if (!canUseModeSwitcher) return;
    defaultWorkspaceOverride.current = false;
    setWorkspaceMode(nextMode);
    try {
      window.localStorage.setItem(WORKSPACE_MODE_STORAGE_KEY, nextMode);
    } catch {}

    const searchSection =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("section")
        : null;
    if (
      nextMode !== "admin" &&
      !isPathnameAllowedInMode(pathname, nextMode, searchSection)
    ) {
      const target = getLandingPathForMode(
        nextMode,
        sessionState.permissions,
        sessionState.isSuperAdmin
      );
      router.replace(target);
    }
  }

  const adminInitial = (
    sessionState.fullName?.[0] ||
    sessionState.email?.[0] ||
    "A"
  ).toUpperCase();
  const roleBadgeLabel = sessionState.isSuperAdmin
    ? "SuperAdmin"
    : sessionState.role === "manager"
    ? "Manager"
    : "Viewer";

  return (
    <AdminPermissionsProvider
      value={{
        email: sessionState.email,
        fullName: sessionState.fullName,
        role: sessionState.role,
        isSuperAdmin: sessionState.isSuperAdmin,
        permissions: sessionState.permissions,
        canUseModeSwitcher,
      }}
    >
      <ArabicKeyboardProvider>
        <ResetConfirmProvider>
          <div
            className={`min-h-screen flex pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] transition-colors duration-200 admin-theme-root ${
              theme === "dark"
                ? "dark bg-[#0B1613] text-[#E6F0EC]"
                : "bg-[#F3EFE6]/55 text-[#1A3C34]"
            }`}
          >
            {/* Desktop Collapsible / Expandable Sidebar (`w-64` ↔ `w-20`) */}
            <aside
              className={`hidden lg:block shrink-0 border-r border-[#4B9393]/15 h-screen sticky top-0 z-30 transition-all duration-300 ease-in-out ${
                isSidebarCollapsed ? "w-20" : "w-64"
              }`}
            >
              <AdminSidebar
                pathname={pathname}
                permissions={sessionState.permissions}
                isSuperAdmin={sessionState.isSuperAdmin}
                isLoggingOut={isLoggingOut}
                pendingOrdersCount={pendingOrdersCount}
                workspaceMode={effectiveWorkspaceMode}
                collapsed={isSidebarCollapsed}
                onToggleCollapse={toggleSidebarCollapsed}
                onOpenCommandPalette={() => setCmdkOpen(true)}
                onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
                onLogout={() => void handleLogout()}
              />
            </aside>

            {/* Mobile & Tablet Smooth Slide-Over Drawer (`< lg`) */}
            <div
              aria-hidden={!mobileSidebarOpen}
              className={`fixed inset-0 z-50 lg:hidden flex transition-opacity duration-300 ${
                mobileSidebarOpen
                  ? "opacity-100 pointer-events-auto"
                  : "opacity-0 pointer-events-none"
              }`}
            >
              <div
                className={`fixed inset-0 bg-black/55 backdrop-blur-xs transition-opacity duration-300 ${
                  mobileSidebarOpen ? "opacity-100" : "opacity-0"
                }`}
                onClick={() => setMobileSidebarOpen(false)}
              />
              <div
                className={`relative z-10 w-72 h-full shadow-2xl transform transition-transform duration-300 ease-in-out ${
                  mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
                }`}
              >
                <AdminSidebar
                  pathname={pathname}
                  permissions={sessionState.permissions}
                  isSuperAdmin={sessionState.isSuperAdmin}
                  isLoggingOut={isLoggingOut}
                  pendingOrdersCount={pendingOrdersCount}
                  workspaceMode={effectiveWorkspaceMode}
                  onOpenCommandPalette={() => setCmdkOpen(true)}
                  onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
                  onLogout={() => void handleLogout()}
                />
              </div>
            </div>

            {/* Main Content Area (expands automatically to fill freed workspace) */}
            <div className="flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out">
              <header className="sticky top-0 z-20 h-[calc(4rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] border-b border-[#4B9393]/15 bg-white/95 backdrop-blur-md px-4 sm:px-8 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="lg:hidden cursor-pointer"
                    onClick={() => setMobileSidebarOpen(true)}
                    aria-label="Ouvrir le menu"
                  >
                    <Menu size={20} />
                  </Button>
                  <button
                    type="button"
                    onClick={toggleSidebarCollapsed}
                    className="hidden lg:inline-flex size-8 items-center justify-center rounded-xl border border-[#3D998A]/25 bg-[#F3EFE6]/70 text-[#1A3C34]/80 hover:border-[#3D998A] hover:text-[#3D998A] transition-colors cursor-pointer shrink-0"
                    title={
                      isSidebarCollapsed
                        ? "Déployer la barre latérale (Ctrl+B)"
                        : "Réduire la barre latérale (Ctrl+B)"
                    }
                    aria-label={
                      isSidebarCollapsed
                        ? "Déployer la barre latérale"
                        : "Réduire la barre latérale"
                    }
                  >
                    {isSidebarCollapsed ? (
                      <PanelLeftOpen size={15} />
                    ) : (
                      <PanelLeftClose size={15} />
                    )}
                  </button>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="size-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                    <span className="text-xs font-bold text-[#1A3C34] truncate">
                      Boutique en ligne active 🇲🇦
                    </span>
                    <span className="hidden sm:inline text-xs text-[#1A3C34]/60 shrink-0">
                      · Mode Cash on Delivery
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCmdkOpen(true)}
                    className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-[#3D998A]/25 bg-[#F3EFE6]/70 px-3 py-1.5 text-xs font-semibold text-[#1A3C34]/80 hover:border-[#3D998A] hover:text-[#3D998A] transition-colors cursor-pointer"
                    title="Raccourci recherche rapide (Ctrl+K)"
                  >
                    <Search size={13} />
                    <span>Rechercher</span>
                    <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1A3C34]/70 border border-black/10">
                      Ctrl+K
                    </kbd>
                  </button>
                  <Link
                    href="/"
                    target="_blank"
                    className="hidden lg:inline-flex items-center gap-1.5 text-xs font-bold text-[#3D998A] hover:text-[#F47B56] transition-colors"
                  >
                    <span>Accéder au site client</span>
                    <ExternalLink size={13} />
                  </Link>
                  <AdminNotificationsBell />

                  {/* C-Suite Workspace Mode Switcher (Admin/SuperAdmin or RBAC-permitted staff) */}
                  {canUseModeSwitcher && (
                    <div ref={modeMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setModeMenuOpen((v) => !v)}
                        aria-expanded={modeMenuOpen}
                        aria-haspopup="listbox"
                        title="Changer de mode espace de travail C-Suite"
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#3D998A]/30 bg-[#F3EFE6]/85 px-2.5 sm:px-3 text-xs font-bold text-[#1A3C34] hover:border-[#3D998A] transition-all cursor-pointer shadow-2xs"
                      >
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${activeModeDef.pillColorClass}`}
                        >
                          <ActiveModeIcon size={11} />
                          <span>{activeModeDef.badge}</span>
                        </span>
                        <span className="hidden md:inline max-w-[130px] truncate text-[11px] font-bold text-[#1A3C34]">
                          {activeModeDef.id === "admin"
                            ? "Tout"
                            : activeModeDef.label.split("(")[1]?.replace(")", "") ||
                              activeModeDef.shortLabel}
                        </span>
                        <ChevronDown
                          size={13}
                          className={`text-[#1A3C34]/70 transition-transform duration-150 ${
                            modeMenuOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {modeMenuOpen && (
                        <div
                          role="listbox"
                          aria-label="Modes C-Suite"
                          className="absolute right-0 top-11 z-50 w-72 rounded-2xl border border-[#4B9393]/20 bg-white p-1.5 shadow-2xl space-y-1 text-[#1A3C34] animate-in fade-in zoom-in-95 duration-150"
                        >
                          <div className="px-2.5 py-1.5 border-b border-[#4B9393]/10 flex items-center justify-between">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#4B9393]">
                              Mode Espace de Travail
                            </span>
                            <span className="text-[10px] font-semibold text-[#1A3C34]/55">
                              Filtre Sidebar + ⌘K
                            </span>
                          </div>
                          {WORKSPACE_MODES.map((m) => {
                            const MIcon = MODE_ICONS[m.id];
                            const selected = effectiveWorkspaceMode === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                onClick={() => handleSelectWorkspaceMode(m.id)}
                                className={`w-full flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                                  selected
                                    ? "bg-[#2B7A6E]/10 ring-1 ring-[#2B7A6E]/30"
                                    : "hover:bg-[#F3EFE6]/70"
                                }`}
                              >
                                <span
                                  className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0 ${m.pillColorClass}`}
                                >
                                  <MIcon size={11} />
                                  {m.badge}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-bold text-[#1A3C34] truncate">
                                      {m.label}
                                    </span>
                                    {selected && (
                                      <Check
                                        size={13}
                                        className="text-[#2B7A6E] shrink-0"
                                      />
                                    )}
                                  </div>
                                  <p className="text-[10px] text-[#1A3C34]/65 leading-snug mt-0.5">
                                    {m.description}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={toggleTheme}
                    aria-label={
                      theme === "dark"
                        ? "Passer au mode clair"
                        : "Passer au mode sombre"
                    }
                    title={
                      theme === "dark"
                        ? "Passer au mode clair"
                        : "Passer au mode sombre"
                    }
                    className="inline-flex size-9 items-center justify-center rounded-xl border border-[#3D998A]/30 bg-[#F3EFE6]/70 text-[#1A3C34] hover:border-[#3D998A] hover:text-[#3D998A] transition-colors cursor-pointer"
                  >
                    {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                  </button>
                  <div className="flex items-center gap-2 pl-2.5 sm:pl-3 border-l border-[#3D998A]/20">
                    <div className="size-8 rounded-full bg-[#3D998A] text-white font-bold grid place-items-center text-xs shrink-0">
                      {adminInitial}
                    </div>
                    <div className="hidden sm:flex flex-col leading-tight">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[#1A3C34]">
                          {sessionState.fullName}
                        </span>
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[#3D998A]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#2E7D70] dark:text-[#63C7B6]">
                          <ShieldCheck size={10} />
                          {roleBadgeLabel}
                        </span>
                      </div>
                      {sessionState.email && (
                        <span className="text-[10px] text-[#1A3C34]/60 max-w-[170px] truncate">
                          {sessionState.email}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isLoggingOut}
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#F67D56]/30 bg-[#F67D56]/10 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-[#D65A32] hover:bg-[#F67D56] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                    title="Se déconnecter de la console admin"
                  >
                    {isLoggingOut ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <LogOut size={14} />
                    )}
                    <span className="hidden sm:inline">Déconnexion</span>
                  </button>
                </div>
              </header>

              <AdminPwaInstallBanner />

              <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
                {children}
              </main>
            </div>

            <AdminAiAssistant />

            <AdminCommandPalette
              open={cmdkOpen}
              onClose={() => setCmdkOpen(false)}
              permissions={sessionState.permissions}
              isSuperAdmin={sessionState.isSuperAdmin}
              workspaceMode={effectiveWorkspaceMode}
            />
          </div>
        </ResetConfirmProvider>
      </ArabicKeyboardProvider>
    </AdminPermissionsProvider>
  );
}
