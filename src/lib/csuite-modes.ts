import {
  ADMIN_AI_ACCESS_PATH,
  ADMIN_AI_EXPERTS_PATH,
  ADMIN_BASE_PATH,
  ADMIN_CATEGORIES_PATH,
  ADMIN_CLIENTS_PATH,
  ADMIN_CHECKOUT_FIELDS_PATH,
  ADMIN_CONTACT_MESSAGES_PATH,
  ADMIN_COUPONS_PATH,
  ADMIN_CUSTOMER_PERSONA_PATH,
  ADMIN_DATA_BACKUP_PATH,
  ADMIN_DESIGN_HUB_PATH,
  ADMIN_FAQS_PATH,
  ADMIN_FINANCE_PATH,
  ADMIN_FUNNEL_ANALYTICS_PATH,
  ADMIN_GUIDES_PATH,
  ADMIN_INSTAGRAM_PREVIEW_PATH,
  ADMIN_NEWSLETTER_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_WHATSAPP_INBOX_PATH,
  ADMIN_PIXELS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_BUNDLES_PATH,
  ADMIN_HUNTER_PATH,
  ADMIN_RESEARCH_PATH,
  ADMIN_MARKET_LAB_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_WHATSAPP_SETTINGS_HREF,
  ADMIN_SHIPPING_PATH,
  ADMIN_TEAM_PATH,
  ADMIN_UPSELLS_PATH,
} from "./admin-config";
import type { AdminPermissions } from "./admin-rbac";

export type WorkspaceMode =
  | "admin"
  | "ceo"
  | "cpo"
  | "cmo"
  | "coo"
  | "cfo"
  | "cto";

export const WORKSPACE_MODE_STORAGE_KEY = "teflook_workspace_mode";

export interface WorkspaceModeDefinition {
  id: WorkspaceMode;
  badge: string;
  shortLabel: string;
  label: string;
  description: string;
  pillColorClass: string;
  allowedHrefs: string[];
}

export const WORKSPACE_MODES: WorkspaceModeDefinition[] = [
  {
    id: "admin",
    badge: "ADMIN",
    shortLabel: "Admin (Tout)",
    label: "Admin (Tout)",
    description: "Accès complet sans filtre à tous les modules autorisés",
    pillColorClass: "bg-[#1A3C34] text-white border-[#1A3C34]",
    allowedHrefs: [], // Unrestricted
  },
  {
    id: "ceo",
    badge: "CEO",
    shortLabel: "CEO",
    label: "CEO (Vision & Stratégie)",
    description: "Vue globale, Finance, Analytics, Clients, Market Research & Équipe",
    pillColorClass: "bg-amber-500 text-slate-950 border-amber-600/30",
    allowedHrefs: [
      ADMIN_BASE_PATH,
      ADMIN_FINANCE_PATH,
      ADMIN_CLIENTS_PATH,
      ADMIN_FUNNEL_ANALYTICS_PATH,
      ADMIN_HUNTER_PATH,
      ADMIN_RESEARCH_PATH,
      ADMIN_MARKET_LAB_PATH,
      ADMIN_CUSTOMER_PERSONA_PATH,
      ADMIN_TEAM_PATH,
      ADMIN_AI_ACCESS_PATH,
    ],
  },
  {
    id: "cpo",
    badge: "CPO",
    shortLabel: "CPO",
    label: "CPO (Produit & Design)",
    description: "Catalogue, Catégories, R&D & Design Hub",
    pillColorClass: "bg-teal-600 text-white border-teal-700/30",
    allowedHrefs: [
      ADMIN_BASE_PATH,
      ADMIN_PRODUCTS_PATH,
      ADMIN_CATEGORIES_PATH,
      ADMIN_HUNTER_PATH,
      ADMIN_RESEARCH_PATH,
      ADMIN_MARKET_LAB_PATH,
      ADMIN_DESIGN_HUB_PATH,
      ADMIN_CUSTOMER_PERSONA_PATH,
    ],
  },
  {
    id: "cmo",
    badge: "CMO",
    shortLabel: "CMO",
    label: "CMO (Marketing & Growth)",
    description:
      "Upsells, Promos, Pixels, Newsletter, Social Media, Clients, Analytics & Research",
    pillColorClass: "bg-[#F47B56] text-white border-[#F47B56]",
    allowedHrefs: [
      ADMIN_BASE_PATH,
      ADMIN_UPSELLS_PATH,
      ADMIN_CLIENTS_PATH,
      ADMIN_COUPONS_PATH,
      ADMIN_PIXELS_PATH,
      ADMIN_NEWSLETTER_PATH,
      ADMIN_GUIDES_PATH,
      ADMIN_INSTAGRAM_PREVIEW_PATH,
      ADMIN_FUNNEL_ANALYTICS_PATH,
      ADMIN_HUNTER_PATH,
      ADMIN_RESEARCH_PATH,
      ADMIN_MARKET_LAB_PATH,
      ADMIN_CUSTOMER_PERSONA_PATH,
    ],
  },
  {
    id: "coo",
    badge: "COO",
    shortLabel: "COO",
    label: "COO (Opérations & Client)",
    description:
      "Commandes COD, Clients, Livraison, Stock Produits, Avis, Contact, FAQs & WhatsApp",
    pillColorClass: "bg-blue-600 text-white border-blue-700/30",
    allowedHrefs: [
      ADMIN_BASE_PATH,
      ADMIN_ORDERS_PATH,
      ADMIN_CLIENTS_PATH,
      ADMIN_SHIPPING_PATH,
      ADMIN_PRODUCTS_PATH,
      ADMIN_REVIEWS_PATH,
      ADMIN_CONTACT_MESSAGES_PATH,
      ADMIN_FAQS_PATH,
      ADMIN_WHATSAPP_INBOX_PATH,
      ADMIN_WHATSAPP_SETTINGS_HREF,
    ],
  },
  {
    id: "cfo",
    badge: "CFO",
    shortLabel: "CFO",
    label: "CFO (Finance & Cashflow)",
    description:
      "Finance & Bénéfice Net, Analytics, Commandes COD & Exports CSV",
    pillColorClass: "bg-emerald-600 text-white border-emerald-700/30",
    allowedHrefs: [
      ADMIN_BASE_PATH,
      ADMIN_FINANCE_PATH,
      ADMIN_FUNNEL_ANALYTICS_PATH,
      ADMIN_ORDERS_PATH,
      ADMIN_DATA_BACKUP_PATH,
    ],
  },
  {
    id: "cto",
    badge: "CTO",
    shortLabel: "CTO",
    label: "CTO (Tech & Système)",
    description:
      "Checkout Builder, Pixels, Import/Export & Backup, RBAC & Paramètres",
    pillColorClass: "bg-violet-600 text-white border-violet-700/30",
    allowedHrefs: [
      ADMIN_BASE_PATH,
      ADMIN_CHECKOUT_FIELDS_PATH,
      ADMIN_PIXELS_PATH,
      ADMIN_DATA_BACKUP_PATH,
      ADMIN_TEAM_PATH,
      ADMIN_SETTINGS_PATH,
      ADMIN_SHIPPING_PATH,
      ADMIN_WHATSAPP_SETTINGS_HREF,
      ADMIN_AI_ACCESS_PATH,
    ],
  },
];

export function isValidWorkspaceMode(val: unknown): val is WorkspaceMode {
  return (
    val === "admin" ||
    val === "ceo" ||
    val === "cpo" ||
    val === "cmo" ||
    val === "coo" ||
    val === "cfo" ||
    val === "cto"
  );
}

export function getWorkspaceModeDefinition(
  mode: WorkspaceMode
): WorkspaceModeDefinition {
  return (
    WORKSPACE_MODES.find((m) => m.id === mode) ?? WORKSPACE_MODES[0]
  );
}

function stripQueryString(href: string): string {
  const idx = href.indexOf("?");
  return idx >= 0 ? href.slice(0, idx) : href;
}

/**
 * Checks whether a sidebar navigation link or command palette action matches the active C-Suite mode.
 */
export function isHrefAllowedInMode(
  href: string,
  mode: WorkspaceMode
): boolean {
  if (mode === "admin" || href === ADMIN_AI_EXPERTS_PATH) return true;
  const def = getWorkspaceModeDefinition(mode);

  // Special case: WhatsApp Support link vs General Settings link
  if (href === ADMIN_WHATSAPP_SETTINGS_HREF) {
    return def.allowedHrefs.includes(ADMIN_WHATSAPP_SETTINGS_HREF);
  }
  if (href === ADMIN_SETTINGS_PATH) {
    return def.allowedHrefs.includes(ADMIN_SETTINGS_PATH);
  }

  const baseHref = href === ADMIN_BUNDLES_PATH ? ADMIN_PRODUCTS_PATH : stripQueryString(href);
  return def.allowedHrefs.some((allowed) => stripQueryString(allowed) === baseHref);
}

/**
 * Checks whether the current active pathname + query section is included in the selected C-Suite mode.
 */
export function isPathnameAllowedInMode(
  pathname: string,
  mode: WorkspaceMode,
  searchSection?: string | null
): boolean {
  if (mode === "admin") return true;
  if (pathname === ADMIN_BASE_PATH || pathname === ADMIN_AI_EXPERTS_PATH) return true;

  const def = getWorkspaceModeDefinition(mode);

  if (pathname === ADMIN_SETTINGS_PATH) {
    if (searchSection === "whatsapp") {
      return def.allowedHrefs.includes(ADMIN_WHATSAPP_SETTINGS_HREF);
    }
    return def.allowedHrefs.includes(ADMIN_SETTINGS_PATH);
  }

  return def.allowedHrefs.some((allowed) => {
    const baseAllowed = stripQueryString(allowed);
    if (baseAllowed === ADMIN_BASE_PATH || baseAllowed === ADMIN_SETTINGS_PATH) {
      return false;
    }
    return pathname === baseAllowed || pathname.startsWith(`${baseAllowed}/`);
  });
}

/**
 * Resolves the landing route when switching into a C-Suite mode whose sidebar excludes the current page.
 */
export function getLandingPathForMode(
  mode: WorkspaceMode,
  permissions: AdminPermissions,
  isSuperAdmin: boolean
): string {
  if (isSuperAdmin || permissions.overview.view) {
    return ADMIN_BASE_PATH;
  }

  const def = getWorkspaceModeDefinition(mode);
  const routePermMap: Array<{ path: string; ok: boolean }> = [
    { path: ADMIN_FINANCE_PATH, ok: permissions.funnel_analytics.view || permissions.orders.view },
    { path: ADMIN_FUNNEL_ANALYTICS_PATH, ok: permissions.funnel_analytics.view },
    { path: ADMIN_ORDERS_PATH, ok: permissions.orders.view },
    { path: ADMIN_CLIENTS_PATH, ok: permissions.orders.view },
    { path: ADMIN_WHATSAPP_INBOX_PATH, ok: permissions.whatsapp_support.view },
    { path: ADMIN_PRODUCTS_PATH, ok: permissions.products.view },
    { path: ADMIN_CATEGORIES_PATH, ok: permissions.categories.view },
    { path: ADMIN_CHECKOUT_FIELDS_PATH, ok: permissions.checkout_builder.view },
    { path: ADMIN_REVIEWS_PATH, ok: permissions.reviews.view },
    { path: ADMIN_NEWSLETTER_PATH, ok: permissions.newsletter.view },
    { path: ADMIN_CONTACT_MESSAGES_PATH, ok: permissions.contact_messages.view },
    { path: ADMIN_INSTAGRAM_PREVIEW_PATH, ok: permissions.instagram_preview.view },
    { path: ADMIN_SETTINGS_PATH, ok: permissions.whatsapp_support.view },
    { path: ADMIN_TEAM_PATH, ok: permissions.team_management.view },
    { path: ADMIN_HUNTER_PATH, ok: permissions.products.view || permissions.categories.view },
    { path: ADMIN_RESEARCH_PATH, ok: permissions.products.view || permissions.categories.view },
    { path: ADMIN_DESIGN_HUB_PATH, ok: permissions.products.view || permissions.categories.view },
  ];

  for (const href of def.allowedHrefs) {
    const base = stripQueryString(href);
    const matched = routePermMap.find((r) => r.path === base);
    if (matched?.ok) return href;
  }

  if (permissions.ai_experts.view) return ADMIN_AI_EXPERTS_PATH;
  return ADMIN_BASE_PATH;
}
