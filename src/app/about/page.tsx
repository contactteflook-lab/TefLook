import type { Metadata } from "next";
import { AboutPageView } from "@/components/about/AboutPageView";

export const metadata: Metadata = {
  title: "À propos de TefLook — Grandir, ensemble",
  description:
    "Découvrez les six piliers TefLook et nos outils sans écran pour accompagner les enfants et jeunes adolescents de 3–14 ans à chaque étape.",
};

export default function AboutPage() {
  return <AboutPageView />;
}
