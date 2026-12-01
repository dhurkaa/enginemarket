import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // native/embedded database drivers stay out of the bundle
  serverExternalPackages: ["@electric-sql/pglite", "pg", "sharp"],
  // migrations and the seed are read from disk at runtime
  outputFileTracingIncludes: { "/**": ["./db/migrations/*.sql", "./data/*.json"] },
  images: {
    formats: ["image/avif", "image/webp"],
    // 75 for everything; 88 for the full-screen product photo, where detail matters
    qualities: [75, 88],
    deviceSizes: [390, 640, 768, 1024, 1280, 1440, 1920],
    imageSizes: [56, 92, 120, 240, 360],
    localPatterns: [
      { pathname: "/engines/**", search: "" },
      { pathname: "/cutouts/**", search: "" },
      { pathname: "/brand/**", search: "" },
      { pathname: "/media/**", search: "" },
    ],
    minimumCacheTTL: 2678400,
  },
  // Tailwind CSS 4 runs as a Turbopack loader (no PostCSS config needed)
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  experimental: {
    // admin photo uploads (several phone photographs in one go)
    serverActions: { bodySizeLimit: "40mb" },
  },
  // pages renamed with the 2026-12 redesign: old links and bookmarks keep working
  async redirects() {
    return [
      { source: "/trade-account", destination: "/workshops", permanent: true },
      { source: "/grades", destination: "/standards", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: security },
      { source: "/engines/:id/:file(.*\\.jpg)", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
      { source: "/cutouts/:id/:file(.*\\.webp)", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
      { source: "/admin/:path*", headers: [{ key: "Cache-Control", value: "no-store" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default withNextIntl(nextConfig);
