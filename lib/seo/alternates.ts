import { site } from "@/config/site";
import "server-only";
import type { Metadata } from "next";
import { alternates, localePath, ogLocales } from "@/i18n/config";
import { pageLocale } from "@/i18n/server";

/**
 * A page's own address in its language (canonical) and the same page in every other language (hreflang),
 * for generateMetadata. `path` is the address without a language prefix.
 */
export async function pageAlternates(path: string): Promise<NonNullable<Metadata["alternates"]>> {
  const locale = await pageLocale();
  return { canonical: localePath(locale, path), languages: { ...alternates(path), "x-default": path } };
}

/** The Open Graph fields every page shares: the site's name and the page's language. Spread into a page's own `openGraph`. */
export async function shareBasics() {
  return { type: "website" as const, siteName: site.name, locale: ogLocales[await pageLocale()] };
}
