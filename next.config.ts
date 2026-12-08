import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

// Content Security Policy. Scripts only from this origin; Next.js still needs inline bootstrap scripts, so
// 'unsafe-inline' stays for scripts until a nonce is introduced (that would make every page dynamic). Even so,
// no other origin can supply scripts, frames, plugins or form targets, and the page cannot be framed.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self'",
  "connect-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com",
  "frame-ancestors 'none'",
  ...(/^https:\/\/(?!localhost)/.test(process.env.NEXT_PUBLIC_SITE_URL ?? "") ? ["upgrade-insecure-requests"] : []),
].join("; ");

const security = [
  { key: "Content-Security-Policy", value: csp },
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
  outputFileTracingIncludes: { "/**": ["./db/migrations/*.sql", "./data/*.json"] },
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
          // same-origin: nothing (not even the origin) is sent to other sites such as a carrier's tracking page,
          // while the page's own forms keep their Origin header for the cross-site check.
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
      { source: "/api/((?!suggest).*)", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default withNextIntl(nextConfig);
