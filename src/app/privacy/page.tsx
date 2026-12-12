import type { Metadata } from "next";
import { PrivacyPageView } from "@/components/privacy/PrivacyPageView";

export const metadata: Metadata = {
  title: "Politique de confidentialité — TefLook",
  description:
    "Découvrez comment TefLook utilise les données de commande, les messages WhatsApp et les cookies, et comment exercer vos droits.",
};

export default function PrivacyPage() {
  return <PrivacyPageView />;
}
