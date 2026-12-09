import { site } from "@/config/site";
import { sitemapIndexXml } from "@/lib/seo/sitemap";

export const dynamic = "force-dynamic";

/** The sitemap index: one sitemap per language (app/sitemaps/[file]/route.ts). */
export function GET() {
  return new Response(sitemapIndexXml(site.url, new Date()), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
