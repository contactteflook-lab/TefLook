"use client";

import { useEffect, useState } from "react";
import { BackToTopButton } from "@/components/ui/BackToTopButton";
import { WhatsAppButton } from "@/components/whatsapp/WhatsAppButton";

const SCROLL_DEADZONE = 10;
const BACK_TO_TOP_THRESHOLD = 280;
const WHATSAPP_TOP_THRESHOLD = 120;

export function FloatingStorefrontButtons() {
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [showWhatsApp, setShowWhatsApp] = useState(true);

  useEffect(() => {
    let frameId: number | null = null;
    let direction: "up" | "down" | null = null;
    let directionAnchorY = Math.max(0, window.scrollY);

    const updateVisibility = () => {
      frameId = null;
      const scrollY = Math.max(0, window.scrollY);

      if (scrollY === 0) {
        direction = null;
        directionAnchorY = 0;
      } else {
        const delta = scrollY - directionAnchorY;

        if (delta >= SCROLL_DEADZONE) {
          direction = "down";
        } else if (delta <= -SCROLL_DEADZONE) {
          direction = "up";
        }

        // Track the furthest point in the current direction before measuring a reversal.
        if ((direction === "down" && delta > 0) || (direction === "up" && delta < 0)) {
          directionAnchorY = scrollY;
        }
      }

      setShowBackToTop(direction === "up" && scrollY > BACK_TO_TOP_THRESHOLD);
      setShowWhatsApp(
        direction === "up" || (direction === null && directionAnchorY <= WHATSAPP_TOP_THRESHOLD)
      );
    };

    const handleScroll = () => {
      if (frameId === null) {
        frameId = window.requestAnimationFrame(updateVisibility);
      }
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, []);

  return (
    <>
      <WhatsAppButton isVisible={showWhatsApp} />
      <BackToTopButton isVisible={showBackToTop} />
    </>
  );
}
