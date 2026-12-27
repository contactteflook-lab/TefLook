"use client";

import type React from "react";
import {
  Activity,
  BookOpen,
  Camera,
  ClipboardList,
  Crosshair,
  Database,
  FlaskConical,
  FolderTree,
  HelpCircle,
  Inbox,
  Lightbulb,
  Mail,
  MessageCircle,
  MessageSquare,
  Package,
  Palette,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import {
  ADMIN_AI_ACCESS_PATH,
  ADMIN_AI_EXPERTS_PATH,
  ADMIN_CATEGORIES_PATH,
  ADMIN_CLIENTS_PATH,
  ADMIN_CHECKOUT_FIELDS_PATH,
  ADMIN_CONTACT_MESSAGES_PATH,
  ADMIN_COUPONS_PATH,
  ADMIN_CUSTOMER_PERSONA_PATH,
  ADMIN_DATA_BACKUP_PATH,
  ADMIN_DESIGN_HUB_PATH,
  ADMIN_FAQS_PATH,
  ADMIN_FINANCE_PATH,
  ADMIN_FUNNEL_ANALYTICS_PATH,
  ADMIN_KPIS_ANALYTICS_PATH,
  ADMIN_GUIDES_PATH,
  ADMIN_INSTAGRAM_PREVIEW_PATH,
  ADMIN_NEWSLETTER_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_WHATSAPP_INBOX_PATH,
  ADMIN_WHATSAPP_SETTINGS_HREF,
  ADMIN_PIXELS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_BUNDLES_PATH,
  ADMIN_HUNTER_PATH,
  ADMIN_MARKET_LAB_PATH,
  ADMIN_RESEARCH_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_SETTINGS_PATH,
  ADMIN_SHIPPING_PATH,
  ADMIN_TEAM_PATH,
  ADMIN_UPSELLS_PATH,
} from "@/lib/admin-config";
import { canAccessAdminPath, type AdminPermissions } from "@/lib/admin-rbac";

export interface AdminNavChildItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  keywords?: string;
  isVisible: (permissions: AdminPermissions, isSuperAdmin: boolean) => boolean;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  pinnedBottom?: boolean;
  items: AdminNavChildItem[];
}

export const ADMIN_SIDEBAR_GROUPS: AdminNavGroup[] = [
  {
    id: "sales",
    label: "Ventes & Catalogue",
    icon: ShoppingBag,
    items: [
      {
        label: "Commandes COD",
        href: ADMIN_ORDERS_PATH,
        icon: Truck,
        keywords: "orders commandes livraison pending cod clients",
        isVisible: (p, sa) => sa || p.orders.view,
      },
      {
        label: "Produits",
        href: ADMIN_PRODUCTS_PATH,
        icon: Package,
        keywords: "products catalogue kits stock cogs storage",
        isVisible: (p, sa) => sa || p.products.view,
      },
      {
        label: "Bundles",
        href: ADMIN_BUNDLES_PATH,
        icon: Package,
        keywords: "bundles lots offres packs remise",
        isVisible: (p, sa) => sa || p.products.view,
      },
      {
        label: "Collections (6 Piliers)",
        href: ADMIN_CATEGORIES_PATH,
        icon: FolderTree,
        keywords: "categories piliers collections",
        isVisible: (p, sa) => sa || p.categories.view,
      },
    ],
  },
  {
    id: "growth",
    label: "Croissance & Marketing",
    icon: Sparkles,
    items: [
      {
        label: "Upsell & Cross-sell",
        href: ADMIN_UPSELLS_PATH,
        icon: Sparkles,
        keywords: "upsell cross-sell panier moyen aov",
        isVisible: (p, sa) => sa || p.products.view || p.orders.view,
      },
      {
        label: "Promos & offres",
        href: ADMIN_COUPONS_PATH,
        icon: Tag,
        keywords: "coupons promo reduction remise",
        isVisible: (p, sa) => sa || p.orders.view,
      },
      {
        label: "Pixels & Tracking",
        href: ADMIN_PIXELS_PATH,
        icon: Activity,
        keywords: "pixels meta facebook tiktok google ads ga4 snapchat",
        isVisible: (p, sa) =>
          sa || p.funnel_analytics.view || p.whatsapp_support.view || p.orders.view,
      },
      {
        label: "Analytics & Tunnel de conversion",
        href: ADMIN_FUNNEL_ANALYTICS_PATH,
        icon: TrendingUp,
        keywords: "analytics rapports trafic visiteurs sources funnel entonnoir conversion 19 kpi",
        isVisible: (p, sa) => sa || p.funnel_analytics.view,
      },
      {
        label: "KPIs & Vue d’ensemble",
        href: ADMIN_KPIS_ANALYTICS_PATH,
        icon: Activity,
        keywords: "analytics ga4 sessions revenus cod meta ads",
        isVisible: (p, sa) => sa || p.funnel_analytics.view,
      },
      {
        label: "Newsletter",
        href: ADMIN_NEWSLETTER_PATH,
        icon: Mail,
        keywords: "newsletter emails subscribers",
        isVisible: (p, sa) => sa || p.newsletter.view,
      },
      {
        label: "Guides SEO",
        href: ADMIN_GUIDES_PATH,
        icon: BookOpen,
        keywords: "seo aeo geo llmo articles guides contenu",
        isVisible: (p, sa) => canAccessAdminPath(ADMIN_GUIDES_PATH, p, sa),
      },
      {
        label: "Studio Instagram",
        href: ADMIN_INSTAGRAM_PREVIEW_PATH,
        icon: Camera,
        keywords: "instagram studio social media visuels feed",
        isVisible: (p, sa) => sa || p.instagram_preview.view,
      },
    ],
  },
  {
    id: "finance_analytics",
    label: "Finance & Analytics",
    icon: Wallet,
    items: [
      {
        label: "Revenus & Marges COD",
        href: ADMIN_FINANCE_PATH,
        icon: Wallet,
        keywords: "finance benefice net cogs depenses roas kpis",
        isVisible: (p, sa) => sa || p.funnel_analytics.view || p.orders.view,
      },
    ],
  },
  {
    id: "support",
    label: "Relation Client",
    icon: MessageCircle,
    items: [
      {
        label: "Clients",
        href: ADMIN_CLIENTS_PATH,
        icon: Users,
        keywords: "clients customers fidélité historique commandes téléphone ville",
        isVisible: (p, sa) => canAccessAdminPath(ADMIN_CLIENTS_PATH, p, sa),
      },
      {
        label: "WhatsApp Inbox",
        href: ADMIN_WHATSAPP_INBOX_PATH,
        icon: MessageCircle,
        keywords: "whatsapp inbox messages conversations support",
        isVisible: (p, sa) => sa || p.whatsapp_support.view,
      },
      {
        label: "Avis clients",
        href: ADMIN_REVIEWS_PATH,
        icon: MessageSquare,
        keywords: "avis reviews temoignages moderation",
        isVisible: (p, sa) => sa || p.reviews.view,
      },
      {
        label: "Messages de contact",
        href: ADMIN_CONTACT_MESSAGES_PATH,
        icon: Inbox,
        keywords: "messages contact support inbox",
        isVisible: (p, sa) => sa || p.contact_messages.view,
      },
      {
        label: "FAQ",
        href: ADMIN_FAQS_PATH,
        icon: HelpCircle,
        keywords: "faqs questions reponses",
        isVisible: (p, sa) => sa || p.products.view,
      },
    ],
  },
  {
    id: "brand_lab",
    label: "Brand Lab & R&D",
    icon: FlaskConical,
    items: [
      {
        label: "AI Experts Team",
        href: ADMIN_AI_EXPERTS_PATH,
        icon: Sparkles,
        keywords: "ai experts team hub chat intelligence artificielle",
        isVisible: (p, sa) => canAccessAdminPath(ADMIN_AI_EXPERTS_PATH, p, sa),
      },
      {
        label: "Product Hunter",
        href: ADMIN_HUNTER_PATH,
        icon: Crosshair,
        keywords:
          "product hunter scraping google trends semrush tiktok facebook ad library sourcing elmahdi filtrage",
        isVisible: (p, sa) => sa || p.products.view || p.categories.view || p.overview.view,
      },
      {
        label: "Études de marché",
        href: ADMIN_RESEARCH_PATH,
        icon: Lightbulb,
        keywords:
          "research market concurrents parents developpement prototype packaging cogs",
        isVisible: (p, sa) => sa || p.products.view || p.categories.view || p.overview.view,
      },
      {
        label: "Market Research Module 2",
        href: ADMIN_MARKET_LAB_PATH,
        icon: FlaskConical,
        keywords: "market lab china temu trafic persona sourcing benchmark",
        isVisible: (p, sa) => canAccessAdminPath(ADMIN_MARKET_LAB_PATH, p, sa),
      },
      {
        label: "Customer Persona",
        href: ADMIN_CUSTOMER_PERSONA_PATH,
        icon: Users,
        keywords: "persona icp miro prédiction validation clients",
        isVisible: (p, sa) => canAccessAdminPath(ADMIN_CUSTOMER_PERSONA_PATH, p, sa),
      },
      {
        label: "Design Hub",
        href: ADMIN_DESIGN_HUB_PATH,
        icon: Palette,
        keywords:
          "design hub assets canva figma packaging guidebooks social website product swatches",
        isVisible: (p, sa) => sa || p.products.view || p.categories.view || p.overview.view,
      },
    ],
  },
  {
    id: "settings",
    label: "Paramètres",
    icon: Settings,
    pinnedBottom: true,
    items: [
      {
        label: "Général",
        href: ADMIN_SETTINGS_PATH,
        icon: Settings,
        keywords: "paramètres généraux instagram installation pwa",
        isVisible: (p, sa) => sa || p.whatsapp_support.view,
      },
      {
        label: "Livraison & tarifs",
        href: ADMIN_SHIPPING_PATH,
        icon: Truck,
        keywords: "shipping livraison villes gratuite tarifs",
        isVisible: (p, sa) => sa || p.whatsapp_support.view || p.orders.view,
      },
      {
        label: "WhatsApp & Notifications",
        href: ADMIN_WHATSAPP_SETTINGS_HREF,
        icon: MessageCircle,
        keywords: "whatsapp support bouton téléphone contact api modèles templates push",
        isVisible: (p, sa) => sa || p.whatsapp_support.view,
      },
      {
        label: "Sécurité & accès",
        href: ADMIN_TEAM_PATH,
        icon: Users,
        keywords: "equipe staff roles permissions rbac",
        isVisible: (p, sa) => sa || p.team_management.view,
      },
      {
        label: "Accès IA",
        href: ADMIN_AI_ACCESS_PATH,
        icon: ShieldCheck,
        keywords: "ai data bridge experts hub acces partage permissions",
        isVisible: (_, isSuperAdmin) => isSuperAdmin,
      },
      {
        label: "Formulaire COD",
        href: ADMIN_CHECKOUT_FIELDS_PATH,
        icon: ClipboardList,
        keywords: "checkout fields formulaire commande",
        isVisible: (p, sa) => sa || p.checkout_builder.view,
      },
      {
        label: "Import et sauvegarde",
        href: ADMIN_DATA_BACKUP_PATH,
        icon: Database,
        keywords:
          "import export csv json backup sauvegarde transporteur ozone sendit",
        isVisible: (p, sa) =>
          sa || p.orders.view || p.products.view || p.overview.view,
      },
    ],
  },
];
