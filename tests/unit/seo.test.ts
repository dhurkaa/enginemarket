import { describe, expect, it } from "vitest";
import { catalogueCacheKey } from "@/lib/inventory/cache-key";
import type { PublicEngine } from "@/lib/inventory/types";
import { itemListLd, productLd } from "@/lib/seo/structured";

const shown = <T>(value: T | null) => ({ value, status: value == null ? "pending" : "verified" }) as PublicEngine["fuel"] & { value: T | null };

const engine = (over: Partial<PublicEngine> = {}): PublicEngine =>
  ({
    id: "em-0001",
    sku: "EM-0001-B58B30B",
    slug: "b58b30b-bmw-em-0001",
    manufacturer: "BMW",
    code: "B58B30B",
    codeStatus: "verified",
    aliases: [],
    family: "B58 · 3.0 l inline-six turbo",
    listingKind: shown("complete_engine"),
    condition: shown(null),
    stockStatus: "available",
    price: null,
    photos: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), url: `/engines/em-0001/0${n}.jpg`, alt: "", role: "view", width: 1200, height: 900, position: n })),
    reservedUntil: null,
    ...over,
  }) as unknown as PublicEngine;

const ctx = {
  base: "https://shop.example",
  path: "/engines/b58b30b-bmw-em-0001",
  title: "BMW B58B30B",
  kind: "Engine assembly",
  currency: "EUR",
  seller: "EngineMarket",
  orderable: true,
};

describe("product structured data", () => {
  it("describes the listing and says nothing about a price that is not verified", () => {
    // PublicEngine.price is null unless the listing's price is verified (lib/inventory/rules.ts).
    const ld = productLd(engine(), ctx);
    expect(ld).toMatchObject({
      "@type": "Product",
      name: "BMW B58B30B engine assembly",
      sku: "EM-0001-B58B30B",
      mpn: "B58B30B",
      brand: { "@type": "Brand", name: "BMW" },
      url: "https://shop.example/engines/b58b30b-bmw-em-0001",
    });
    expect(ld.offers).toBeUndefined();
    expect(JSON.stringify(ld)).not.toMatch(/price|aggregateRating|review/i);
    expect(ld.image).toHaveLength(6);
    expect((ld.image as string[])[0]).toBe("https://shop.example/engines/em-0001/01.jpg");
  });

  it("carries an offer with the verified price, and availability that follows what can be ordered", () => {
    const priced = engine({ price: { amountEur: 9840, vatIncluded: true, vatRate: 0.23, vatShown: true } });
    expect(productLd(priced, ctx).offers).toEqual({
      "@type": "Offer",
      url: "https://shop.example/engines/b58b30b-bmw-em-0001",
      priceCurrency: "EUR",
      price: "9840.00",
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: "EngineMarket" },
    });
    const availability = (e: PublicEngine, orderable: boolean) => (productLd(e, { ...ctx, orderable }).offers as { availability: string }).availability;
    expect(availability(priced, false)).toBe("https://schema.org/LimitedAvailability");
    expect(availability(engine({ ...priced, stockStatus: "sold" }), false)).toBe("https://schema.org/SoldOut");
  });

  it("states a condition only when the listing shows one", () => {
    const priced = { price: { amountEur: 100, vatIncluded: null, vatRate: null, vatShown: false } };
    const condition = (value: string | null) =>
      (productLd(engine({ ...priced, condition: shown(value) as PublicEngine["condition"] }), ctx).offers as { itemCondition?: string }).itemCondition;
    expect(condition(null)).toBeUndefined();
    expect(condition("used")).toBe("https://schema.org/UsedCondition");
    expect(condition("new")).toBe("https://schema.org/NewCondition");
    expect(condition("remanufactured")).toBe("https://schema.org/RefurbishedCondition");
  });

  it("does not let text from a listing break out of the script block", () => {
    const ld = productLd(engine({ family: "</script><script>alert(1)</script>" }), ctx);
    const html = JSON.stringify(ld).replace(/</g, "\\u003c");
    expect(html).not.toContain("</script>");
    expect(JSON.parse(html).description).toContain("</script>");
  });
});

describe("catalogue item list", () => {
  it("lists what the page shows, in order, continuing the count from earlier pages", () => {
    const items = [
      { name: "BMW B58B30B", path: "/engines/b58b30b-bmw-em-0001", image: "/engines/em-0001/01.jpg" },
      { name: "BMW N63B44D", path: "/engines/n63b44d-bmw-em-0022", image: null },
    ];
    const ld = itemListLd("https://shop.example", "Engine inventory", items, 26, 24) as { numberOfItems: number; itemListElement: Record<string, unknown>[] };
    expect(ld.numberOfItems).toBe(26);
    expect(ld.itemListElement).toEqual([
      { "@type": "ListItem", position: 25, url: "https://shop.example/engines/b58b30b-bmw-em-0001", name: "BMW B58B30B", image: "https://shop.example/engines/em-0001/01.jpg" },
      { "@type": "ListItem", position: 26, url: "https://shop.example/engines/n63b44d-bmw-em-0022", name: "BMW N63B44D" },
    ]);
  });
});

describe("which catalogue questions are kept in the cache", () => {
  const makes = ["BMW", "Mercedes-Benz", "Mercedes-AMG"];

  it("keeps questions made only of known values, under one spelling", () => {
    expect(catalogueCacheKey({}, makes)).toBe('{"sort":"relevance","page":1}');
    const a = catalogueCacheKey({ makes: ["Mercedes-Benz", "BMW"], fuels: ["petrol", "diesel"], kinds: ["long_block", "complete_engine"], sort: "code", page: 2 }, makes);
    const b = catalogueCacheKey({ makes: ["BMW", "Mercedes-Benz", "BMW"], fuels: ["diesel", "petrol"], kinds: ["complete_engine", "long_block"], sort: "code", page: 2 }, makes);
    expect(a).toBe(b);
    expect(a).toBe('{"makes":["BMW","Mercedes-Benz"],"fuels":["diesel","petrol"],"kinds":["complete_engine","long_block"],"sort":"code","page":2}');
    expect(catalogueCacheKey({ make: "BMW", availability: "in_stock" }, makes)).toBe('{"makes":["BMW"],"availability":"in_stock","sort":"relevance","page":1}');
    // "A brand with no listings" is a real question the catalogue page asks.
    expect(catalogueCacheKey({ makes: ["—"] }, makes)).not.toBeNull();
  });

  it("never keeps anything a visitor can make up", () => {
    // Engine families: kept when every family exists in the stock, in one spelling whatever the order ticked.
    expect(catalogueCacheKey({ families: ["N55", "B58", "B58"] }, makes, ["B58", "N55", "S58"])).toBe('{"families":["B58","N55"],"sort":"relevance","page":1}');
    expect(catalogueCacheKey({ families: ["B58"] }, makes, ["B58"])).toBe(catalogueCacheKey({ families: ["B58"] }, makes, ["B58", "N55"]));
    // A family nobody stocks cannot be used to fill the cache by typing addresses.
    expect(catalogueCacheKey({ families: ["B58", "anything"] }, makes, ["B58"])).toBeNull();
    expect(catalogueCacheKey({ families: ["B58"] }, makes)).toBeNull();
    expect(catalogueCacheKey({ q: "B58" }, makes)).toBeNull();
    expect(catalogueCacheKey({ q: " " }, makes)).toBeNull();
    expect(catalogueCacheKey({ make: "Trabant" }, makes)).toBeNull();
    expect(catalogueCacheKey({ makes: ["BMW", "x".repeat(60)] }, makes)).toBeNull();
    expect(catalogueCacheKey({ page: 41 }, makes)).toBeNull();
    expect(catalogueCacheKey({ page: 1.5 }, makes)).toBeNull();
    expect(catalogueCacheKey({ fuels: ["steam" as never] }, makes)).toBeNull();
    expect(catalogueCacheKey({ kinds: ["gearbox" as never] }, makes)).toBeNull();
    expect(catalogueCacheKey({ sort: "random" as never }, makes)).toBeNull();
    expect(catalogueCacheKey({ availability: "anything" as never }, makes)).toBeNull();
  });
});
