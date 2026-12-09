import { alternates, localePath, locales, type Locale } from "@/i18n/config";

/**
 * Sitemaps: one per language, and an index that lists them. Each page names its counterparts in the other
 * languages (hreflang), which is how search engines learn that /sk/engines and /engines are one page in two
 * languages rather than duplicates. Pure: given the listings, it returns XML.
 */

export interface SitemapPage {
  /** Address without a language prefix, e.g. /engines/b58b30b-bmw-em-0001. */
  path: string;
  lastModified: string;
  changeFrequency: "daily" | "weekly" | "monthly";
  priority: number;
  /** Site-relative addresses of images on the page. */
  images?: string[];
}

export interface ListedEngine {
  slug: string;
  updatedAt: string;
  photo: string | null;
}

/** Every indexable page of the storefront, in English addresses. */
export function sitemapPages(engines: ListedEngine[], legalDocs: string[], now: Date): SitemapPage[] {
  const at = now.toISOString();
  const page = (path: string, priority: number, changeFrequency: SitemapPage["changeFrequency"] = "weekly", lastModified = at): SitemapPage => ({
    path,
    lastModified,
    changeFrequency,
    priority,
  });
  return [
    page("/", 1, "daily"),
    page("/engines", 0.9, "daily"),
    ...engines.map((e) => ({ ...page(`/engines/${e.slug}`, 0.8, "weekly", new Date(e.updatedAt).toISOString()), ...(e.photo ? { images: [e.photo] } : {}) })),
    page("/sourcing", 0.7, "monthly"),
    page("/workshops", 0.6, "monthly"),
    page("/standards", 0.5, "monthly"),
    page("/delivery", 0.5, "monthly"),
    page("/about", 0.5, "monthly"),
    page("/reviews", 0.5, "weekly"),
    page("/contact", 0.5, "monthly"),
    ...legalDocs.map((d) => page(`/legal/${d}`, 0.2, "monthly")),
  ];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** The sitemap of one language. `base` is the site's address without a trailing slash. */
export function sitemapXml(locale: Locale, base: string, pages: SitemapPage[]): string {
  const urls = pages.map((p) => {
    const other = alternates(p.path);
    const links = [
      ...locales.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${esc(base + other[l])}"/>`),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${esc(base + p.path)}"/>`,
    ];
    const images = (p.images ?? []).map((i) => `<image:image><image:loc>${esc(base + i)}</image:loc></image:image>`);
    return [
      "<url>",
      `<loc>${esc(base + localePath(locale, p.path))}</loc>`,
      `<lastmod>${p.lastModified}</lastmod>`,
      `<changefreq>${p.changeFrequency}</changefreq>`,
      `<priority>${p.priority}</priority>`,
      ...links,
      ...images,
      "</url>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

export const sitemapPath = (locale: Locale) => `/sitemaps/${locale}.xml`;

export function sitemapIndexXml(base: string, now: Date): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...locales.map((l) => `<sitemap><loc>${esc(base + sitemapPath(l))}</loc><lastmod>${now.toISOString()}</lastmod></sitemap>`),
    "</sitemapindex>",
    "",
  ].join("\n");
}
