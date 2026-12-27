import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { NextConfig } from "next";

const r2PublicUrl = process.env.R2_PUBLIC_URL?.trim();
const r2PublicOrigin = r2PublicUrl && URL.canParse(r2PublicUrl) ? new URL(r2PublicUrl) : null;

const nextConfig: NextConfig = {
  generateBuildId() {
    try {
      const commit = process.env.GITHUB_SHA || execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      // Keep rebuilds of the same checkout distinct when code or build-time settings differ.
      return /^[a-f0-9]{40,64}$/.test(commit) ? `${commit}-${randomUUID()}` : null;
    } catch {
      return null; // Next generates an ID when the build has no Git metadata.
    }
  },
  ...(r2PublicOrigin?.protocol === "https:" ? {
    env: {
      NEXT_PUBLIC_STOREFRONT_R2_IMAGE_BASE: `${r2PublicOrigin.origin}${r2PublicOrigin.pathname.replace(/\/+$/, "")}/`,
    },
  } : {}),
  async headers() {
    return [{
      source: "/:path((?!tl-k9x4m-control-7v2p(?:/|$)|(?:api/)?admin(?:/|$)|dashboard(?:/|$)).*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
  images: {
    qualities: [75, 100],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
      {
        protocol: "https",
        hostname: "*.r2.dev",
        port: "",
      },
      {
        protocol: "https",
        hostname: "pub-89584fcbd2c94d70ac0e008deec66c4e.r2.dev",
        port: "",
      },
      ...(r2PublicOrigin?.protocol === "https:" ? [{
        protocol: "https" as const,
        hostname: r2PublicOrigin.hostname,
        port: r2PublicOrigin.port,
        pathname: `${r2PublicOrigin.pathname.replace(/\/+$/, "")}/**`,
      }] : []),
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        // Let Next emit the scoped class maps for these modules.
        condition: { not: { path: /(?:^|\/)(?:kpis|market-lab|product-layout|product-trust-bar)\.module\.css$/ } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;


