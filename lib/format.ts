import { site } from "@/config/site";
import { defaultLocale, intlLocales, toLocale, type Locale } from "@/i18n/config";

export { slugify, engineSlug, normaliseCode } from "@/db/codes.mjs";

export const enginePath = (e: { slug: string }) => `/engines/${e.slug}`;

// Numbers, money and dates are written the way the page's language writes them. English keeps the formats
// the site launched with. A formatter is built once per language and kept.
const memo = <T>(make: (intl: string) => T, tags: Record<Locale, string> = intlLocales) => {
  const made = new Map<string, T>();
  return (locale: string): T => {
    const tag = tags[toLocale(locale)];
    let f = made.get(tag);
    if (!f) made.set(tag, (f = make(tag)));
    return f;
  };
};
const DATE_LOCALES: Record<Locale, string> = { ...intlLocales, en: "en-GB" };

const eur = memo((l) => new Intl.NumberFormat(l, { style: "currency", currency: site.currency, maximumFractionDigits: 0 }));
const num = memo((l) => new Intl.NumberFormat(l));

export const formatEur = (n: number, locale: string = defaultLocale) => eur(locale).format(n);
export const formatNumber = (n: number, locale: string = defaultLocale) => num(locale).format(n);
export const formatKm = (n: number, locale: string = defaultLocale) => `${num(locale).format(n)} km`;
export const litres = (cc: number) => `${(cc / 1000).toFixed(1)} l`;
export const formatCc = (cc: number, locale: string = defaultLocale) => `${num(locale).format(cc)} cm³`;
export const kwToPs = (kw: number) => Math.round(kw * 1.35962);

const day = memo((l) => new Intl.DateTimeFormat(l, { day: "numeric", month: "short", year: "numeric", timeZone: site.contact.timeZone }), DATE_LOCALES);
const moment = memo(
  (l) =>
    new Intl.DateTimeFormat(l, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: site.contact.timeZone, timeZoneName: "short" }),
  DATE_LOCALES,
);

export const formatDate = (iso: string, locale: string = defaultLocale): string => day(locale).format(new Date(iso));
export const formatDateTime = (iso: string, locale: string = defaultLocale): string => moment(locale).format(new Date(iso));

export function yearRange(from: number | null, to: number | null): string | null {
  if (from == null && to == null) return null;
  if (from != null && to == null) return `${from}–`;
  if (from == null) return `–${to}`;
  return from === to ? String(from) : `${from}–${to}`;
}

export const displayCode = (code: string) => (/^\d{6}$/.test(code) ? `${code.slice(0, 3)}.${code.slice(3)}` : code);

export function splitFamily(family: string | null): { series: string | null; detail: string | null } {
  if (!family) return { series: null, detail: null };
  const [series, ...rest] = family.split(" · ");
  return { series: series.trim() || null, detail: rest.join(" · ").trim() || null };
}

export const formatIban = (iban: string) =>
  iban
    .replace(/\s+/g, "")
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, "$1 ");
