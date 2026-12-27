"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Calculator, ChevronDown, ChartNoAxesCombined, ExternalLink, LayoutDashboard, LoaderCircle, LogOut, Shield, Store, Wallet, X } from "lucide-react";
import { ADMIN_BASE_PATH, ADMIN_BUNDLES_PATH, ADMIN_FINANCE_PATH, ADMIN_PRODUCTS_PATH, ADMIN_ORDERS_PATH, ADMIN_SECURITY_PATH, ADMIN_SETTINGS_PATH, ADMIN_WHATSAPP_SETTINGS_HREF } from "@/lib/admin-config";
import { canAccessAdminPath, type AdminPermissions } from "@/lib/admin-rbac";
import { isHrefAllowedInMode, type WorkspaceMode } from "@/lib/csuite-modes";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ADMIN_SIDEBAR_GROUPS, type AdminNavChildItem, type AdminNavGroup } from "@/components/admin/AdminSidebar";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/lib/teflook-language";
import { FINANCE_CENTER_PATH } from "./finance/center/model";
import { FINANCE_PRICING_PATH } from "./finance/model";

const sidebarGroups = ADMIN_SIDEBAR_GROUPS.map((group): AdminNavGroup =>
  group.id === "finance_analytics"
    ? {
        ...group,
        items: [
          {
            label: "Finance Center",
            href: FINANCE_CENTER_PATH,
            icon: ChartNoAxesCombined,
            keywords: "finance transactions charges trésorerie المركز المالي",
            isVisible: (permissions, isSuperAdmin) =>
              canAccessAdminPath(FINANCE_CENTER_PATH, permissions, isSuperAdmin),
          },
          {
            label: "Trésorerie & Revenus COD",
            href: ADMIN_FINANCE_PATH,
            icon: Wallet,
            keywords: "finance bénéfice net cogs dépenses trésorerie mad",
            isVisible: (permissions, isSuperAdmin) =>
              canAccessAdminPath(ADMIN_FINANCE_PATH, permissions, isSuperAdmin),
          },
          {
            label: "Pricing & Simulateur COD",
            href: FINANCE_PRICING_PATH,
            icon: Calculator,
            keywords: "pricing maroc simulateur rentabilité cpl sourcing landed cost prix",
            isVisible: (permissions, isSuperAdmin) =>
              canAccessAdminPath(FINANCE_PRICING_PATH, permissions, isSuperAdmin),
          },
        ],
      }
    : group.id === "settings"
      ? {
          ...group,
          items: [...group.items, {
            label: "Sécurité & Anti-fraude",
            href: ADMIN_SECURITY_PATH,
            icon: Shield,
            keywords: "sécurité anti-fraude blocage restriction pays",
            isVisible: (_permissions, isSuperAdmin) => isSuperAdmin,
          }],
        }
      : group
);

function isHrefActive(
  pathname: string,
  searchSection: string | null,
  item: AdminNavChildItem
): boolean {
  if (item.href === ADMIN_WHATSAPP_SETTINGS_HREF) {
    return pathname === ADMIN_SETTINGS_PATH && searchSection === "whatsapp";
  }
  if (item.href === ADMIN_SETTINGS_PATH) {
    return pathname === ADMIN_SETTINGS_PATH && searchSection !== "whatsapp";
  }
  if (item.href === ADMIN_FINANCE_PATH) return pathname === item.href;
  if (item.href === ADMIN_PRODUCTS_PATH && pathname === ADMIN_BUNDLES_PATH) return false;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export interface AdminSidebarProps {
  pathname: string;
  permissions: AdminPermissions;
  isSuperAdmin: boolean;
  isLoggingOut: boolean;
  pendingOrdersCount?: number;
  workspaceMode?: WorkspaceMode;
  collapsed?: boolean;
  onCloseMobileSidebar: () => void;
  onLogout: () => void;
}

export function AdminSidebar({
  pathname,
  permissions,
  isSuperAdmin,
  isLoggingOut,
  pendingOrdersCount = 0,
  workspaceMode = "admin",
  collapsed = false,
  onCloseMobileSidebar,
  onLogout,
}: AdminSidebarProps) {
  const searchSection = useSearchParams().get("section");
  const ar = useLanguageStore((state) => state.locale) === "ar";
  const groups = ar ? sidebarGroups.map((group) => group.id === "finance_analytics"
    ? { ...group, label: "المالية والتحليلات", items: group.items.map((item) => item.href === FINANCE_CENTER_PATH
      ? { ...item, label: "المركز المالي" } : item) }
    : group) : sidebarGroups;
  const [hoveredTooltip, setHoveredTooltip] = useState<{
    label: string;
    badge?: string;
    top: number;
    left: number;
  } | null>(null);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);

  // Clear floating collapsed tooltip whenever sidebar expands or route changes
  useEffect(() => {
    const reset = requestAnimationFrame(() => setHoveredTooltip(null));
    return () => cancelAnimationFrame(reset);
  }, [collapsed, pathname]);

  const showCollapsedTooltip = (
    e: React.MouseEvent<HTMLElement>,
    label: string,
    badge?: string
  ) => {
    if (!collapsed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setHoveredTooltip({
      label,
      badge,
      top: rect.top + rect.height / 2,
      left: rect.right + 12,
    });
  };

  const hideCollapsedTooltip = () => {
    setHoveredTooltip(null);
  };

  const canViewOverview = isSuperAdmin || permissions.overview.view;
  const topGroups = groups.filter((g) => !g.pinnedBottom);
  const pinnedGroups = groups.filter((g) => g.pinnedBottom);

  const renderGroup = (group: AdminNavGroup) => {
    const visibleItems = group.items
      .filter(
        (item) =>
          item.isVisible(permissions, isSuperAdmin) &&
          isHrefAllowedInMode(item.href === ADMIN_SECURITY_PATH ? ADMIN_SETTINGS_PATH : item.href, workspaceMode)
      );
    if (visibleItems.length === 0) return null;

    const GroupIcon = group.icon;
    const hasActiveChild = visibleItems.some((item) =>
      isHrefActive(pathname, searchSection, item)
    );
    const isExpanded = openGroupId === group.id;
    const toggleGroup = () => setOpenGroupId((current) => current === group.id ? null : group.id);

    if (collapsed) {
      return (
        <div
          key={group.id}
          className="space-y-1.5 pt-2 border-t border-border first:border-t-0 first:pt-0"
        >
          <button
            type="button"
            onClick={toggleGroup}
            onMouseEnter={(event) => showCollapsedTooltip(event, group.label)}
            onMouseLeave={hideCollapsedTooltip}
            aria-label={group.label}
            aria-expanded={isExpanded}
            className={cn(
              "mx-auto flex size-10 cursor-pointer items-center justify-center rounded-lg transition-colors",
              isExpanded || hasActiveChild ? "admin-nav-active" : "admin-nav-idle"
            )}
          >
            <GroupIcon size={18} />
          </button>
          {isExpanded && visibleItems.map((item) => {
            const active = isHrefActive(pathname, searchSection, item);
            const Icon = item.icon;
            const isPendingOrders =
              item.href === ADMIN_ORDERS_PATH && pendingOrdersCount > 0;
            const displayBadge = isPendingOrders
              ? `${pendingOrdersCount} en attente`
              : undefined;

            return (
              <Link prefetch={false}
                key={`${item.href}-${item.label}`}
                href={item.href}
                onClick={onCloseMobileSidebar}
                onMouseEnter={(e) =>
                  showCollapsedTooltip(e, item.label, displayBadge)
                }
                onMouseLeave={hideCollapsedTooltip}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative mx-auto flex size-10 items-center justify-center rounded-lg transition-all duration-150",
                  active
                    ? "admin-nav-active"
                    : "admin-nav-idle"
                )}
              >
                <Icon size={18} />
                {isPendingOrders ? (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] border border-border text-[9px] font-extrabold grid place-items-center">
                    {pendingOrdersCount > 99 ? "99+" : pendingOrdersCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      );
    }

    return (
      <div key={group.id} className="space-y-1">
        <button
          type="button"
          onClick={toggleGroup}
          aria-expanded={isExpanded}
          className={cn(
            "flex w-full items-center justify-between rounded-lg px-3 py-2 text-[11px] font-semibold uppercase tracking-wide transition-all duration-150 cursor-pointer",
            hasActiveChild && !isExpanded
              ? "admin-nav-active"
              : "admin-nav-idle"
          )}
        >
          <span className="flex items-center gap-2 truncate">
            <GroupIcon size={14} className="shrink-0 opacity-85" />
            <span className="truncate">{group.label}</span>
          </span>
          <ChevronDown
            size={14}
            className={cn(
              "shrink-0 transition-transform duration-200",
              isExpanded ? "rotate-180" : ""
            )}
          />
        </button>

        <div
          inert={!isExpanded}
          className={cn(
            "grid transition-all duration-200 ease-out",
            isExpanded
              ? "grid-rows-[1fr] opacity-100"
              : "grid-rows-[0fr] opacity-0 pointer-events-none"
          )}
        >
          <div className="overflow-hidden">
            <div className="ms-2.5 ps-2.5 border-l border-border space-y-0.5 py-0.5">
              {visibleItems.map((item) => {
                const active = isHrefActive(pathname, searchSection, item);
                const Icon = item.icon;
                const displayBadge =
                  item.href === ADMIN_ORDERS_PATH && pendingOrdersCount > 0
                    ? pendingOrdersCount
                    : null;

                return (
                  <Link prefetch={false}
                    key={`${item.href}-${item.label}`}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={onCloseMobileSidebar}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors",
                      active
                        ? "admin-nav-active"
                        : "admin-nav-idle"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        size={16}
                        className="shrink-0"
                      />
                      <span className="min-w-0 break-words">{item.label}</span>
                    </div>

                    {displayBadge && (
                      <span
                        className="admin-count shrink-0"
                      >
                        {displayBadge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="admin-sidebar relative flex h-full flex-col">
      {/* Floating Fixed Tooltip on Hover when Collapsed */}
      {collapsed && hoveredTooltip && (
        <div
          role="tooltip"
          style={{ top: hoveredTooltip.top, left: hoveredTooltip.left }}
          className="fixed z-50 -translate-y-1/2 pointer-events-none hidden lg:flex items-center gap-2 rounded-lg bg-slate-900/95 text-white px-3 py-1.5 text-xs font-bold shadow-xl border border-border whitespace-nowrap animate-in fade-in duration-100"
        >
          <span>{hoveredTooltip.label}</span>
          {hoveredTooltip.badge && (
            <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[9px] font-semibold text-white">
              {hoveredTooltip.badge}
            </span>
          )}
        </div>
      )}

      <div
        className={cn(
          "admin-sidebar-scroll flex h-full flex-col justify-between overflow-y-auto overflow-x-hidden",
          collapsed ? "p-2.5" : "p-4"
        )}
      >
        <div className="space-y-4">
          {/* Brand Header */}
          <div
            className={cn(
              "flex items-center pb-3.5 border-b border-border",
              collapsed ? "justify-center" : "justify-between"
            )}
          >
            <BrandLogo
              size="sm"
              className="admin-sidebar-brand"
              asLink={false}
              showText={!collapsed}
              subtitle={collapsed ? undefined : "Admin Console"}
            />
            <button
              type="button"
              onClick={onCloseMobileSidebar}
              className="admin-icon-button inline-flex lg:hidden"
              aria-label="Fermer le menu"
            >
              <X size={20} />
            </button>
          </div>

          {/* Direct Overview Link */}
          {canViewOverview &&
            (collapsed ? (
              <Link prefetch={false}
                href={ADMIN_BASE_PATH}
                aria-current={pathname === ADMIN_BASE_PATH ? "page" : undefined}
                onClick={onCloseMobileSidebar}
                onMouseEnter={(e) =>
                  showCollapsedTooltip(e, "Vue d'ensemble")
                }
                onMouseLeave={hideCollapsedTooltip}
                aria-label="Vue d'ensemble"
                className={cn(
                  "mx-auto flex size-10 items-center justify-center rounded-lg transition-all duration-150",
                  pathname === ADMIN_BASE_PATH
                    ? "admin-nav-active"
                    : "admin-nav-idle"
                )}
              >
                <LayoutDashboard size={18} />
              </Link>
            ) : (
              <Link prefetch={false}
                href={ADMIN_BASE_PATH}
                aria-current={pathname === ADMIN_BASE_PATH ? "page" : undefined}
                onClick={onCloseMobileSidebar}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors",
                  pathname === ADMIN_BASE_PATH
                    ? "admin-nav-active"
                    : "admin-nav-idle"
                )}
              >
                <LayoutDashboard size={17} />
                <span>Vue d&apos;ensemble</span>
              </Link>
            ))}

          {/* Collapsible Grouped Sections */}
          <nav
            className={cn(collapsed ? "space-y-2" : "space-y-2.5")}
            aria-label="Menu administration"
          >
            {topGroups.map(renderGroup)}
          </nav>
        </div>

        {/* Pinned Paramètres Group + Bottom Utilities */}
        <div className="pt-4 mt-4 border-t border-border space-y-3">
          <div className={cn(collapsed ? "space-y-2" : "space-y-1.5")}>
            {pinnedGroups.map(renderGroup)}
          </div>

          <div className="pt-2 border-t border-border space-y-1.5">
            {collapsed ? (
              <>
                <Link prefetch={false}
                  href="/"
                  target="_blank"
                  onMouseEnter={(e) =>
                    showCollapsedTooltip(e, "Voir la boutique")
                  }
                  onMouseLeave={hideCollapsedTooltip}
                  aria-label="Voir la boutique"
                  className="mx-auto flex size-10 items-center justify-center rounded-lg admin-nav-idle transition-colors"
                >
                  <Store size={17} />
                </Link>
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={onLogout}
                  onMouseEnter={(e) => showCollapsedTooltip(e, "Déconnexion")}
                  onMouseLeave={hideCollapsedTooltip}
                  aria-label="Déconnexion"
                  className="mx-auto flex size-10 items-center justify-center rounded-lg admin-nav-idle transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isLoggingOut ? (
                    <LoaderCircle size={17} className="animate-spin" />
                  ) : (
                    <LogOut size={17} />
                  )}
                </button>
              </>
            ) : (
              <>
                <Link prefetch={false}
                  href="/"
                  target="_blank"
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold admin-nav-idle transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Store size={15} />
                    <span>Voir la boutique</span>
                  </span>
                  <ExternalLink size={12} className="text-white/70" />
                </Link>

                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={onLogout}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold admin-nav-idle transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isLoggingOut ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <LogOut size={15} />
                  )}
                  <span>Déconnexion</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
