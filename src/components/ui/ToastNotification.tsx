"use client";

import React from "react";
import { CartNoticeToast } from "@/components/cart/CartNoticeToast";
import { useCart } from "@/context/CartContext";

export function ToastNotification() {
  const { notification, notificationKey, dismissNotification } = useCart();

  return (
    <CartNoticeToast
      notice={notification ?? ""}
      triggerKey={notificationKey}
      onDismiss={dismissNotification}
    />
  );
}
