"use client";

import dynamic from "next/dynamic";
import { useState, type ComponentProps } from "react";

const CODCheckoutModal = dynamic(() => import("./CODCheckoutModal").then((mod) => mod.CODCheckoutModal), {
  ssr: false,
});

export function LazyCODCheckoutModal(props: ComponentProps<typeof CODCheckoutModal>) {
  const [hasOpened, setHasOpened] = useState(false);
  if (props.open && !hasOpened) setHasOpened(true);

  return props.open || hasOpened ? <CODCheckoutModal {...props} /> : null;
}
