import { site } from "@/config/site";

export { slugify, engineSlug, normaliseCode } from "@/db/codes.mjs";

export const enginePath = (e: { slug: string }) => `/engines/${e.slug}`;

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: site.currency, maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-GB");

export const formatEur = (n: number) => eur.format(n);
export const formatNumber = (n: number) => num.format(n);
export const formatKm = (n: number) => `${num.format(n)} km`;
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
