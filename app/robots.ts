import type { MetadataRoute } from "next";
import { site } from "@/config/site";

export default function robots(): MetadataRoute.Robots {
  // Staging and preview deployments set NEXT_PUBLIC_NOINDEX=true so they never compete with the live site.
  if (process.env.NEXT_PUBLIC_NOINDEX === "true") return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/media/"] }],
    sitemap: `${site.url}/sitemap.xml`,
    host: site.url,
  };
}
