import {
  ADMIN_BASE_PATH,
  ADMIN_CATEGORIES_PATH,
  ADMIN_CHECKOUT_FIELDS_PATH,
  ADMIN_CONTACT_MESSAGES_PATH,
  ADMIN_FUNNEL_ANALYTICS_PATH,
  ADMIN_NEWSLETTER_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_TEAM_PATH,
} from "./admin-config";

export type AdminRole = "admin" | "manager" | "viewer";
export type StaffRole = "manager" | "viewer";

export interface AdminPermissions {
  overview: { view: boolean };
  orders: { view: boolean; edit: boolean; delete: boolean };
  products: { view: boolean; edit: boolean; delete: boolean };
  funnel_analytics: { view: boolean };
  reviews: { view: boolean; edit: boolean; delete: boolean };
  messages: { view: boolean; delete: boolean };
  team_management: { view: boolean; edit: boolean };
}

export type PermissionModuleKey = keyof AdminPermissions;

export const FULL_ADMIN_PERMISSIONS: AdminPermissions = {
  overview: { view: true },
  orders: { view: true, edit: true, delete: true },
  products: { view: true, edit: true, delete: true },
  funnel_analytics: { view: true },
  reviews: { view: true, edit: true, delete: true },
  messages: { view: true, delete: true },
  team_management: { view: true, edit: true },
};

export const DEFAULT_MANAGER_PERMISSIONS: AdminPermissions = {
  overview: { view: true },
  orders: { view: true, edit: true, delete: false },
  products: { view: true, edit: true, delete: false },
  funnel_analytics: { view: true },
  reviews: { view: true, edit: true, delete: false },
  messages: { view: true, delete: false },
  team_management: { view: false, edit: false },
};

export const DEFAULT_VIEWER_PERMISSIONS: AdminPermissions = {
  overview: { view: true },
  orders: { view: true, edit: false, delete: false },
  products: { view: true, edit: false, delete: false },
  funnel_analytics: { view: true },
  reviews: { view: true, edit: false, delete: false },
  messages: { view: true, delete: false },
  team_management: { view: false, edit: false },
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
    defaultVal: boolean
  ): boolean => {
    const modObj = obj[mod];
    if (modObj && typeof modObj === "object") {
      const val = (modObj as Record<string, unknown>)[key];
      if (typeof val === "boolean") return val;
    }
    return defaultVal;
  };

  return {
    overview: {
      view: pickBool("overview", "view", base.overview.view),
    },
    orders: {
      view: pickBool("orders", "view", base.orders.view),
      edit: pickBool("orders", "edit", base.orders.edit),
      delete: pickBool("orders", "delete", base.orders.delete),
    },
    products: {
      view: pickBool("products", "view", base.products.view),
      edit: pickBool("products", "edit", base.products.edit),
      delete: pickBool("products", "delete", base.products.delete),
    },
    funnel_analytics: {
      view: pickBool("funnel_analytics", "view", base.funnel_analytics.view),
    },
    reviews: {
      view: pickBool("reviews", "view", base.reviews.view),
      edit: pickBool("reviews", "edit", base.reviews.edit),
      delete: pickBool("reviews", "delete", base.reviews.delete),
    },
    messages: {
      view: pickBool("messages", "view", base.messages.view),
      delete: pickBool("messages", "delete", base.messages.delete),
    },
    team_management: {
      view: pickBool("team_management", "view", base.team_management.view),
      edit: pickBool("team_management", "edit", base.team_management.edit),
    },
  };
}

export function canAccessAdminPath(
  pathname: string,
  permissions: AdminPermissions,
  isSuperAdmin: boolean
): boolean {
  if (isSuperAdmin) return true;

  if (pathname === ADMIN_BASE_PATH) {
    return permissions.overview.view;
  }
  if (pathname.startsWith(ADMIN_ORDERS_PATH)) {
    return permissions.orders.view;
  }
  if (pathname.startsWith(ADMIN_CHECKOUT_FIELDS_PATH)) {
    return permissions.orders.view;
  }
  if (
    pathname.startsWith(ADMIN_PRODUCTS_PATH) ||
    pathname.startsWith(ADMIN_CATEGORIES_PATH)
  ) {
    return permissions.products.view;
  }
  if (pathname.startsWith(ADMIN_REVIEWS_PATH)) {
    return permissions.reviews.view;
  }
  if (
    pathname.startsWith(ADMIN_NEWSLETTER_PATH) ||
    pathname.startsWith(ADMIN_CONTACT_MESSAGES_PATH)
  ) {
    return permissions.messages.view;
  }
  if (pathname.startsWith(ADMIN_FUNNEL_ANALYTICS_PATH) || pathname === `${ADMIN_BASE_PATH}/analytics`) {
    return permissions.funnel_analytics.view;
  }
  if (pathname.startsWith(ADMIN_TEAM_PATH)) {
    return permissions.team_management.view;
  }
  if (pathname.startsWith(ADMIN_SETTINGS_PATH)) {
    return permissions.overview.view || permissions.team_management.view;
  }

  return permissions.overview.view;
}

export function getFirstPermittedAdminPath(
  permissions: AdminPermissions,
  isSuperAdmin: boolean
): string {
  if (isSuperAdmin || permissions.overview.view) return ADMIN_BASE_PATH;
  if (permissions.orders.view) return ADMIN_ORDERS_PATH;
  if (permissions.products.view) return ADMIN_PRODUCTS_PATH;
  if (permissions.funnel_analytics.view) return ADMIN_FUNNEL_ANALYTICS_PATH;
  if (permissions.reviews.view) return ADMIN_REVIEWS_PATH;
  if (permissions.messages.view) return ADMIN_CONTACT_MESSAGES_PATH;
  if (permissions.team_management.view) return ADMIN_TEAM_PATH;
  return ADMIN_BASE_PATH;
}
