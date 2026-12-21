import {
  ADMIN_AI_ACCESS_PATH,
  ADMIN_AI_EXPERTS_PATH,
  ADMIN_ANALYTICS_PATH,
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
  ADMIN_HUNTER_PATH,
  ADMIN_MARKET_LAB_PATH,
  ADMIN_RESEARCH_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_SECURITY_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_SHIPPING_PATH,
  ADMIN_TEAM_PATH,
  ADMIN_UPSELLS_PATH,
} from "./admin-config";

export type AdminRole = "admin" | "manager" | "viewer";
export type StaffRole = "manager" | "viewer";

export interface AdminPermissions {
  overview: { view: boolean };
  ai_experts: { view: boolean };
  orders: { view: boolean; edit: boolean; delete: boolean };
  checkout_builder: { view: boolean; edit: boolean };
  products: { view: boolean; edit: boolean; delete: boolean };
  categories: { view: boolean; edit: boolean; delete: boolean };
  reviews: { view: boolean; edit: boolean; delete: boolean };
  newsletter: { view: boolean; edit: boolean; delete: boolean };
  guides: { view: boolean; edit: boolean; delete: boolean };
  contact_messages: { view: boolean; edit: boolean; delete: boolean };
  whatsapp_support: { view: boolean; edit: boolean };
  instagram_preview: { view: boolean; edit: boolean; delete: boolean };
  team_management: { view: boolean; edit: boolean };
  funnel_analytics: { view: boolean; edit: boolean };
}

export type PermissionModuleKey = keyof AdminPermissions;

export const FULL_ADMIN_PERMISSIONS: AdminPermissions = {
  overview: { view: true },
  ai_experts: { view: true },
  orders: { view: true, edit: true, delete: true },
  checkout_builder: { view: true, edit: true },
  products: { view: true, edit: true, delete: true },
  categories: { view: true, edit: true, delete: true },
  reviews: { view: true, edit: true, delete: true },
  newsletter: { view: true, edit: true, delete: true },
  guides: { view: true, edit: true, delete: true },
  contact_messages: { view: true, edit: true, delete: true },
  whatsapp_support: { view: true, edit: true },
  instagram_preview: { view: true, edit: true, delete: true },
  team_management: { view: true, edit: true },
  funnel_analytics: { view: true, edit: true },
};

export const DEFAULT_MANAGER_PERMISSIONS: AdminPermissions = {
  overview: { view: true },
  ai_experts: { view: false },
  orders: { view: true, edit: true, delete: false },
  checkout_builder: { view: true, edit: false },
  products: { view: true, edit: true, delete: false },
  categories: { view: true, edit: true, delete: false },
  reviews: { view: true, edit: true, delete: false },
  newsletter: { view: true, edit: true, delete: false },
  guides: { view: true, edit: true, delete: false },
  contact_messages: { view: true, edit: true, delete: false },
  whatsapp_support: { view: true, edit: false },
  instagram_preview: { view: true, edit: true, delete: false },
  team_management: { view: false, edit: false },
  funnel_analytics: { view: true, edit: true },
};

export const DEFAULT_VIEWER_PERMISSIONS: AdminPermissions = {
  overview: { view: true },
  ai_experts: { view: false },
  orders: { view: true, edit: false, delete: false },
  checkout_builder: { view: true, edit: false },
  products: { view: true, edit: false, delete: false },
  categories: { view: true, edit: false, delete: false },
  reviews: { view: true, edit: false, delete: false },
  newsletter: { view: true, edit: false, delete: false },
  guides: { view: false, edit: false, delete: false },
  contact_messages: { view: true, edit: false, delete: false },
  whatsapp_support: { view: true, edit: false },
  instagram_preview: { view: true, edit: false, delete: false },
  team_management: { view: false, edit: false },
  funnel_analytics: { view: true, edit: false },
};

export function getPresetPermissions(role: StaffRole): AdminPermissions {
  const base =
    role === "manager"
      ? DEFAULT_MANAGER_PERMISSIONS
      : DEFAULT_VIEWER_PERMISSIONS;
  return JSON.parse(JSON.stringify(base)) as AdminPermissions;
}

export function normalizePermissions(
  raw: unknown,
  fallbackRole: AdminRole = "viewer"
): AdminPermissions {
  if (fallbackRole === "admin") {
    return JSON.parse(JSON.stringify(FULL_ADMIN_PERMISSIONS)) as AdminPermissions;
  }

  const base = getPresetPermissions(
    fallbackRole === "manager" ? "manager" : "viewer"
  );
  if (!raw || typeof raw !== "object") {
    return base;
  }

  const obj = raw as Record<string, unknown>;
  const pickBool = (
    mod: string,
    key: string,
    defaultVal: boolean,
    legacyMod?: string
  ): boolean => {
    const modObj = obj[mod];
    if (modObj && typeof modObj === "object") {
      const val = (modObj as Record<string, unknown>)[key];
      if (typeof val === "boolean") return val;
    }
    if (legacyMod) {
      const legObj = obj[legacyMod];
      if (legObj && typeof legObj === "object") {
        const val = (legObj as Record<string, unknown>)[key];
        if (typeof val === "boolean") return val;
      }
    }
    return defaultVal;
  };

  return {
    overview: {
      view: pickBool("overview", "view", base.overview.view),
    },
    ai_experts: {
      view: pickBool("ai_experts", "view", base.ai_experts.view),
    },
    orders: {
      view: pickBool("orders", "view", base.orders.view),
      edit: pickBool("orders", "edit", base.orders.edit),
      delete: pickBool("orders", "delete", base.orders.delete),
    },
    checkout_builder: {
      view: pickBool("checkout_builder", "view", base.checkout_builder.view),
      edit: pickBool("checkout_builder", "edit", base.checkout_builder.edit),
    },
    products: {
      view: pickBool("products", "view", base.products.view),
      edit: pickBool("products", "edit", base.products.edit),
      delete: pickBool("products", "delete", base.products.delete),
    },
    categories: {
      view: pickBool("categories", "view", base.categories.view),
      edit: pickBool("categories", "edit", base.categories.edit),
      delete: pickBool("categories", "delete", base.categories.delete),
    },
    reviews: {
      view: pickBool("reviews", "view", base.reviews.view),
      edit: pickBool("reviews", "edit", base.reviews.edit),
      delete: pickBool("reviews", "delete", base.reviews.delete),
    },
    newsletter: {
      view: pickBool("newsletter", "view", base.newsletter.view, "messages"),
      edit: pickBool("newsletter", "edit", base.newsletter.edit, "messages"),
      delete: pickBool("newsletter", "delete", base.newsletter.delete, "messages"),
    },
    guides: {
      view: pickBool("guides", "view", base.guides.view),
      edit: pickBool("guides", "edit", base.guides.edit),
      delete: pickBool("guides", "delete", base.guides.delete),
    },
    contact_messages: {
      view: pickBool(
        "contact_messages",
        "view",
        base.contact_messages.view,
        "messages"
      ),
      edit: pickBool("contact_messages", "edit", base.contact_messages.edit),
      delete: pickBool(
        "contact_messages",
        "delete",
        base.contact_messages.delete,
        "messages"
      ),
    },
    whatsapp_support: {
      view: pickBool("whatsapp_support", "view", base.whatsapp_support.view),
      edit: pickBool("whatsapp_support", "edit", base.whatsapp_support.edit),
    },
    instagram_preview: {
      view: pickBool("instagram_preview", "view", base.instagram_preview.view),
      edit: pickBool("instagram_preview", "edit", base.instagram_preview.edit),
      delete: pickBool("instagram_preview", "delete", base.instagram_preview.delete),
    },
    team_management: {
      view: pickBool("team_management", "view", base.team_management.view),
      edit: pickBool("team_management", "edit", base.team_management.edit),
    },
    funnel_analytics: {
      view: pickBool("funnel_analytics", "view", base.funnel_analytics.view),
      edit: pickBool("funnel_analytics", "edit", base.funnel_analytics.edit),
    },
  };
}

export function canAccessAdminPath(
  pathname: string,
  permissions: AdminPermissions,
  isSuperAdmin: boolean
): boolean {
  if (isSuperAdmin) return true;
  if (pathname === ADMIN_AI_ACCESS_PATH) return false;
  if (pathname === ADMIN_AI_EXPERTS_PATH || pathname.startsWith(`${ADMIN_AI_EXPERTS_PATH}/`)) {
    return permissions.ai_experts.view;
  }

  if (pathname === ADMIN_BASE_PATH) {
    return permissions.overview.view;
  }
  if (pathname.startsWith(ADMIN_ORDERS_PATH) || pathname === ADMIN_CLIENTS_PATH) {
    return permissions.orders.view;
  }
  if (pathname === ADMIN_WHATSAPP_INBOX_PATH) return permissions.whatsapp_support.view;
  if (pathname.startsWith(ADMIN_CHECKOUT_FIELDS_PATH)) {
    return permissions.checkout_builder.view;
  }
  if (pathname.startsWith(ADMIN_PRODUCTS_PATH)) {
    return permissions.products.view;
  }
  if (pathname.startsWith(ADMIN_CATEGORIES_PATH)) {
    return permissions.categories.view;
  }
  if (pathname.startsWith(ADMIN_REVIEWS_PATH)) {
    return permissions.reviews.view;
  }
  if (pathname.startsWith(ADMIN_NEWSLETTER_PATH)) {
    return permissions.newsletter.view;
  }
  if (pathname === ADMIN_GUIDES_PATH || pathname.startsWith(`${ADMIN_GUIDES_PATH}/`)) {
    return permissions.guides.view;
  }
  if (pathname.startsWith(ADMIN_CONTACT_MESSAGES_PATH)) {
    return permissions.contact_messages.view;
  }
  if (pathname === ADMIN_SECURITY_PATH || pathname.startsWith(`${ADMIN_SECURITY_PATH}/`)) {
    return false;
  }
  if (pathname.startsWith(ADMIN_SETTINGS_PATH)) {
    return permissions.whatsapp_support.view;
  }
  if (pathname.startsWith(ADMIN_INSTAGRAM_PREVIEW_PATH)) {
    return permissions.instagram_preview.view;
  }
  if (pathname.startsWith(ADMIN_FAQS_PATH)) {
    return permissions.products.view || permissions.overview.view;
  }
  if (pathname.startsWith(ADMIN_COUPONS_PATH)) {
    return permissions.orders.view || permissions.overview.view;
  }
  if (pathname.startsWith(ADMIN_FINANCE_PATH)) {
    return permissions.funnel_analytics.view || permissions.orders.view;
  }
  if (pathname.startsWith(ADMIN_SHIPPING_PATH)) {
    return permissions.whatsapp_support.view || permissions.orders.view;
  }
  if (pathname.startsWith(ADMIN_UPSELLS_PATH)) {
    return permissions.products.view || permissions.orders.view || permissions.overview.view;
  }
  if (pathname.startsWith(ADMIN_PIXELS_PATH)) {
    return (
      permissions.funnel_analytics.view ||
      permissions.whatsapp_support.view ||
      permissions.orders.view ||
      permissions.overview.view
    );
  }
  if (
    pathname.startsWith(ADMIN_RESEARCH_PATH) ||
    pathname === ADMIN_MARKET_LAB_PATH ||
    pathname.startsWith(ADMIN_HUNTER_PATH) ||
    pathname.startsWith(ADMIN_DESIGN_HUB_PATH) ||
    pathname === ADMIN_CUSTOMER_PERSONA_PATH
  ) {
    return (
      permissions.products.view ||
      permissions.categories.view ||
      permissions.overview.view
    );
  }
  if (pathname.startsWith(ADMIN_TEAM_PATH)) {
    return permissions.team_management.view;
  }
  if (pathname.startsWith(ADMIN_DATA_BACKUP_PATH)) {
    return (
      permissions.orders.view ||
      permissions.products.view ||
      permissions.team_management.view ||
      permissions.overview.view
    );
  }
  if (
    pathname.startsWith(ADMIN_FUNNEL_ANALYTICS_PATH) ||
    pathname.startsWith(ADMIN_ANALYTICS_PATH)
  ) {
    return permissions.funnel_analytics.view;
  }

  return permissions.overview.view;
}

export function canEditCustomerPersonas(permissions: AdminPermissions, isSuperAdmin: boolean) {
  return isSuperAdmin || permissions.products.edit || permissions.categories.edit;
}

export function getFirstPermittedAdminPath(
  permissions: AdminPermissions,
  isSuperAdmin: boolean
): string {
  if (isSuperAdmin || permissions.overview.view) return ADMIN_BASE_PATH;
  if (permissions.orders.view) return ADMIN_ORDERS_PATH;
  if (permissions.checkout_builder.view) return ADMIN_CHECKOUT_FIELDS_PATH;
  if (permissions.products.view) return ADMIN_PRODUCTS_PATH;
  if (permissions.categories.view) return ADMIN_CATEGORIES_PATH;
  if (permissions.reviews.view) return ADMIN_REVIEWS_PATH;
  if (permissions.newsletter.view) return ADMIN_NEWSLETTER_PATH;
  if (permissions.guides.view) return ADMIN_GUIDES_PATH;
  if (permissions.contact_messages.view) return ADMIN_CONTACT_MESSAGES_PATH;
  if (permissions.whatsapp_support.view) return ADMIN_WHATSAPP_INBOX_PATH;
  if (permissions.instagram_preview.view) return ADMIN_INSTAGRAM_PREVIEW_PATH;
  if (permissions.team_management.view) return ADMIN_TEAM_PATH;
  if (permissions.funnel_analytics.view) return ADMIN_FUNNEL_ANALYTICS_PATH;
  if (permissions.ai_experts.view) return ADMIN_AI_EXPERTS_PATH;
  return ADMIN_BASE_PATH;
}
