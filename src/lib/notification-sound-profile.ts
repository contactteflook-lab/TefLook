export const notificationSoundProfiles = {
  order: {
    file: "order-cha-ching.wav",
    androidResource: "order_cha_ching",
    androidChannel: "teflook_admin_orders_v1",
    volume: 0.65,
    cooldownMs: 1_000,
  },
  default: {
    file: "notification-soft.wav",
    androidResource: "notification_soft",
    androidChannel: "teflook_admin_alerts_v1",
    volume: 0.28,
    cooldownMs: 1_500,
  },
} as const;

export type NotificationSound =
  | { soundProfile: "order"; orderId: string }
  | { soundProfile: "default"; notificationId?: string };
