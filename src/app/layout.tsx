import type { Metadata } from "next";
import {
  Bricolage_Grotesque,
  DM_Sans,
  Cairo,
  IBM_Plex_Sans_Arabic,
} from "next/font/google";
import "./globals.css";
import { FloatingStorefrontButtons } from "@/components/ui/FloatingStorefrontButtons";
import { CookieConsentProvider } from "@/lib/cookies";
import { ConsentScriptLoader } from "@/components/cookies/ConsentScriptLoader";
import { StorefrontTracker } from "@/components/analytics/StorefrontTracker";
import { TrackingScripts } from "@/components/analytics/TrackingScripts";
import { StorageResetter } from "@/components/system/StorageResetter";
import { getCachedTrackingPixelsData } from "@/lib/storefront-cache";
import { extractMetaTagsFromHtml } from "@/lib/tracking-pixels";
import { STOREFRONT_ORIGIN, STOREFRONT_SHARE_IMAGE } from "@/lib/storefront-seo";

const bricolageGrotesque = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-bricolage",
  display: "swap",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-dm-sans",
  display: "swap",
});

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["700", "800"],
  variable: "--font-cairo",
  display: "swap",
});

const ibmPlexSansArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-arabic",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(STOREFRONT_ORIGIN),
  title: "TefLook | Développement, Éveil & Protection de l'Enfant",
  description:
    "Maison TefLook, boutique marocaine d’outils et d’activités sans écran pour les 3–14 ans. Accompagnez votre enfant, structurez la routine et renforcez la confiance à chaque étape.",
  keywords: [
    "TefLook",
    "Protection Enfant",
    "Sécurité Domestique",
    "Jouets d'Éveil",
    "Montessori",
    "Connexion Parents-Enfants",
    "Jeux famille",
    "Artisanat Marocain",
  ],
  manifest: "/site.webmanifest?v=2",
  icons: {
    icon: [
      { url: "/favicon.ico?v=2", sizes: "any" },
      { url: "/favicon-16x16.png?v=2", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png?v=2", sizes: "32x32", type: "image/png" },
      { url: "/android-chrome-192x192.png?v=2", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.ico?v=2",
    apple: [{ url: "/apple-icon.png?v=2", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    title: "TefLook — Développement, Éveil & Protection de l'Enfant",
    description: "Des outils et activités sans écran pour les 3–14 ans, adaptés à chaque étape du développement.",
    siteName: "TefLook",
    locale: "fr_FR",
    type: "website",
    images: [STOREFRONT_SHARE_IMAGE],
  },
  twitter: { card: "summary_large_image", images: [STOREFRONT_SHARE_IMAGE] },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pixelsConfig = await getCachedTrackingPixelsData();
  const customMetaTags = extractMetaTagsFromHtml(
    pixelsConfig.custom_head_scripts || ""
  );

  return (
    <html
      lang="fr"
      className={`min-h-full scroll-smooth ${bricolageGrotesque.variable} ${dmSans.variable} ${cairo.variable} ${ibmPlexSansArabic.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link rel="icon" href="/favicon.ico?v=2" sizes="any" />
        {customMetaTags.map((m, idx) =>
          m.name ? (
            <meta key={`pixel-meta-${idx}`} name={m.name} content={m.content} />
          ) : m.property ? (
            <meta
              key={`pixel-meta-${idx}`}
              property={m.property}
              content={m.content}
            />
          ) : null
        )}
      </head>
      <body className="min-h-full flex flex-col bg-[#F7FAFA] text-[#1A3C34] antialiased selection:bg-[#F67D56] selection:text-white">
        <CookieConsentProvider>
          <StorageResetter />
          <StorefrontTracker />
          <TrackingScripts config={pixelsConfig} />
          {children}
          <FloatingStorefrontButtons />
          {/* Production-Ready Cookie Consent Banner & Preferences Modal */}
          <ConsentScriptLoader />
        </CookieConsentProvider>
      </body>
    </html>
  );
}
