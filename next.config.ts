import type { NextConfig } from "next";

const r2PublicUrl = process.env.R2_PUBLIC_URL?.trim();
const r2PublicOrigin = r2PublicUrl && URL.canParse(r2PublicUrl) ? new URL(r2PublicUrl) : null;

const nextConfig: NextConfig = {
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
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;


