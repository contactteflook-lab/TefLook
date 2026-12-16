"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Calculator, ChevronDown, ExternalLink, LayoutDashboard, LoaderCircle, LogOut, Search, Store, Wallet, X } from "lucide-react";
import { ADMIN_BASE_PATH, ADMIN_FINANCE_PATH, ADMIN_ORDERS_PATH, ADMIN_SETTINGS_PATH, ADMIN_WHATSAPP_SETTINGS_HREF } from "@/lib/admin-config";
import { canAccessAdminPath, type AdminPermissions } from "@/lib/admin-rbac";
import { isHrefAllowedInMode, type WorkspaceMode } from "@/lib/csuite-modes";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ADMIN_SIDEBAR_GROUPS, EXTRA_COMMAND_PALETTE_ACTIONS, type AdminNavChildItem, type AdminNavGroup, type CommandPaletteAction } from "@/components/admin/AdminSidebar";
import { cn } from "@/lib/utils";
import { FINANCE_PRICING_PATH } from "./finance/model";

const sidebarGroups = ADMIN_SIDEBAR_GROUPS.map((group): AdminNavGroup =>
  group.id === "finance_analytics"
    ? {
        ...group,
        items: [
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
  const [hoveredTooltip, setHoveredTooltip] = useState<{
    label: string;
    badge?: string;
    top: number;
    left: number;
  } | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Clear floating collapsed tooltip whenever sidebar expands or route changes
  useEffect(() => {
    setHoveredTooltip(null);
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
  const topGroups = sidebarGroups.filter((g) => !g.pinnedBottom);
  const pinnedGroups = sidebarGroups.filter((g) => g.pinnedBottom);

  const renderGroup = (group: AdminNavGroup) => {
    const visibleItems = group.items
      .filter(
        (item) =>
          item.isVisible(permissions, isSuperAdmin) &&
          isHrefAllowedInMode(item.href, workspaceMode)
      );
    if (visibleItems.length === 0) return null;

    const GroupIcon = group.icon;
    const hasActiveChild = visibleItems.some((item) =>
      isHrefActive(pathname, searchSection, item)
    );
    const isExpanded = expandedGroups[group.id] ?? (group.id === "finance_analytics" && hasActiveChild);
    const toggleGroup = () => setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }));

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

/* ──────────────────────────────────────────────────────────────────────────
 * Quick Command Search Palette (Ctrl+K / Cmd+K)
 * ────────────────────────────────────────────────────────────────────────── */
export function AdminCommandPalette({
  open,
  onClose,
  permissions,
  isSuperAdmin,
  workspaceMode = "admin",
}: {
  open: boolean;
  onClose: () => void;
  permissions: AdminPermissions;
  isSuperAdmin: boolean;
  workspaceMode?: WorkspaceMode;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const allEntries = useMemo(() => {
    const groupItems: CommandPaletteAction[] = sidebarGroups.flatMap((grp) =>
      grp.items
        .filter(
          (item) =>
            item.isVisible(permissions, isSuperAdmin) &&
            isHrefAllowedInMode(item.href, workspaceMode)
        )
        .map((item) => ({
          label: item.label,
          href: item.href,
          group: grp.label,
          keywords: item.keywords || "",
          icon: item.icon,
          isVisible: item.isVisible,
        }))
    );

    const extras = EXTRA_COMMAND_PALETTE_ACTIONS.filter(
      (a) =>
        a.isVisible(permissions, isSuperAdmin) &&
        isHrefAllowedInMode(a.href, workspaceMode)
    );

    const combined = [...extras, ...groupItems];
    const q = query.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter(
      (entry) =>
        entry.label.toLowerCase().includes(q) ||
        entry.group.toLowerCase().includes(q) ||
        entry.keywords.toLowerCase().includes(q)
    );
  }, [query, permissions, isSuperAdmin, workspaceMode]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const navigateTo = (href: string) => {
    onClose();
    router.push(href);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        allEntries.length > 0 ? (prev + 1) % allEntries.length : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        allEntries.length > 0
          ? (prev - 1 + allEntries.length) % allEntries.length
          : 0
      );
    } else if (e.key === "Enter" && allEntries[selectedIndex]) {
      e.preventDefault();
      navigateTo(allEntries[selectedIndex].href);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[calc(4rem+env(safe-area-inset-top))] px-4">
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-xs"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche rapide administration"
        className="relative z-10 w-full max-w-xl rounded-xl border border-border bg-card shadow-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
          <Search size={16} className="text-muted-foreground shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Rechercher une page ou un onglet…"
            className="w-full bg-transparent text-sm outline-none text-foreground placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-mono text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded border border-border cursor-pointer"
          >
            Esc
          </button>
        </div>

        <div className="max-h-[min(24rem,calc(100dvh-12rem))] overflow-y-auto p-2 space-y-1">
          {allEntries.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              Aucun résultat pour « {query} ».
            </p>
          ) : (
            allEntries.map((entry, idx) => {
              const Icon = entry.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={`${entry.href}-${entry.label}-${idx}`}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => navigateTo(entry.href)}
                  className={cn(
                    "w-full flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-xs font-bold transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "hover:bg-[var(--muted)] text-foreground"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      size={15}
                      className={cn("shrink-0", isSelected ? "text-white" : "opacity-75")}
                    />
                    <div className="min-w-0 break-words">
                      <span>{entry.label}</span>
                      <span
                        className={cn(
                          "ml-2 text-[10px] font-normal",
                          isSelected ? "text-white/80" : "text-muted-foreground"
                        )}
                      >
                        {entry.group}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="border-t border-border bg-muted/30 px-4 py-2 flex items-center justify-between text-[10px] text-muted-foreground">
          <span>Navigation : ↑↓ · Ouvrir : Entrée</span>
          <span>Fermer : Échap</span>
        </div>
      </div>
    </div>
  );
}
