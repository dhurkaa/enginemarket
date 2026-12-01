/** Pure helpers shared by server and client code. Formatting never turns an unknown value into a number. */
import { site } from "@/config/site";

export { slugify, engineSlug, normaliseCode } from "@/db/codes.mjs";

export const enginePath = (e: { slug: string }) => `/engines/${e.slug}`;

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: site.currency, maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-GB");

export const formatEur = (n: number) => eur.format(n);
export const formatNumber = (n: number) => num.format(n);
export const formatKm = (n: number) => `${num.format(n)} km`;
/** 2998 cc → "3.0 l" (one decimal, as engines are named). */
export const litres = (cc: number) => `${(cc / 1000).toFixed(1)} l`;
export const formatCc = (cc: number) => `${num.format(cc)} cm³`;
export const kwToPs = (kw: number) => Math.round(kw * 1.35962);

export function formatDate(iso: string, timeZone: string = site.contact.timeZone): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(iso));
}

export function formatDateTime(iso: string, timeZone: string = site.contact.timeZone): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  }).format(new Date(iso));
}

export function yearRange(from: number | null, to: number | null): string | null {
  if (from == null && to == null) return null;
  if (from != null && to == null) return `${from}–`;
  if (from == null) return `–${to}`;
  return from === to ? String(from) : `${from}–${to}`;
}

/**
 * An engine code as it is printed in the trade: Mercedes six-digit engine numbers carry a dot after the
 * series (139580 → 139.580); every other code is shown as stored. Search ignores the dot either way.
 */
export const displayCode = (code: string) => (/^\d{6}$/.test(code) ? `${code.slice(0, 3)}.${code.slice(3)}` : code);

/** "B58 · 3.0 l inline-six turbo" → { series: "B58", detail: "3.0 l inline-six turbo" }. */
export function splitFamily(family: string | null): { series: string | null; detail: string | null } {
  if (!family) return { series: null, detail: null };
  const [series, ...rest] = family.split(" · ");
  return { series: series.trim() || null, detail: rest.join(" · ").trim() || null };
}

/** An IBAN in the printed form, groups of four: SK31 1200 0000 1987 4263 7541. */
export const formatIban = (iban: string) => iban.replace(/\s+/g, "").toUpperCase().replace(/(.{4})(?=.)/g, "$1 ");
