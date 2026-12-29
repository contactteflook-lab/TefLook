import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { AdminPwaInstallProvider } from "@/components/admin/AdminPwaInstallContext";
import AdminShell from "./AdminShell";
import "./admin-console.css";

export const metadata: Metadata = {
  title: "TefLook Admin",
  description: "Console de gestion de la boutique TefLook.",
  manifest: "/admin-manifest.json?v=2",
  icons: {
    icon: { url: "/admin-icon-192.png?v=2", sizes: "192x192", type: "image/png" },
    apple: { url: "/admin-icon-192.png?v=2", sizes: "192x192", type: "image/png" },
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "TefLook Admin",
  },
  other: { "apple-mobile-web-app-capable": "yes" },
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export const viewport: Viewport = {
  themeColor: "#1F514C",
  viewportFit: "cover",
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminPwaInstallProvider>
      <Suspense>
        <AdminShell>{children}</AdminShell>
      </Suspense>
    </AdminPwaInstallProvider>
  );
}
