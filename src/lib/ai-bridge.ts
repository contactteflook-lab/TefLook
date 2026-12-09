export const AI_BRIDGE_SCOPES = ["orders_cod", "products_margins", "traffic_analytics"] as const;
export type AiBridgeScope = (typeof AI_BRIDGE_SCOPES)[number];
export type AiBridgePermissions = Record<AiBridgeScope, boolean>;
