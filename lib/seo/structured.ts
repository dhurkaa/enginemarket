import type { PublicEngine } from "@/lib/inventory/types";

/**
 * Structured data for search engines. Pure functions: what a crawler is told is decided here and nowhere
 * else, and it is never more than the page itself shows. In particular a price appears only when the
 * listing's price is verified — `PublicEngine.price` is null otherwise (lib/inventory/rules.ts) — and there
 * is no rating markup: a shop's reviews of itself are not something search engines accept.
 */

export interface ProductContext {
  /** Absolute address of the site, without a trailing slash. */
  base: string;
  /** The listing's path on the site, e.g. /engines/b58b30b-bmw-em-0001. */
  path: string;
  /** "BMW B58B30B". */
  title: string;
  /** "Engine assembly", in the page's language; null when the kind is not confirmed. */
  kind: string | null;
  currency: string;
  seller: string;
  /** Can it be ordered right now (stock, price, payment)? Decides InStock against LimitedAvailability. */
  orderable: boolean;
}

const CONDITION: Partial<Record<string, string>> = { new: "NewCondition", used: "UsedCondition", remanufactured: "RefurbishedCondition" };

export function productLd(e: PublicEngine, c: ProductContext): Record<string, unknown> {
  const url = `${c.base}${c.path}`;
  const out: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: `${c.title}${c.kind ? ` ${c.kind.toLowerCase()}` : ""}`,
    sku: e.sku,
    mpn: e.code,
    brand: { "@type": "Brand", name: e.manufacturer },
    category: c.kind ?? "Engine parts",
    url,
    image: e.photos.slice(0, 6).map((p) => `${c.base}${p.url}`),
    description: [e.family, c.kind].filter(Boolean).join(" · "),
  };
  // The condition is stated only when the listing shows one.
  const condition = e.condition.value ? (CONDITION[e.condition.value] ?? null) : null;
  const availability = `https://schema.org/${c.orderable ? "InStock" : e.stockStatus === "sold" ? "SoldOut" : "LimitedAvailability"}`;
  // No approved amount, no offer: an offer without a price says nothing, and one with an unverified price
  // lies. A verified exact price is an Offer; an advertised starting price is an AggregateOffer whose
  // lowPrice is that amount — the page beside it says the final price is confirmed by quotation. Supplier
  // costs and identities never appear here or anywhere public.
  if (e.price) {
    out.offers = {
      "@type": "Offer",
      url,
      priceCurrency: c.currency,
      price: e.price.amountEur.toFixed(2),
      availability,
      ...(condition ? { itemCondition: `https://schema.org/${condition}` } : {}),
      seller: { "@type": "Organization", name: c.seller },
    };
  } else if (e.startingPriceCents != null) {
    out.offers = {
      "@type": "AggregateOffer",
      url,
      priceCurrency: c.currency,
      lowPrice: (e.startingPriceCents / 100).toFixed(2),
      offerCount: 1,
      availability,
      ...(condition ? { itemCondition: `https://schema.org/${condition}` } : {}),
      seller: { "@type": "Organization", name: c.seller },
    };
  }
  return out;
}

export interface ListedItem {
  name: string;
  /** Path on the site. */
  path: string;
  image?: string | null;
}

/** The listings a catalogue page shows, in the order it shows them. `offset` is how many came on earlier pages. */
export function itemListLd(base: string, name: string, items: ListedItem[], total: number, offset = 0): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: total,
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: offset + i + 1,
      url: `${base}${it.path}`,
      name: it.name,
      ...(it.image ? { image: `${base}${it.image}` } : {}),
    })),
  };
}
