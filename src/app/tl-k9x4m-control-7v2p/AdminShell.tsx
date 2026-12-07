"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Camera,
  ChevronDown,
  ClipboardList,
  ExternalLink,
  FolderTree,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  MessageSquare,
  Moon,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Sun,
  Tag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { checkAdminSession, logoutAdmin } from "@/lib/admin-auth";
import {
  ADMIN_ANALYTICS_PATH,
  ADMIN_BASE_PATH,
  ADMIN_CATEGORIES_PATH,
  ADMIN_CHECKOUT_FIELDS_PATH,
  ADMIN_CONTACT_MESSAGES_PATH,
  ADMIN_COUPONS_PATH,
  ADMIN_FAQS_PATH,
  ADMIN_FINANCE_PATH,
  ADMIN_FUNNEL_ANALYTICS_PATH,
  ADMIN_INSTAGRAM_PREVIEW_PATH,
  ADMIN_LOGIN_PATH,
  ADMIN_NEWSLETTER_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_PIXELS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_SHIPPING_PATH,
  ADMIN_TEAM_PATH,
  ADMIN_UPSELLS_PATH,
} from "@/lib/admin-config";
import {
  type AdminPermissions,
  type AdminRole,
  canAccessAdminPath,
  DEFAULT_VIEWER_PERMISSIONS,
  getFirstPermittedAdminPath,
} from "@/lib/admin-rbac";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { AdminNotificationsBell } from "@/components/admin/AdminNotificationsBell";
import { AdminPermissionsProvider } from "@/components/admin/AdminPermissionsContext";
import { AdminPwaInstallProvider } from "@/components/admin/AdminPwaInstallContext";
import { AdminPwaInstallBanner } from "@/components/admin/AdminPwaInstallBanner";
import { AdminAiAssistant } from "@/components/admin/AdminAiAssistant";
import { ArabicKeyboardProvider } from "@/components/admin/ArabicVirtualKeyboard";
import { ResetConfirmProvider } from "@/components/admin/ResetConfirmBanner";

interface AdminNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  exact?: boolean;
  badge?: string;
  group: string;
  keywords?: string;
  isVisible: (permissions: AdminPermissions, isSuperAdmin: boolean) => boolean;
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    label: "Vue d'ensemble",
    href: ADMIN_BASE_PATH,
    icon: LayoutDashboard,
    exact: true,
    group: "Pilotage & Ventes",
    keywords: "dashboard accueil stats kpi",
    isVisible: (p, sa) => sa || p.overview.view,
  },
  {
    label: "Commandes COD",
    href: ADMIN_ORDERS_PATH,
    icon: Truck,
    badge: "COD",
    group: "Pilotage & Ventes",
    keywords: "orders livraison clients",
    isVisible: (p, sa) => sa || p.orders.view,
  },
  {
    label: "Formulaire Checkout",
    href: ADMIN_CHECKOUT_FIELDS_PATH,
    icon: ClipboardList,
    badge: "Builder",
    group: "Pilotage & Ventes",
    keywords: "champs cod checkout",
    isVisible: (p, sa) => sa || p.checkout_builder.view,
  },
  {
    label: "Livraison & Tarifs",
    href: ADMIN_SHIPPING_PATH,
    icon: Truck,
    badge: "COD",
    group: "Pilotage & Ventes",
    keywords: "shipping villes frais gratuite",
    isVisible: (p, sa) => sa || p.whatsapp_support.view || p.orders.view,
  },
  {
    label: "Catalogue Produits",
    href: ADMIN_PRODUCTS_PATH,
    icon: Package,
    group: "Catalogue & Contenu",
    keywords: "products kits stock cogs",
    isVisible: (p, sa) => sa || p.products.view,
  },
  {
    label: "Catégories d'éveil",
    href: ADMIN_CATEGORIES_PATH,
    icon: FolderTree,
    group: "Catalogue & Contenu",
    keywords: "piliers collections",
    isVisible: (p, sa) => sa || p.categories.view,
  },
  {
    label: "Avis & Témoignages",
    href: ADMIN_REVIEWS_PATH,
    icon: MessageSquare,
    badge: "Vérifiés",
    group: "Catalogue & Contenu",
    keywords: "reviews notes commentaires",
    isVisible: (p, sa) => sa || p.reviews.view,
  },
  {
    label: "FAQs Dynamiques",
    href: ADMIN_FAQS_PATH,
    icon: HelpCircle,
    badge: "CMS",
    group: "Catalogue & Contenu",
    keywords: "questions reponses",
    isVisible: (p, sa) => sa || p.products.view,
  },
  {
    label: "Codes Promo",
    href: ADMIN_COUPONS_PATH,
    icon: Tag,
    badge: "Promo",
    group: "Croissance & Marketing",
    keywords: "coupons reduction remise",
    isVisible: (p, sa) => sa || p.orders.view,
  },
  {
    label: "Upsell & Cross-sell",
    href: ADMIN_UPSELLS_PATH,
    icon: Sparkles,
    badge: "AOV+",
    group: "Croissance & Marketing",
    keywords: "offres panier bundle cross sell",
    isVisible: (p, sa) => sa || p.products.view || p.orders.view,
  },
  {
    label: "Pixels & Tracking",
    href: ADMIN_PIXELS_PATH,
    icon: Activity,
    badge: "Ads",
    group: "Croissance & Marketing",
    keywords: "meta facebook tiktok google ads ga4 snapchat pixel tracking",
    isVisible: (p, sa) =>
      sa || p.funnel_analytics.view || p.whatsapp_support.view || p.orders.view,
  },
  {
    label: "Studio Instagram",
    href: ADMIN_INSTAGRAM_PREVIEW_PATH,
    icon: Camera,
    badge: "IG",
    group: "Croissance & Marketing",
    keywords: "instagram feed visuels",
    isVisible: (p, sa) => sa || p.instagram_preview.view,
  },
  {
    label: "Newsletter / Inscriptions",
    href: ADMIN_NEWSLETTER_PATH,
    icon: Mail,
    group: "Croissance & Marketing",
    keywords: "emails abonnes",
    isVisible: (p, sa) => sa || p.newsletter.view,
  },
  {
    label: "Messages de Contact",
    href: ADMIN_CONTACT_MESSAGES_PATH,
    icon: Inbox,
    group: "Croissance & Marketing",
    keywords: "contact support inbox",
    isVisible: (p, sa) => sa || p.contact_messages.view,
  },
  {
    label: "Finance & KPIs",
    href: ADMIN_FINANCE_PATH,
    icon: Wallet,
    badge: "COD",
    group: "Pilotage & Système",
    keywords: "revenu cogs marge roas",
    isVisible: (p, sa) => sa || p.funnel_analytics.view || p.orders.view,
  },
  {
    label: "Support WhatsApp",
    href: ADMIN_SETTINGS_PATH,
    icon: MessageCircle,
    badge: "Direct",
    group: "Pilotage & Système",
    keywords: "whatsapp telephone instagram settings",
    isVisible: (p, sa) => sa || p.whatsapp_support.view,
  },
  {
    label: "Équipe & Accès",
    href: ADMIN_TEAM_PATH,
    icon: Users,
    badge: "RBAC",
    group: "Pilotage & Système",
    keywords: "staff utilisateurs permissions",
    isVisible: (p, sa) => sa || p.team_management.view,
  },
];

interface AdminSidebarContentProps {
  pathname: string;
  permissions: AdminPermissions;
  isSuperAdmin: boolean;
  analyticsNavOpen: boolean;
  isLoggingOut: boolean;
  onToggleAnalyticsNav: () => void;
  onCloseMobileSidebar: () => void;
  onLogout: () => void;
}

function AdminSidebarContent({
  pathname,
  permissions,
  isSuperAdmin,
  analyticsNavOpen,
  isLoggingOut,
  onToggleAnalyticsNav,
  onCloseMobileSidebar,
  onLogout,
}: AdminSidebarContentProps) {
  const visibleItems = ADMIN_NAV_ITEMS.filter((item) =>
    item.isVisible(permissions, isSuperAdmin)
  );
  const canViewAnalytics = isSuperAdmin || permissions.funnel_analytics.view;

  return (
    <div className="flex h-full flex-col justify-between p-5 bg-[#2B7A6E] text-white overflow-y-auto">
      <div>
        {/* Brand */}
        <div className="flex items-center justify-between pb-6 border-b border-white/15">
          <BrandLogo
            size="md"
            variant="dark"
            href={ADMIN_BASE_PATH}
            subtitle="Admin Console"
          />
          <button
            type="button"
            onClick={onCloseMobileSidebar}
            className="md:hidden text-white/80 hover:text-white cursor-pointer"
            aria-label="Fermer le menu"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="mt-6 space-y-1" aria-label="Menu administration">
          {visibleItems.map((item, idx) => {
            const isActive = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);
            const Icon = item.icon;
            const showGroupHeader =
              idx === 0 || visibleItems[idx - 1]?.group !== item.group;
            return (
              <React.Fragment key={item.href}>
                {showGroupHeader && (
                  <div
                    className={`${
                      idx > 0 ? "pt-3.5 mt-2 border-t border-white/10" : ""
                    } px-3.5 pb-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/55`}
                  >
                    {item.group}
                  </div>
                )}
                <Link
                  href={item.href}
                  onClick={onCloseMobileSidebar}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-bold transition-all duration-200 ${
                    isActive
                      ? "bg-[#F47B56] text-white shadow-sm shadow-black/15"
                      : "text-white/90 hover:bg-[#3D998A]/65 hover:text-white"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      size={18}
                      className={isActive ? "text-white" : "text-white/80"}
                    />
                    <span>{item.label}</span>
                  </div>
                  {item.badge && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isActive
                          ? "bg-white/25 text-white"
                          : item.badge === "AOV+" || item.badge === "Ads"
                          ? "bg-[#F67D56] text-white border border-white/20 shadow-2xs"
                          : "bg-[#3D998A] text-white border border-white/15"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              </React.Fragment>
            );
          })}

          {/* Expandable Analytics Section */}
          {canViewAnalytics && (
            <div className="pt-1">
              <button
                type="button"
                onClick={onToggleAnalyticsNav}
                aria-expanded={analyticsNavOpen}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-xs font-bold transition-all duration-200 cursor-pointer ${
                  pathname.startsWith(ADMIN_ANALYTICS_PATH)
                    ? "bg-[#3D998A]/70 text-white"
                    : "text-white/90 hover:bg-[#3D998A]/55 hover:text-white"
                }`}
              >
                <div className="flex items-center gap-3">
                  <BarChart3
                    size={18}
                    className={
                      pathname.startsWith(ADMIN_ANALYTICS_PATH)
                        ? "text-white"
                        : "text-white/80"
                    }
                  />
                  <span>Analytics</span>
                </div>
                <ChevronDown
                  size={15}
                  className={`text-white/80 transition-transform duration-200 ${
                    analyticsNavOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {analyticsNavOpen && (
                <div className="mt-1 ms-4 ps-3 border-l border-white/20 space-y-1">
                  <Link
                    href={ADMIN_FUNNEL_ANALYTICS_PATH}
                    onClick={onCloseMobileSidebar}
                    className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition-all duration-200 ${
                      pathname === ADMIN_FUNNEL_ANALYTICS_PATH
                        ? "bg-[#F47B56] text-white shadow-sm shadow-black/15"
                        : "text-white/90 hover:bg-[#3D998A]/65 hover:text-white"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <TrendingUp
                        size={15}
                        className={
                          pathname === ADMIN_FUNNEL_ANALYTICS_PATH
                            ? "text-white"
                            : "text-white/80"
                        }
                      />
                      <span>Funnel Analytics</span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        pathname === ADMIN_FUNNEL_ANALYTICS_PATH
                          ? "bg-white/25 text-white"
                          : "bg-[#3D998A] text-white border border-white/15"
                      }`}
                    >
                      19 KPI
                    </span>
                  </Link>
                </div>
              )}
            </div>
          )}
        </nav>
      </div>

      {/* Bottom utilities */}
      <div className="pt-6 border-t border-white/15 space-y-2 mt-6">
        <Link
          href="/"
          target="_blank"
          className="flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white/90 hover:bg-[#3D998A]/65 hover:text-white transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <Store size={16} />
            <span>Voir la boutique</span>
          </div>
          <ExternalLink size={13} className="text-white/70" />
        </Link>
        <button
          type="button"
          disabled={isLoggingOut}
          onClick={onLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-[#F47B56]/20 text-white hover:bg-[#F47B56] transition-colors cursor-pointer disabled:opacity-60"
        >
          {isLoggingOut ? (
            <LoaderCircle size={16} className="animate-spin" />
          ) : (
            <LogOut size={16} />
          )}
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  );
}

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
  }>({
    checked: false,
    authenticated: false,
    email: "",
    fullName: "",
    role: "viewer",
    isSuperAdmin: false,
    permissions: DEFAULT_VIEWER_PERMISSIONS,
  });
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [analyticsNavOpen, setAnalyticsNavOpen] = useState(true);
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [cmdkQuery, setCmdkQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setCmdkOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

      setSessionState({
        checked: true,
        authenticated: true,
        email: status.email || "",
        fullName: status.fullName || status.email || "Staff TefLook",
        role,
        isSuperAdmin,
        permissions,
      });

      if (!canAccessAdminPath(pathname, permissions, isSuperAdmin)) {
        const fallback = getFirstPermittedAdminPath(permissions, isSuperAdmin);
        if (fallback !== pathname) {
          router.replace(fallback);
        }
      }
    };

    void verify();
    return () => {
      cancelled = true;
    };
  }, [isLoginRoute, pathname, router]);

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await logoutAdmin();
  }

  // If on login page, render children without sidebar shell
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

  const adminInitial = (
    sessionState.fullName?.[0] ||
    sessionState.email?.[0] ||
    "A"
  ).toUpperCase();

  const roleBadgeLabel = sessionState.isSuperAdmin
    ? "Super Admin"
    : sessionState.role === "manager"
      ? "Manager"
      : "Viewer";

  return (
    <AdminPwaInstallProvider>
      <AdminPermissionsProvider
      value={{
        email: sessionState.email,
        fullName: sessionState.fullName,
        role: sessionState.role,
        isSuperAdmin: sessionState.isSuperAdmin,
        permissions: sessionState.permissions,
      }}
    >
      <ArabicKeyboardProvider>
      <ResetConfirmProvider>
      <div
        className={`min-h-screen flex transition-colors duration-200 admin-theme-root ${
          theme === "dark"
            ? "dark bg-[#0B1613] text-[#E6F0EC]"
            : "bg-[#F3EFE6]/55 text-[#1A3C34]"
        }`}
      >
        {/* Desktop Sidebar */}
        <aside className="hidden md:block w-64 shrink-0 border-r border-[#4B9393]/15 h-screen sticky top-0">
          <AdminSidebarContent
            pathname={pathname}
            permissions={sessionState.permissions}
            isSuperAdmin={sessionState.isSuperAdmin}
            analyticsNavOpen={analyticsNavOpen}
            isLoggingOut={isLoggingOut}
            onToggleAnalyticsNav={() => setAnalyticsNavOpen((prev) => !prev)}
            onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
            onLogout={() => void handleLogout()}
          />
        </aside>

        {/* Mobile Drawer */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setMobileSidebarOpen(false)}
            />
            <div className="relative z-10 w-72 h-full shadow-2xl">
              <AdminSidebarContent
                pathname={pathname}
                permissions={sessionState.permissions}
                isSuperAdmin={sessionState.isSuperAdmin}
                analyticsNavOpen={analyticsNavOpen}
                isLoggingOut={isLoggingOut}
                onToggleAnalyticsNav={() => setAnalyticsNavOpen((prev) => !prev)}
                onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
                onLogout={() => void handleLogout()}
              />
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Topbar */}
          <header className="sticky top-0 z-20 h-16 border-b border-[#4B9393]/15 bg-white/95 backdrop-blur-md px-4 sm:px-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Ouvrir le menu"
              >
                <Menu size={20} />
              </Button>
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
                onClick={() => {
                  setCmdkQuery("");
                  setCmdkOpen(true);
                }}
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

          {/* PWA Install Banner */}
          <AdminPwaInstallBanner />

          {/* Content Body */}
          <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
            {children}
          </main>
        </div>
        <AdminAiAssistant />

        {/* Ctrl+K Command Palette */}
        {cmdkOpen && (
          <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4">
            <div
              className="fixed inset-0 bg-black/55 backdrop-blur-xs"
              onClick={() => setCmdkOpen(false)}
            />
            <div className="relative z-10 w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                <Search size={16} className="text-muted-foreground shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={cmdkQuery}
                  onChange={(e) => setCmdkQuery(e.target.value)}
                  placeholder="Aller à une section (ex: Pixels, Meta, Upsell, Commandes...)"
                  className="w-full bg-transparent text-sm outline-none text-foreground placeholder:text-muted-foreground"
                />
                <button
                  type="button"
                  onClick={() => setCmdkOpen(false)}
                  className="text-xs font-mono text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded border border-border cursor-pointer"
                >
                  Esc
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto p-2 space-y-1">
                {(() => {
                  const q = cmdkQuery.trim().toLowerCase();
                  const items = [
                    ...ADMIN_NAV_ITEMS.filter((i) =>
                      i.isVisible(sessionState.permissions, sessionState.isSuperAdmin)
                    ).map((i) => ({
                      label: i.label,
                      href: i.href,
                      badge: i.badge,
                      group: i.group,
                      keywords: i.keywords || "",
                      icon: i.icon,
                    })),
                    ...(sessionState.isSuperAdmin ||
                    sessionState.permissions.funnel_analytics.view
                      ? [
                          {
                            label: "Analytics — Vue Globale",
                            href: ADMIN_ANALYTICS_PATH,
                            badge: "Analytics",
                            group: "Analytics",
                            keywords: "visiteurs trafic sources",
                            icon: BarChart3,
                          },
                          {
                            label: "Analytics — Tunnel de Conversion (19 KPI)",
                            href: ADMIN_FUNNEL_ANALYTICS_PATH,
                            badge: "19 KPI",
                            group: "Analytics",
                            keywords: "conversion entonnoir funnel",
                            icon: TrendingUp,
                          },
                        ]
                      : []),
                  ].filter(
                    (it) =>
                      !q ||
                      it.label.toLowerCase().includes(q) ||
                      it.group.toLowerCase().includes(q) ||
                      it.keywords.toLowerCase().includes(q)
                  );

                  if (items.length === 0) {
                    return (
                      <p className="py-8 text-center text-xs text-muted-foreground">
                        Aucun module ne correspond à « {cmdkQuery} ».
                      </p>
                    );
                  }

                  return items.map((it) => {
                    const ItemIcon = it.icon;
                    return (
                      <button
                        key={it.href}
                        type="button"
                        onClick={() => {
                          setCmdkOpen(false);
                          router.push(it.href);
                        }}
                        className="w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-bold hover:bg-[#2A7B7B]/12 hover:text-[#2A7B7B] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ItemIcon size={15} className="shrink-0 opacity-75" />
                          <div className="truncate">
                            <span>{it.label}</span>
                            <span className="ml-2 text-[10px] font-normal text-muted-foreground">
                              {it.group}
                            </span>
                          </div>
                        </div>
                        {it.badge && (
                          <span className="rounded-full bg-[#2A7B7B]/15 text-[#2A7B7B] px-2 py-0.5 text-[10px] font-extrabold shrink-0">
                            {it.badge}
                          </span>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        )}
      </div>
      </ResetConfirmProvider>
      </ArabicKeyboardProvider>
      </AdminPermissionsProvider>
    </AdminPwaInstallProvider>
  );
}
