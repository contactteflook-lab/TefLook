"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Camera,
  ChevronDown,
  ClipboardList,
  Crosshair,
  Database,
  ExternalLink,
  FlaskConical,
  FolderTree,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  Lightbulb,
  LoaderCircle,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquare,
  Package,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  ADMIN_AI_ACCESS_PATH,
  ADMIN_AI_EXPERTS_PATH,
  ADMIN_ANALYTICS_PATH,
  ADMIN_BASE_PATH,
  ADMIN_CATEGORIES_PATH,
  ADMIN_CHECKOUT_FIELDS_PATH,
  ADMIN_CONTACT_MESSAGES_PATH,
  ADMIN_COUPONS_PATH,
  ADMIN_CUSTOMER_PERSONA_PATH,
  ADMIN_DATA_BACKUP_PATH,
  ADMIN_DESIGN_HUB_PATH,
  ADMIN_FAQS_PATH,
  ADMIN_FINANCE_PATH,
  ADMIN_FUNNEL_ANALYTICS_PATH,
  ADMIN_INSTAGRAM_PREVIEW_PATH,
  ADMIN_NEWSLETTER_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_WHATSAPP_INBOX_PATH,
  ADMIN_PIXELS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_HUNTER_PATH,
  ADMIN_RESEARCH_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_SHIPPING_PATH,
  ADMIN_TEAM_PATH,
  ADMIN_UPSELLS_PATH,
} from "@/lib/admin-config";
import { canAccessAdminPath, type AdminPermissions } from "@/lib/admin-rbac";
import { isHrefAllowedInMode, type WorkspaceMode } from "@/lib/csuite-modes";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { cn } from "@/lib/utils";

export interface AdminNavChildItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  badge?: string;
  badgeTone?: "orange" | "teal" | "amber";
  keywords?: string;
  exact?: boolean;
  isVisible: (permissions: AdminPermissions, isSuperAdmin: boolean) => boolean;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  defaultExpanded?: boolean;
  pinnedBottom?: boolean;
  items: AdminNavChildItem[];
}

export interface CommandPaletteAction {
  label: string;
  href: string;
  group: string;
  badge?: string;
  keywords: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  isVisible: (permissions: AdminPermissions, isSuperAdmin: boolean) => boolean;
}

const SIDEBAR_STORAGE_KEY = "teflook_admin_sidebar_groups_v1";

export const ADMIN_SIDEBAR_GROUPS: AdminNavGroup[] = [
  {
    id: "sales",
    label: "Ventes & Catalogue",
    icon: ShoppingBag,
    defaultExpanded: true,
    items: [
      {
        label: "Commandes COD",
        href: ADMIN_ORDERS_PATH,
        icon: Truck,
        badge: "COD",
        keywords: "orders commandes livraison pending cod clients",
        isVisible: (p, sa) => sa || p.orders.view,
      },
      {
        label: "Catalogue Produits",
        href: ADMIN_PRODUCTS_PATH,
        icon: Package,
        keywords: "products catalogue kits stock cogs storage",
        isVisible: (p, sa) => sa || p.products.view,
      },
      {
        label: "Catégories d'éveil",
        href: ADMIN_CATEGORIES_PATH,
        icon: FolderTree,
        keywords: "categories piliers collections",
        isVisible: (p, sa) => sa || p.categories.view,
      },
      {
        label: "Formulaire Checkout",
        href: ADMIN_CHECKOUT_FIELDS_PATH,
        icon: ClipboardList,
        badge: "Builder",
        keywords: "checkout fields formulaire commande",
        isVisible: (p, sa) => sa || p.checkout_builder.view,
      },
      {
        label: "Livraison & Tarifs",
        href: ADMIN_SHIPPING_PATH,
        icon: Truck,
        keywords: "shipping livraison villes gratuite tarifs",
        isVisible: (p, sa) => sa || p.whatsapp_support.view || p.orders.view,
      },
    ],
  },
  {
    id: "growth",
    label: "Croissance & Marketing",
    icon: Sparkles,
    items: [
      {
        label: "Upsell & Cross-sell",
        href: ADMIN_UPSELLS_PATH,
        icon: Sparkles,
        badge: "AOV+",
        badgeTone: "orange",
        keywords: "upsell cross-sell panier moyen aov",
        isVisible: (p, sa) => sa || p.products.view || p.orders.view,
      },
      {
        label: "Codes Promo",
        href: ADMIN_COUPONS_PATH,
        icon: Tag,
        keywords: "coupons promo reduction remise",
        isVisible: (p, sa) => sa || p.orders.view,
      },
      {
        label: "Pixels & Tracking",
        href: ADMIN_PIXELS_PATH,
        icon: Activity,
        badge: "Ads",
        badgeTone: "orange",
        keywords: "pixels meta facebook tiktok google ads ga4 snapchat",
        isVisible: (p, sa) =>
          sa || p.funnel_analytics.view || p.whatsapp_support.view || p.orders.view,
      },
      {
        label: "Newsletter / Inscriptions",
        href: ADMIN_NEWSLETTER_PATH,
        icon: Mail,
        keywords: "newsletter emails subscribers",
        isVisible: (p, sa) => sa || p.newsletter.view,
      },
      {
        label: "Studio Social Media",
        href: ADMIN_INSTAGRAM_PREVIEW_PATH,
        icon: Camera,
        badge: "IG",
        keywords: "instagram studio social media visuels feed",
        isVisible: (p, sa) => sa || p.instagram_preview.view,
      },
    ],
  },
  {
    id: "finance_analytics",
    label: "Finance & Analytics",
    icon: Wallet,
    items: [
      {
        label: "Finance & Bénéfice Net",
        href: ADMIN_FINANCE_PATH,
        icon: Wallet,
        keywords: "finance benefice net cogs depenses roas kpis",
        isVisible: (p, sa) => sa || p.funnel_analytics.view || p.orders.view,
      },
      {
        label: "Analytics & Rapports",
        href: ADMIN_ANALYTICS_PATH,
        icon: BarChart3,
        exact: true,
        keywords: "analytics trafic visiteurs sources",
        isVisible: (p, sa) => sa || p.funnel_analytics.view,
      },
      {
        label: "Tunnel de Conversion",
        href: ADMIN_FUNNEL_ANALYTICS_PATH,
        icon: TrendingUp,
        badge: "19 KPI",
        keywords: "funnel entonnoir conversion 19 kpi",
        isVisible: (p, sa) => sa || p.funnel_analytics.view,
      },
    ],
  },
  {
    id: "support",
    label: "Relation Client",
    icon: MessageCircle,
    items: [
      {
        label: "Avis & Témoignages",
        href: ADMIN_REVIEWS_PATH,
        icon: MessageSquare,
        keywords: "avis reviews temoignages moderation",
        isVisible: (p, sa) => sa || p.reviews.view,
      },
      {
        label: "Messages de Contact",
        href: ADMIN_CONTACT_MESSAGES_PATH,
        icon: Inbox,
        keywords: "messages contact support inbox",
        isVisible: (p, sa) => sa || p.contact_messages.view,
      },
      {
        label: "FAQs Dynamiques",
        href: ADMIN_FAQS_PATH,
        icon: HelpCircle,
        keywords: "faqs questions reponses",
        isVisible: (p, sa) => sa || p.products.view,
      },
      {
        label: "WhatsApp Inbox",
        href: ADMIN_WHATSAPP_INBOX_PATH,
        icon: MessageCircle,
        keywords: "whatsapp inbox messages conversations support",
        isVisible: (p, sa) => sa || p.whatsapp_support.view,
      },
      {
        label: "Support WhatsApp",
        href: `${ADMIN_SETTINGS_PATH}?section=whatsapp`,
        icon: MessageCircle,
        badge: "Direct",
        keywords: "whatsapp support bouton telephone",
        isVisible: (p, sa) => sa || p.whatsapp_support.view,
      },
    ],
  },
  {
    id: "brand_lab",
    label: "Brand Lab & R&D",
    icon: FlaskConical,
    items: [
      {
        label: "AI Experts Team",
        href: ADMIN_AI_EXPERTS_PATH,
        icon: Sparkles,
        keywords: "ai experts team hub chat intelligence artificielle",
        isVisible: (p, sa) => canAccessAdminPath(ADMIN_AI_EXPERTS_PATH, p, sa),
      },
      {
        label: "Product Hunter & Scraping",
        href: ADMIN_HUNTER_PATH,
        icon: Crosshair,
        badge: "8 Étapes",
        badgeTone: "teal",
        keywords:
          "product hunter scraping google trends semrush tiktok facebook ad library sourcing elmahdi filtrage",
        isVisible: (p, sa) => sa || p.products.view || p.categories.view || p.overview.view,
      },
      {
        label: "Business & Market Research",
        href: ADMIN_RESEARCH_PATH,
        icon: Lightbulb,
        badge: "R&D",
        badgeTone: "amber",
        keywords:
          "research market concurrents parents developpement prototype packaging cogs",
        isVisible: (p, sa) => sa || p.products.view || p.categories.view || p.overview.view,
      },
      {
        label: "Customer Persona",
        href: ADMIN_CUSTOMER_PERSONA_PATH,
        icon: Users,
        keywords: "persona icp miro prédiction validation clients",
        isVisible: (p, sa) => canAccessAdminPath(ADMIN_CUSTOMER_PERSONA_PATH, p, sa),
      },
      {
        label: "Design Hub & Assets",
        href: ADMIN_DESIGN_HUB_PATH,
        icon: Palette,
        badge: "Lab",
        keywords:
          "design hub assets canva figma packaging guidebooks social website product swatches",
        isVisible: (p, sa) => sa || p.products.view || p.categories.view || p.overview.view,
      },
    ],
  },
  {
    id: "settings",
    label: "Paramètres",
    icon: Settings,
    pinnedBottom: true,
    items: [
      {
        label: "Équipe & Accès (RBAC)",
        href: ADMIN_TEAM_PATH,
        icon: Users,
        badge: "RBAC",
        keywords: "equipe staff roles permissions rbac",
        isVisible: (p, sa) => sa || p.team_management.view,
      },
      {
        label: "Accès IA",
        href: ADMIN_AI_ACCESS_PATH,
        icon: ShieldCheck,
        keywords: "ai data bridge experts hub acces partage permissions",
        isVisible: (_, isSuperAdmin) => isSuperAdmin,
      },
      {
        label: "Import / Export & Backup",
        href: ADMIN_DATA_BACKUP_PATH,
        icon: Database,
        badge: "CSV/JSON",
        badgeTone: "teal",
        keywords:
          "import export csv json backup sauvegarde transporteur ozone sendit",
        isVisible: (p, sa) =>
          sa || p.orders.view || p.products.view || p.overview.view,
      },
      {
        label: "Paramètres Généraux",
        href: ADMIN_SETTINGS_PATH,
        icon: Settings,
        exact: true,
        keywords: "parametres generaux whatsapp instagram pwa notifications",
        isVisible: (p, sa) => sa || p.whatsapp_support.view || p.overview.view,
      },
    ],
  },
];

export const EXTRA_COMMAND_PALETTE_ACTIONS: CommandPaletteAction[] = [
  {
    label: "Vue d'ensemble (Tableau de bord)",
    href: ADMIN_BASE_PATH,
    group: "Navigation principale",
    keywords: "overview accueil dashboard",
    icon: LayoutDashboard,
    isVisible: (p, sa) => sa || p.overview.view,
  },
  {
    label: "Market Research (Concurrents & Insights)",
    href: `${ADMIN_RESEARCH_PATH}?tab=market_research`,
    group: "Brand Lab & R&D",
    badge: "Tab",
    keywords: "marche concurrents insights parents maroc",
    icon: Lightbulb,
    isVisible: (p, sa) => sa || p.products.view || p.overview.view,
  },
  {
    label: "Product Development (Pipeline Kits)",
    href: `${ADMIN_RESEARCH_PATH}?tab=product_development`,
    group: "Brand Lab & R&D",
    badge: "Pipeline",
    keywords: "prototype packaging lancement fournisseurs cogs",
    icon: FlaskConical,
    isVisible: (p, sa) => sa || p.products.view || p.overview.view,
  },
  {
    label: "Design Hub — Packaging & Guidebooks",
    href: `${ADMIN_DESIGN_HUB_PATH}?tab=packaging_guidebooks`,
    group: "Brand Lab & R&D",
    badge: "Design",
    keywords: "packaging boites guides livrets canva figma",
    icon: Palette,
    isVisible: (p, sa) => sa || p.products.view || p.overview.view,
  },
  {
    label: "Design Hub — Social Media Designs",
    href: `${ADMIN_DESIGN_HUB_PATH}?tab=social_media`,
    group: "Brand Lab & R&D",
    badge: "Design",
    keywords: "social media reels posts instagram tiktok templates",
    icon: Palette,
    isVisible: (p, sa) => sa || p.products.view || p.overview.view,
  },
  {
    label: "Design Hub — Website Design",
    href: `${ADMIN_DESIGN_HUB_PATH}?tab=website_design`,
    group: "Brand Lab & R&D",
    badge: "Design",
    keywords: "site web landing page bannières figma",
    icon: Palette,
    isVisible: (p, sa) => sa || p.products.view || p.overview.view,
  },
  {
    label: "Design Hub — Product Design",
    href: `${ADMIN_DESIGN_HUB_PATH}?tab=product_design`,
    group: "Brand Lab & R&D",
    badge: "Design",
    keywords: "cartes jouets product design specs",
    icon: Palette,
    isVisible: (p, sa) => sa || p.products.view || p.overview.view,
  },
];

function stripQuery(href: string): string {
  const idx = href.indexOf("?");
  return idx >= 0 ? href.slice(0, idx) : href;
}

function isHrefActive(
  pathname: string,
  searchSection: string | null,
  item: AdminNavChildItem
): boolean {
  const baseHref = stripQuery(item.href);
  if (item.href.includes("?section=whatsapp")) {
    return pathname === ADMIN_SETTINGS_PATH && searchSection === "whatsapp";
  }
  if (baseHref === ADMIN_SETTINGS_PATH) {
    return pathname === ADMIN_SETTINGS_PATH && searchSection !== "whatsapp";
  }
  if (item.exact) {
    return pathname === baseHref;
  }
  return pathname.startsWith(baseHref);
}

export interface AdminSidebarProps {
  pathname: string;
  permissions: AdminPermissions;
  isSuperAdmin: boolean;
  isLoggingOut: boolean;
  pendingOrdersCount?: number;
  workspaceMode?: WorkspaceMode;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onOpenCommandPalette: () => void;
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
  onToggleCollapse,
  onOpenCommandPalette,
  onCloseMobileSidebar,
  onLogout,
}: AdminSidebarProps) {
  const [searchSection, setSearchSection] = useState<string | null>(null);
  const [hoveredTooltip, setHoveredTooltip] = useState<{
    label: string;
    badge?: string;
    top: number;
    left: number;
  } | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    sales: true,
    growth: false,
    finance_analytics: false,
    support: false,
    brand_lab: false,
    settings: false,
  });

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

  // Track query param for WhatsApp Support vs General Settings active state
  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      setSearchSection(sp.get("section"));
    }
  }, [pathname]);

  // Restore saved group states from localStorage on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, boolean>;
        if (parsed && typeof parsed === "object") {
          setExpandedGroups((prev) => ({ ...prev, ...parsed }));
        }
      }
    } catch {}
  }, []);

  // Automatically expand whichever group contains the active route
  useEffect(() => {
    const activeGroup = ADMIN_SIDEBAR_GROUPS.find((grp) =>
      grp.items.some((item) => isHrefActive(pathname, searchSection, item))
    );
    if (activeGroup) {
      setExpandedGroups((prev) => {
        if (prev[activeGroup.id]) return prev;
        const next = { ...prev, [activeGroup.id]: true };
        try {
          window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  }, [pathname, searchSection]);

  function toggleGroup(groupId: string) {
    setExpandedGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  const canViewOverview = isSuperAdmin || permissions.overview.view;
  const topGroups = ADMIN_SIDEBAR_GROUPS.filter((g) => !g.pinnedBottom);
  const pinnedGroups = ADMIN_SIDEBAR_GROUPS.filter((g) => g.pinnedBottom);

  const renderGroup = (group: AdminNavGroup) => {
    const visibleItems = group.items
      .filter(
        (item) =>
          item.isVisible(permissions, isSuperAdmin) &&
          isHrefAllowedInMode(item.href, workspaceMode)
      )
      .map((item) => {
        if (workspaceMode === "cpo" && item.href === ADMIN_RESEARCH_PATH) {
          return {
            ...item,
            label: "Product Development",
            href: `${ADMIN_RESEARCH_PATH}?tab=product_development`,
          };
        }
        return item;
      });
    if (visibleItems.length === 0) return null;

    const GroupIcon = group.icon;
    const isExpanded =
      workspaceMode !== "admin" ? true : Boolean(expandedGroups[group.id]);
    const hasActiveChild = visibleItems.some((item) =>
      isHrefActive(pathname, searchSection, item)
    );

    // Compact centered icon-only layout when desktop sidebar is collapsed (`w-20`)
    if (collapsed) {
      return (
        <div
          key={group.id}
          className="space-y-1.5 pt-2 border-t border-white/15 first:border-t-0 first:pt-0"
        >
          {visibleItems.map((item) => {
            const active = isHrefActive(pathname, searchSection, item);
            const Icon = item.icon;
            const isPendingOrders =
              item.href === ADMIN_ORDERS_PATH && pendingOrdersCount > 0;
            const displayBadge = isPendingOrders
              ? `${pendingOrdersCount} en attente`
              : item.badge;

            return (
              <Link
                key={`${item.href}-${item.label}`}
                href={item.href}
                onClick={onCloseMobileSidebar}
                onMouseEnter={(e) =>
                  showCollapsedTooltip(e, item.label, displayBadge)
                }
                onMouseLeave={hideCollapsedTooltip}
                aria-label={item.label}
                className={cn(
                  "relative mx-auto flex size-10 items-center justify-center rounded-xl transition-all duration-150",
                  active
                    ? "bg-[#F47B56] text-white shadow-sm shadow-black/20"
                    : "text-white/85 hover:bg-[#3D998A]/70 hover:text-white"
                )}
              >
                <Icon size={18} />
                {isPendingOrders ? (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#F67D56] text-white border border-[#2B7A6E] text-[9px] font-extrabold grid place-items-center">
                    {pendingOrdersCount > 99 ? "99+" : pendingOrdersCount}
                  </span>
                ) : item.badge ? (
                  <span
                    className={cn(
                      "absolute top-1 right-1 size-2 rounded-full ring-2 ring-[#2B7A6E]",
                      item.badgeTone === "orange"
                        ? "bg-[#F67D56]"
                        : item.badgeTone === "amber"
                        ? "bg-amber-400"
                        : "bg-emerald-300"
                    )}
                  />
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
          onClick={() => toggleGroup(group.id)}
          aria-expanded={isExpanded}
          className={cn(
            "flex w-full items-center justify-between rounded-xl px-3 py-2 text-[11px] font-extrabold uppercase tracking-wider transition-all duration-150 cursor-pointer",
            hasActiveChild && !isExpanded
              ? "bg-[#3D998A]/75 text-white"
              : "text-white/75 hover:bg-white/10 hover:text-white"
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
          className={cn(
            "grid transition-all duration-200 ease-out",
            isExpanded
              ? "grid-rows-[1fr] opacity-100"
              : "grid-rows-[0fr] opacity-0 pointer-events-none"
          )}
        >
          <div className="overflow-hidden">
            <div className="ms-2.5 ps-2.5 border-l border-white/15 space-y-0.5 py-0.5">
              {visibleItems.map((item) => {
                const active = isHrefActive(pathname, searchSection, item);
                const Icon = item.icon;
                const displayBadge =
                  item.href === ADMIN_ORDERS_PATH && pendingOrdersCount > 0
                    ? `${pendingOrdersCount} en attente`
                    : item.badge;

                return (
                  <Link
                    key={`${item.href}-${item.label}`}
                    href={item.href}
                    onClick={onCloseMobileSidebar}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-all duration-150",
                      active
                        ? "bg-[#F47B56] text-white shadow-sm shadow-black/15"
                        : "text-white/90 hover:bg-[#3D998A]/65 hover:text-white"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        size={16}
                        className={cn(
                          "shrink-0",
                          active ? "text-white" : "text-white/80"
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>

                    {displayBadge && (
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold",
                          active
                            ? "bg-white/25 text-white"
                            : item.badgeTone === "orange" ||
                              (item.href === ADMIN_ORDERS_PATH &&
                                pendingOrdersCount > 0)
                            ? "bg-[#F67D56] text-white border border-white/20"
                            : item.badgeTone === "amber"
                            ? "bg-amber-400 text-slate-950"
                            : "bg-[#3D998A] text-white border border-white/15"
                        )}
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
    <div className="relative flex h-full flex-col bg-[#2B7A6E] text-white">
      {/* Desktop Top-Right Edge Collapse / Expand Toggle Button */}
      {onToggleCollapse && (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={
            collapsed
              ? "Déployer le menu latéral (Ctrl+B)"
              : "Réduire le menu latéral (Ctrl+B)"
          }
          title={
            collapsed
              ? "Déployer le menu (Ctrl+B)"
              : "Réduire le menu (Ctrl+B)"
          }
          className="hidden lg:grid place-items-center absolute -right-3.5 top-5 z-40 size-7 rounded-full border border-white/30 bg-[#2B7A6E] text-white shadow-md hover:bg-[#F47B56] hover:border-white transition-all duration-200 cursor-pointer"
        >
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
      )}

      {/* Floating Fixed Tooltip on Hover when Collapsed */}
      {collapsed && hoveredTooltip && (
        <div
          role="tooltip"
          style={{ top: hoveredTooltip.top, left: hoveredTooltip.left }}
          className="fixed z-50 -translate-y-1/2 pointer-events-none hidden lg:flex items-center gap-2 rounded-xl bg-slate-900/95 text-white px-3 py-1.5 text-xs font-bold shadow-xl border border-white/15 whitespace-nowrap animate-in fade-in duration-100"
        >
          <span>{hoveredTooltip.label}</span>
          {hoveredTooltip.badge && (
            <span className="rounded-full bg-[#F47B56] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
              {hoveredTooltip.badge}
            </span>
          )}
        </div>
      )}

      <div
        className={cn(
          "flex h-full flex-col justify-between overflow-y-auto overflow-x-hidden transition-all duration-300",
          collapsed ? "p-2.5" : "p-4"
        )}
      >
        <div className="space-y-4">
          {/* Brand Header */}
          <div
            className={cn(
              "flex items-center pb-3.5 border-b border-white/15",
              collapsed ? "justify-center" : "justify-between"
            )}
          >
            <BrandLogo
              size={collapsed ? "sm" : "md"}
              variant="dark"
              href={ADMIN_BASE_PATH}
              showText={!collapsed}
              subtitle={collapsed ? undefined : "Admin Console"}
            />
            <button
              type="button"
              onClick={onCloseMobileSidebar}
              className="lg:hidden text-white/80 hover:text-white cursor-pointer"
              aria-label="Fermer le menu"
            >
              <X size={20} />
            </button>
          </div>

          {/* Compact Quick Command Search Bar Trigger */}
          {collapsed ? (
            <button
              type="button"
              onClick={() => {
                onCloseMobileSidebar();
                onOpenCommandPalette();
              }}
              onMouseEnter={(e) =>
                showCollapsedTooltip(e, "Recherche rapide", "Ctrl+K")
              }
              onMouseLeave={hideCollapsedTooltip}
              aria-label="Recherche rapide (Ctrl+K)"
              className="mx-auto flex size-10 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white/90 hover:bg-white/20 hover:text-white transition-colors cursor-pointer"
            >
              <Search size={17} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onCloseMobileSidebar();
                onOpenCommandPalette();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs text-white/85 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
              title="Recherche rapide (Ctrl+K)"
            >
              <span className="flex items-center gap-2">
                <Search size={14} className="opacity-80" />
                <span className="font-medium">Rechercher...</span>
              </span>
              <kbd className="rounded bg-black/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white/90 border border-white/15">
                ⌘K
              </kbd>
            </button>
          )}

          {/* Direct Overview Link */}
          {canViewOverview &&
            (collapsed ? (
              <Link
                href={ADMIN_BASE_PATH}
                onClick={onCloseMobileSidebar}
                onMouseEnter={(e) =>
                  showCollapsedTooltip(e, "Vue d'ensemble")
                }
                onMouseLeave={hideCollapsedTooltip}
                aria-label="Vue d'ensemble"
                className={cn(
                  "mx-auto flex size-10 items-center justify-center rounded-xl transition-all duration-150",
                  pathname === ADMIN_BASE_PATH
                    ? "bg-[#F47B56] text-white shadow-sm shadow-black/20"
                    : "text-white/90 hover:bg-[#3D998A]/65 hover:text-white"
                )}
              >
                <LayoutDashboard size={18} />
              </Link>
            ) : (
              <Link
                href={ADMIN_BASE_PATH}
                onClick={onCloseMobileSidebar}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold transition-all duration-150",
                  pathname === ADMIN_BASE_PATH
                    ? "bg-[#F47B56] text-white shadow-sm shadow-black/15"
                    : "text-white/95 hover:bg-[#3D998A]/65"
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
        <div className="pt-4 mt-4 border-t border-white/15 space-y-3">
          <div className={cn(collapsed ? "space-y-2" : "space-y-1.5")}>
            {pinnedGroups.map(renderGroup)}
          </div>

          <div className="pt-2 border-t border-white/10 space-y-1.5">
            {collapsed ? (
              <>
                <Link
                  href="/"
                  target="_blank"
                  onMouseEnter={(e) =>
                    showCollapsedTooltip(e, "Voir la boutique")
                  }
                  onMouseLeave={hideCollapsedTooltip}
                  aria-label="Voir la boutique"
                  className="mx-auto flex size-10 items-center justify-center rounded-xl text-white/90 hover:bg-[#3D998A]/65 hover:text-white transition-colors"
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
                  className="mx-auto flex size-10 items-center justify-center rounded-xl bg-[#F47B56]/20 text-white hover:bg-[#F47B56] transition-colors cursor-pointer disabled:opacity-60"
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
                <Link
                  href="/"
                  target="_blank"
                  className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-white/90 hover:bg-[#3D998A]/65 hover:text-white transition-colors"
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
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold bg-[#F47B56]/20 text-white hover:bg-[#F47B56] transition-colors cursor-pointer disabled:opacity-60"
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
    const groupItems: CommandPaletteAction[] = ADMIN_SIDEBAR_GROUPS.flatMap((grp) =>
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
          badge: item.badge,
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
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-20 px-4">
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-xs"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche rapide administration"
        className="relative z-10 w-full max-w-xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
          <Search size={16} className="text-muted-foreground shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Aller à une page, onglet ou outil (ex: Research, Design Hub, Pixels, COD)..."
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

        <div className="max-h-96 overflow-y-auto p-2 space-y-1">
          {allEntries.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              Aucun module ou onglet trouvé pour « {query} ».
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
                    "w-full flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-xs font-bold transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[#2A7B7B] text-white"
                      : "hover:bg-[#2A7B7B]/10 text-foreground"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      size={15}
                      className={cn("shrink-0", isSelected ? "text-white" : "opacity-75")}
                    />
                    <div className="truncate">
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
                  {entry.badge && (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0",
                        isSelected
                          ? "bg-white/20 text-white"
                          : "bg-[#2A7B7B]/15 text-[#2A7B7B]"
                      )}
                    >
                      {entry.badge}
                    </span>
                  )}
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
