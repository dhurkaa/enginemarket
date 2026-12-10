import { demoMode } from "@/lib/demo";
import type { MetadataRoute } from "next";
import { site } from "@/config/site";

// Answered per request, not written at build time: whether the server runs as a demo is decided when it
// starts, and a demo started from a shop's build must not serve the shop's robots file.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  if (process.env.NEXT_PUBLIC_NOINDEX === "true" || demoMode()) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/media/"] }],
    sitemap: `${site.url}/sitemap.xml`,
    host: site.url,
  };
}
