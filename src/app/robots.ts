import type { MetadataRoute } from "next";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";
import { STOREFRONT_ORIGIN } from "@/lib/storefront-seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: [ADMIN_BASE_PATH, "/admin", "/dashboard", "/api"] },
    sitemap: `${STOREFRONT_ORIGIN}/sitemap.xml`,
  };
}
