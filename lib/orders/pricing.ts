import { defaultLocale, intlLocales, toLocale } from "@/i18n/config";
export const toCents = (eur: number) => Math.round(eur * 100);
export const toEur = (cents: number) => Math.round(cents) / 100;

export interface PricedItem {
  gross: number;
  vat: number;
  rate: number;
}

export function priceItem(amountEur: number, vatIncluded: boolean, rate: number): PricedItem {
  if (!(amountEur > 0)) throw new Error("A price must be above zero.");
  if (!(rate >= 0 && rate < 1)) throw new Error("A VAT rate is a fraction between 0 and 1.");
  const entered = toCents(amountEur);
  const gross = vatIncluded ? entered : Math.round(entered * (1 + rate));
  const vat = gross - Math.round(gross / (1 + rate));
  return { gross, vat, rate };
}

export function priceShipping(grossEur: number, rate: number): { gross: number; vat: number } {
  if (!(grossEur >= 0)) throw new Error("A delivery price cannot be negative.");
  return shippingFromCents(toCents(grossEur), rate);
}

export interface Totals {
  itemsGross: number;
  itemsVat: number;
  shippingGross: number | null;
  shippingVat: number | null;
  totalGross: number | null;
  totalVat: number | null;
}

export function totals(items: PricedItem[], shipping: { gross: number; vat: number } | null): Totals {
  const itemsGross = items.reduce((s, i) => s + i.gross, 0);
  const itemsVat = items.reduce((s, i) => s + i.vat, 0);
  return {
    itemsGross,
    itemsVat,
    shippingGross: shipping?.gross ?? null,
    shippingVat: shipping?.vat ?? null,
    totalGross: shipping ? itemsGross + shipping.gross : null,
    totalVat: shipping ? itemsVat + shipping.vat : null,
  };
}

export function parseRates(text: string): { rates: Record<string, number>; errors: string[] } {
  const rates: Record<string, number> = {};
  const errors: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z]{2})\s*[=:]\s*(\d+(?:[.,]\d{1,2})?)$/);
    if (!m) {
      errors.push(line);
      continue;
    }
    rates[m[1].toUpperCase()] = Number(m[2].replace(",", "."));
  }
  return { rates, errors };
}

// --- Cents ------------------------------------------------------------------------------------------------
// Order, payment and refund amounts are whole cents in the database and in every type. The helpers below
// are the only arithmetic done on them outside SQL.

export const sumCents = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** What is left of a payment after the refunds booked on it. */
export const remainingCents = (amountCents: number, refundedCents: number | null | undefined) => amountCents - (refundedCents ?? 0);

/** VAT contained in a gross delivery price given in cents. */
export function shippingFromCents(grossCents: number, rate: number): { gross: number; vat: number } {
  if (!Number.isInteger(grossCents) || grossCents < 0) throw new Error("A delivery price is a whole number of cents, zero or more.");
  return { gross: grossCents, vat: grossCents - Math.round(grossCents / (1 + rate)) };
}

/** Reads an amount typed by a person ("1 234,50", "120", "99.9") as cents. Null when it is not an amount. */
export function parseEuros(text: string): number | null {
  const t = text.trim().replace(/\s|€/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

const centsFormats = new Map<string, Intl.NumberFormat>();
/** "€1,230.00" in English, "1 230,00 €" in Slovak: order money always shows its cents, written as the reader's language writes it. */
export function formatCents(cents: number, locale: string = defaultLocale): string {
  const tag = intlLocales[toLocale(locale)];
  let f = centsFormats.get(tag);
  if (!f) centsFormats.set(tag, (f = new Intl.NumberFormat(tag, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 })));
  return f.format(cents / 100);
}
/** "12.50": for messages that state a bound. */
export const centsToDecimal = (cents: number) => (cents / 100).toFixed(2);
