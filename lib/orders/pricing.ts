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
  const gross = toCents(grossEur);
  return { gross, vat: gross - Math.round(gross / (1 + rate)) };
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
