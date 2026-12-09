import { site } from "@/config/site";
import { legal } from "@/content/legal.en";
import { isLocale } from "@/i18n/config";
import { publicIndex } from "@/lib/inventory/public";
import { sitemapPages, sitemapXml } from "@/lib/seo/sitemap";

export const dynamic = "force-dynamic";

/** /sitemaps/en.xml, /sitemaps/sk.xml, …: every indexable page in that language, each naming its counterparts. */
export async function GET(_req: Request, ctx: RouteContext<"/sitemaps/[file]">) {
  const { file } = await ctx.params;
  const locale = file.replace(/\.xml$/, "");
  if (!file.endsWith(".xml") || !isLocale(locale)) return new Response("Not found", { status: 404 });
  const engines = await publicIndex().catch(() => []);
  const xml = sitemapXml(locale, site.url, sitemapPages(engines, Object.keys(legal), new Date()));
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
