"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  Cpu,
  Crown,
  Layers,
  Megaphone,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Truck,
  Wallet,
  WifiOff,
} from "lucide-react";
import { checkAdminSession, logoutAdmin } from "@/lib/admin-auth";
import { ADMIN_AI_EXPERTS_PATH, ADMIN_LOGIN_PATH, ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import { connectAdminFcmBridge } from "@/lib/admin-fcm-client";
import {
  ADMIN_CONNECTION_REQUIRED,
  ADMIN_LAST_SYNC_KEY,
  ADMIN_OFFLINE_ACTION_EVENT,
  requireAdminConnection,
} from "@/lib/admin-offline";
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
import { AdminNotificationsBell } from "@/components/admin/AdminNotificationsBell";
import { AdminPermissionsProvider } from "@/components/admin/AdminPermissionsContext";
import { AdminThemeContext, type AdminTheme } from "@/components/admin/AdminThemeContext";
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
  const [theme, setTheme] = useState<AdminTheme>("default");
  const drawerRef = useRef<HTMLDialogElement>(null);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [assistantSlot, setAssistantSlot] = useState<HTMLDivElement | null>(null);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [isOffline, setIsOffline] = useState(false);
  const [showConnectionNotice, setShowConnectionNotice] = useState(false);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [sessionRetry, setSessionRetry] = useState(0);
  const fcmBridge = useRef<ReturnType<typeof connectAdminFcmBridge> | null>(null);

  useEffect(() => {
    let noticeTimeout: ReturnType<typeof setTimeout> | undefined;
    const handleOnline = () => {
      setIsOffline(false);
      setShowConnectionNotice(false);
      if (sessionUnavailable) setSessionRetry((value) => value + 1);
    };
    const handleOffline = () => setIsOffline(true);
    const handleNotice = () => {
      setShowConnectionNotice(true);
      clearTimeout(noticeTimeout);
      noticeTimeout = setTimeout(() => setShowConnectionNotice(false), 3500);
    };
    const handleWorkerMessage = (event: MessageEvent) => {
      if (event.source !== navigator.serviceWorker?.controller) return;
      if (event.data?.type === "teflook-admin-offline") handleOffline();
      if (event.data?.type === "teflook-admin-synced" && navigator.onLine) {
        setIsOffline(false);
        try {
          localStorage.setItem(ADMIN_LAST_SYNC_KEY, new Date().toISOString());
        } catch {}
      }
    };
    if (!navigator.onLine) handleOffline();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(ADMIN_OFFLINE_ACTION_EVENT, handleNotice);
    navigator.serviceWorker?.addEventListener("message", handleWorkerMessage);
    return () => {
      clearTimeout(noticeTimeout);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(ADMIN_OFFLINE_ACTION_EVENT, handleNotice);
      navigator.serviceWorker?.removeEventListener("message", handleWorkerMessage);
    };
  }, [sessionUnavailable]);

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
        setMobileSidebarOpen(false);
        setModeMenuOpen(false);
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
      if (saved === "light" || saved === "default" || saved === "dark") {
        setTheme(saved);
      }
    } catch {}
  }, []);

  function selectTheme(next: AdminTheme) {
    setTheme(next);
    try {
      window.localStorage.setItem("teflook_admin_theme", next);
    } catch {}
  }

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    if (mobileSidebarOpen && !drawer.open) drawer.showModal();
    if (!mobileSidebarOpen && drawer.open) drawer.close();
  }, [mobileSidebarOpen]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeDrawer = () => {
      if (desktop.matches) setMobileSidebarOpen(false);
    };
    desktop.addEventListener("change", closeDrawer);
    return () => desktop.removeEventListener("change", closeDrawer);
  }, []);

  const isLoginRoute = pathname === ADMIN_LOGIN_PATH;
  const isInboxRoute = pathname === ADMIN_WHATSAPP_INBOX_PATH;
  const isAiExpertsRoute = pathname === ADMIN_AI_EXPERTS_PATH;

  useEffect(() => {
    if (isLoginRoute) return;

    let cancelled = false;
    const verify = async () => {
      const status = await checkAdminSession();
      if (cancelled) return;

      setSessionUnavailable(Boolean(status.connectionRequired));
      if (status.connectionRequired) {
        setIsOffline(true);
        return;
      }

      if (!status.authenticated) {
        setSessionState((prev) => ({
          ...prev,
          checked: true,
          authenticated: false,
        }));
        router.replace(ADMIN_LOGIN_PATH);
        return;
      }

      if (navigator.onLine && !navigator.serviceWorker?.controller) {
        try {
          localStorage.setItem(ADMIN_LAST_SYNC_KEY, new Date().toISOString());
        } catch {}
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
  }, [isLoginRoute, pathname, router, sessionRetry]);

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
    if (isLoggingOut || !requireAdminConnection()) return;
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
      <div className="admin-console min-h-dvh grid place-items-center" data-admin-theme={theme}>
        <div className="flex flex-col items-center gap-3">
          {sessionUnavailable ? (
            <p role="status" className="admin-offline-status rounded-lg">
              <WifiOff size={15} aria-hidden="true" />
              {ADMIN_CONNECTION_REQUIRED}
            </p>
          ) : (
            <>
              <div className="size-8 rounded-full border-2 border-[var(--primary)] border-t-transparent animate-spin" />
              <span className="text-xs font-medium text-muted-foreground">
                Vérification de session…
              </span>
            </>
          )}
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
            className={"admin-console admin-shell" +
              (isInboxRoute ? " admin-shell-inbox" : "") +
              (isAiExpertsRoute ? " admin-shell-ai-experts" : "") +
              (theme === "dark" ? " dark" : "")}
            data-admin-theme={theme}
          >
            <aside className={"admin-desktop-sidebar " + (isSidebarCollapsed ? "w-16" : "w-60")}>
              <AdminSidebar
                key={effectiveWorkspaceMode}
                pathname={pathname}
                permissions={sessionState.permissions}
                isSuperAdmin={sessionState.isSuperAdmin}
                isLoggingOut={isLoggingOut}
                pendingOrdersCount={pendingOrdersCount}
                workspaceMode={effectiveWorkspaceMode}
                collapsed={isSidebarCollapsed}
                onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
                onLogout={() => void handleLogout()}
              />
            </aside>

            <dialog
              ref={drawerRef}
              id="admin-mobile-drawer"
              aria-label="Menu administration"
              className="admin-drawer"
              onCancel={(event) => {
                event.preventDefault();
                setMobileSidebarOpen(false);
              }}
              onClick={(event) => {
                if (event.target === event.currentTarget) setMobileSidebarOpen(false);
              }}
            >
              <AdminSidebar
                key={effectiveWorkspaceMode}
                pathname={pathname}
                permissions={sessionState.permissions}
                isSuperAdmin={sessionState.isSuperAdmin}
                isLoggingOut={isLoggingOut}
                pendingOrdersCount={pendingOrdersCount}
                workspaceMode={effectiveWorkspaceMode}
                onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
                onLogout={() => void handleLogout()}
              />
            </dialog>

            <div className="flex min-w-0 flex-1 flex-col">
              <header className="admin-topbar">
                <div className="flex min-w-0 items-center gap-1 sm:gap-2">
                  <button type="button" className="admin-icon-button inline-flex lg:hidden"
                    onClick={() => setMobileSidebarOpen(true)}
                    aria-label="Ouvrir le menu" aria-controls="admin-mobile-drawer"
                    aria-expanded={mobileSidebarOpen}>
                    <Menu size={19} />
                  </button>
                  <button type="button" className="admin-icon-button hidden lg:inline-flex"
                    onClick={toggleSidebarCollapsed}
                    aria-label={isSidebarCollapsed ? "Déployer le menu" : "Réduire le menu"}
                    title="Menu latéral (Ctrl+B)">
                    {isSidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
                  </button>
                  <button type="button" className="admin-icon-button inline-flex admin-search"
                    onClick={() => setCmdkOpen(true)} aria-label="Rechercher (Ctrl+K)">
                    <Search size={17} />
                    <span className="hidden sm:inline">Rechercher</span>
                    <kbd className="hidden sm:inline">Ctrl+K</kbd>
                  </button>
                  {isInboxRoute && <div ref={setAssistantSlot} />}
                </div>

                <div className="flex min-w-0 items-center gap-1 sm:gap-2">
                  <label className="admin-theme-picker">
                    <Palette size={16} aria-hidden="true" />
                    <select aria-label="Thème de la console" value={theme}
                      onChange={(event) => selectTheme(event.target.value as AdminTheme)}>
                      <option value="light">Light</option>
                      <option value="default">Default</option>
                      <option value="dark">Dark</option>
                    </select>
                  </label>
                  <AdminNotificationsBell />
                  {canUseModeSwitcher && (
                    <div ref={modeMenuRef} className="relative">
                      <button type="button" className="admin-icon-button inline-flex admin-mode-button"
                        onClick={() => setModeMenuOpen((open) => !open)}
                        aria-label={"Mode de travail : " + activeModeDef.label}
                        aria-expanded={modeMenuOpen} aria-controls="admin-workspace-modes">
                        <ActiveModeIcon size={16} />
                        <span className="hidden sm:inline">{activeModeDef.badge}</span>
                        <ChevronDown size={13} className="hidden sm:block" />
                      </button>
                      {modeMenuOpen && (
                        <div id="admin-workspace-modes" className="admin-workspace-menu" aria-label="Modes de travail">
                          {WORKSPACE_MODES.map((mode) => {
                            const ModeIcon = MODE_ICONS[mode.id];
                            const selected = effectiveWorkspaceMode === mode.id;
                            return (
                              <button key={mode.id} type="button" aria-pressed={selected}
                                onClick={() => handleSelectWorkspaceMode(mode.id)}>
                                <ModeIcon size={16} className="shrink-0" />
                                <span className="min-w-0 flex-1">
                                  <span className="block font-semibold">{mode.label}</span>
                                </span>
                                {selected && <Check size={15} className="shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="admin-account" title={sessionState.fullName + " · " + roleBadgeLabel}>
                    <span aria-hidden="true" className="admin-avatar">{adminInitial}</span>
                    <span className="sr-only">{sessionState.fullName}</span>
                    <span className="sr-only xl:not-sr-only">{roleBadgeLabel}</span>
                  </div>
                </div>
              </header>

              <div role="status" className={isOffline || showConnectionNotice ? "admin-offline-status" : "sr-only"}>
                {(isOffline || showConnectionNotice) && <WifiOff size={15} aria-hidden="true" />}
                {isOffline && <span>Hors connexion · Dernières données disponibles</span>}
                {showConnectionNotice && <span className="admin-offline-notice">{ADMIN_CONNECTION_REQUIRED}</span>}
              </div>

              <main className="admin-main">
                <AdminThemeContext.Provider value={theme}>
                  {children}
                </AdminThemeContext.Provider>
              </main>
            </div>

            <AdminAiAssistant launcherContainer={isInboxRoute ? assistantSlot : null} />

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
