/**
 * Languages of the public site. English is the default and has no prefix in addresses (/engines); the others
 * live under their code (/sk/engines, /cs/engines, /de/engines). The admin is English only.
 *
 * Pure and dependency-free: the proxy, server components and browser code all read it.
 */
export const locales = ["en", "sk", "cs", "de"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

/** Each language in its own words, for the language switcher. */
export const localeNames: Record<Locale, string> = { en: "English", sk: "Slovenčina", cs: "Čeština", de: "Deutsch" };

/** For number, money and date formatting. English keeps the Irish format the site launched with (€1,230.00). */
export const intlLocales: Record<Locale, string> = { en: "en-IE", sk: "sk-SK", cs: "cs-CZ", de: "de-DE" };

/** For Open Graph. */
export const ogLocales: Record<Locale, string> = { en: "en_GB", sk: "sk_SK", cs: "cs_CZ", de: "de_DE" };

/** The request header in which proxy.ts states the page's language. A value sent by a client is overwritten there. */
export const LOCALE_HEADER = "x-em-locale";

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (locales as readonly string[]).includes(v);
export const toLocale = (v: unknown): Locale => (isLocale(v) ? v : defaultLocale);

/** Parts of the site that exist once, in no language: never prefixed. */
const UNLOCALISED = /^\/(api|admin|media|_next|engines\/[^/]+\/[^/]+\.(?:jpg|jpeg|png|webp|avif)|cutouts|brand|renders)(\/|$)|^\/[^/]+\.[a-z0-9]+$/i;

/**
 * An address on this site in the given language. Anything that is not a page of the storefront is returned
 * unchanged: other sites, mail and phone links, anchors, the API, the admin, files. Safe to call on any href.
 */
export function localePath(locale: Locale, href: string): string {
  if (!href.startsWith("/") || href.startsWith("//") || locale === defaultLocale || UNLOCALISED.test(href)) return href;
  // Already in a language (a link built from the current address, for instance): leave it.
  const first = href.split(/[/?#]/)[1];
  if (isLocale(first)) return href;
  return href === "/" || href.startsWith("/?") || href.startsWith("/#") ? `/${locale}${href.slice(1)}` : `/${locale}${href}`;
}

export interface Routed {
  locale: Locale;
  /** The address without its language prefix: what the application's routes see. */
  path: string;
  /** Set when the address has a better spelling the browser should be sent to. */
  redirect?: string;
}

/**
 * Reads the language out of an address. `/sk/engines` is Slovak `/engines`; `/engines` is English;
 * `/en/engines` is redirected to `/engines`, so English pages have one address each. A language prefix in
 * front of something that has no language (`/sk/admin`, `/de/api/…`) is not a route and is left alone, to be
 * answered "not found".
 */
export function routeLocale(pathname: string): Routed {
  const m = pathname.match(/^\/([a-z]{2})(\/.*)?$/);
  if (!m || !isLocale(m[1])) return { locale: defaultLocale, path: pathname };
  const rest = m[2] && m[2] !== "/" ? m[2] : "/";
  if (UNLOCALISED.test(rest)) return { locale: defaultLocale, path: pathname };
  if (m[1] === defaultLocale) return { locale: defaultLocale, path: rest, redirect: rest };
  return { locale: m[1], path: rest };
}

/** The same page in every language, for hreflang and the language switcher. `path` has no prefix. */
export function alternates(path: string): Record<Locale, string> {
  return Object.fromEntries(locales.map((l) => [l, localePath(l, path)])) as Record<Locale, string>;
}
