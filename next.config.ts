import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

// The Content Security Policy of rendered pages carries a per-request nonce and is set in proxy.ts (see
// lib/csp.ts). Everything the proxy does not handle — the API, files — gets this fixed policy: such a response
// is never a document, so nothing may load from it or frame it.
const STATIC_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const security = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg", "sharp"],
  outputFileTracingIncludes: { "/**": ["./db/migrations/*.sql", "./data/*.json", "./assets/fonts/*.ttf"] },
  images: {
    formats: ["image/avif", "image/webp"],
    qualities: [75, 88],
    deviceSizes: [390, 640, 768, 1024, 1280, 1440, 1920],
    imageSizes: [56, 92, 120, 240, 360],
    localPatterns: [
      { pathname: "/engines/**", search: "" },
      { pathname: "/cutouts/**", search: "" },
      { pathname: "/brand/**", search: "" },
      { pathname: "/renders/**", search: "" },
      { pathname: "/media/**", search: "" },
      // The placeholder cards of demo listings (npm run demo); no real listing points here.
      { pathname: "/demo/**", search: "" },
    ],
    minimumCacheTTL: 2678400,
  },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  experimental: {
    // Photo uploads (12 MB per file, re-encoded); everything else is far smaller.
    serverActions: { bodySizeLimit: "40mb" },
    // proxy.ts runs before every page, the admin included, and buffers the request body to do so. Its default
    // limit of 10 MB would cut a photo upload short; keep it in step with the limit above.
    proxyClientMaxBodySize: "40mb",
  },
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
      {
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      // Private order pages carry a secret in the link: never cached, indexed, or passed on to other sites.
      {
        source: "/orders/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          // Nothing about this page is told to any other page, not even its address without the secret. The
          // page's own forms then post with "Origin: null"; lib/api.ts explains how those are still checked.
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      { source: "/api/((?!suggest).*)", headers: [{ key: "Cache-Control", value: "no-store" }] },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: STATIC_CSP }] },
      { source: "/media/:path*", headers: [{ key: "Content-Security-Policy", value: STATIC_CSP }] },
    ];
  },
};

export default withNextIntl(nextConfig);
