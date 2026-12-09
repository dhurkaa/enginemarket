import { toLocale, type Locale } from "@/i18n/config";

// What an order document says, as plain data. Built from an order and the business's details; rendered to a
// PDF by lib/documents/render.ts. An invoice's data is stored when the invoice is issued and never built
// again, so that a later change of address, of settings or of this code cannot alter an issued invoice.
//
// Nothing here reads the database or the clock: the same order gives the same document.

export interface Party {
  name: string;
  /** Address lines, already in reading order. */
  lines: string[];
  regNo?: string;
  vatId?: string;
}

export interface DocumentLine {
  title: string;
  sku?: string;
  kind: "item" | "delivery";
  qty: number;
  /** Price of one, without VAT. */
  unitNetCents: number;
  /** 0.23 for 23 %. */
  vatRate: number;
  vatCents: number;
  grossCents: number;
}

export interface VatGroup {
  vatRate: number;
  netCents: number;
  vatCents: number;
}

export interface OrderDocument {
  kind: "confirmation" | "invoice";
  locale: Locale;
  /** The invoice number; null on a confirmation. */
  number: string | null;
  orderRef: string;
  orderedAt: string;
  /** When the document was issued (invoice) or produced (confirmation). */
  issuedAt: string;
  paidAt: string | null;
  seller: Party & { email?: string; phone?: string; web: string; brand: string };
  buyer: Party;
  /** Only when the goods go to someone other than the buyer named above. */
  deliverTo: string | null;
  vehicle: string | null;
  vin: string | null;
  paymentMethod: "card" | "bank_transfer";
  lines: DocumentLine[];
  /** Null while the delivery price is not confirmed: the total is not known yet. */
  totals: { groups: VatGroup[]; netCents: number; vatCents: number; grossCents: number } | null;
  /** Bank details to pay into, on a confirmation of an unpaid bank-transfer order. */
  bank: { holder: string; iban: string; bic: string; bankName: string } | null;
  currency: string;
}

export interface CompanyDetails {
  legalName: string;
  street: string;
  postcode: string;
  town: string;
  country: string;
  registerNumber: string;
  vatId: string;
}

/**
 * The seller as documents name it, or null while the business's details are incomplete. Documents are only
 * produced once the legal name, the full address and the VAT ID are entered in the settings: a document
 * without them would be a form with holes, and an invoice without them is not an invoice.
 */
export function sellerOf(company: CompanyDetails, contact: { email: string; phone: string }, site: { name: string; url: string }): OrderDocument["seller"] | null {
  const need = [company.legalName, company.street, company.postcode, company.town, company.country, company.vatId];
  if (need.some((v) => !v || !v.trim())) return null;
  return {
    brand: site.name,
    name: company.legalName.trim(),
    lines: [company.street.trim(), `${company.postcode.trim()} ${company.town.trim()}`, company.country.trim()],
    regNo: company.registerNumber.trim() || undefined,
    vatId: company.vatId.trim(),
    email: contact.email.trim() || undefined,
    phone: contact.phone.trim() || undefined,
    web: site.url.replace(/^https?:\/\//, ""),
  };
}

export interface OrderForDocument {
  ref: string;
  locale: string;
  status: string;
  customer_type: "private" | "business";
  name: string;
  company: string | null;
  vat_id: string | null;
  ship_name: string;
  ship_street: string;
  ship_postcode: string;
  ship_town: string;
  ship_country: string;
  vin: string | null;
  vehicle: string | null;
  payment_method: "card" | "bank_transfer";
  shipping_gross_cents: number | null;
  shipping_vat_cents: number | null;
  total_gross_cents: number | null;
  bank_snapshot: { holder: string; iban: string; bic: string; bankName: string } | null;
  created_at: string;
  paid_at: string | null;
  items: { title: string; sku: string; unit_gross_cents: number; unit_vat_cents: number; vat_rate: number }[];
}

const iso = (v: string | Date) => new Date(v).toISOString();

/** The VAT rate a gross amount and its VAT imply, to a tenth of a percent: for delivery, whose rate is not stored. */
export function impliedRate(grossCents: number, vatCents: number): number {
  const net = grossCents - vatCents;
  return net > 0 ? Math.round((vatCents / net) * 1000) / 1000 : 0;
}

export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export interface BuildOptions {
  kind: OrderDocument["kind"];
  seller: OrderDocument["seller"];
  number?: string | null;
  issuedAt: string | Date;
  /** The words for the delivery line, in the document's language. */
  deliveryLabel: (country: string) => string;
  currency: string;
}

export function buildDocument(o: OrderForDocument, opts: BuildOptions): OrderDocument {
  const locale = toLocale(o.locale);
  const country = countryName(o.ship_country, locale);
  const lines: DocumentLine[] = o.items.map((i) => ({
    kind: "item",
    title: i.title,
    sku: i.sku,
    qty: 1,
    unitNetCents: i.unit_gross_cents - i.unit_vat_cents,
    vatRate: Number(i.vat_rate),
    vatCents: i.unit_vat_cents,
    grossCents: i.unit_gross_cents,
  }));
  if (o.shipping_gross_cents != null) {
    const vat = o.shipping_vat_cents ?? 0;
    lines.push({
      kind: "delivery",
      title: opts.deliveryLabel(country),
      qty: 1,
      unitNetCents: o.shipping_gross_cents - vat,
      vatRate: impliedRate(o.shipping_gross_cents, vat),
      vatCents: vat,
      grossCents: o.shipping_gross_cents,
    });
  }

  let totals: OrderDocument["totals"] = null;
  if (o.shipping_gross_cents != null && o.total_gross_cents != null) {
    const byRate = new Map<number, VatGroup>();
    for (const l of lines) {
      const g = byRate.get(l.vatRate) ?? { vatRate: l.vatRate, netCents: 0, vatCents: 0 };
      g.netCents += l.grossCents - l.vatCents;
      g.vatCents += l.vatCents;
      byRate.set(l.vatRate, g);
    }
    const groups = [...byRate.values()].sort((a, b) => b.vatRate - a.vatRate);
    const grossCents = lines.reduce((s, l) => s + l.grossCents, 0);
    const vatCents = groups.reduce((s, g) => s + g.vatCents, 0);
    // The lines must add up to what the order charges: a document that disagrees with the order is not produced.
    if (grossCents !== o.total_gross_cents) throw new Error(`document total ${grossCents} differs from order total ${o.total_gross_cents} (${o.ref})`);
    totals = { groups, netCents: grossCents - vatCents, vatCents, grossCents };
  }

  // The buyer is the company when one is named, with the person as contact; otherwise the person.
  const person = o.name.trim();
  const company = o.company?.trim() || "";
  const address = [o.ship_street.trim(), `${o.ship_postcode.trim()} ${o.ship_town.trim()}`.trim(), country].filter(Boolean);
  const buyer: Party = { name: company || person, lines: company ? [person, ...address] : address, vatId: o.vat_id?.trim() || undefined };
  const receiver = o.ship_name.trim();
  const unpaidTransfer = opts.kind === "confirmation" && o.payment_method === "bank_transfer" && !o.paid_at && o.status === "awaiting_payment";

  return {
    kind: opts.kind,
    locale,
    number: opts.number ?? null,
    orderRef: o.ref,
    orderedAt: iso(o.created_at),
    issuedAt: iso(opts.issuedAt),
    paidAt: o.paid_at ? iso(o.paid_at) : null,
    seller: opts.seller,
    buyer,
    deliverTo: receiver && receiver !== person && receiver !== company ? receiver : null,
    vehicle: o.vehicle?.trim() || null,
    vin: o.vin?.trim() || null,
    paymentMethod: o.payment_method,
    lines,
    totals,
    bank: unpaidTransfer && totals ? o.bank_snapshot : null,
    currency: opts.currency,
  };
}
