import { describe, expect, it } from "vitest";
import { applyBulk, BULK_OPS, normCode, planSupplierSheet } from "@/lib/inventory/pricing-rules.mjs";
import { startingPrice, toPublic, publishProblems, verifiedPrice } from "@/lib/inventory/rules";
import { summarise } from "@/lib/inventory/summary";
import { productLd } from "@/lib/seo/structured";
import type { Engine } from "@/lib/inventory/types";

const engine = (over: Partial<Engine> = {}): Engine => ({
  id: "em-0001",
  sku: "EM-0001-B58B30B",
  slug: "b58b30b-bmw-em-0001",
  manufacturer: "BMW",
  code: "B58B30B",
  aliases: [],
  family: "B58 · 3.0 l inline-six turbo",
  listingKind: "complete_engine",
  fuel: "petrol",
  displacementCc: 2998,
  powerKw: 285,
  mileageKm: 0,
  condition: "new",
  testStatus: "tested",
  grade: null,
  stockStatus: "available",
  price: { mode: "on_request", amountEur: null, vatIncluded: null, vatRate: null },
  pricing: { startingPriceCents: null, startingSource: null, startingUpdatedAt: null, startingUpdatedBy: null, supplierCostCents: null, preferredSupplierId: null, notes: null },
  donor: null,
  included: [],
  inspection: null,
  documents: [],
  fitments: [],
  photos: [],
  fieldStatus: { code: "verified", listingKind: "verified" },
  reviewFlags: [],
  clientNotes: null,
  internalNotes: null,
  publication: "published",
  isExample: false,
  reservable: false,
  featured: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  publishedAt: "2026-12-01T00:00:00Z",
  ...over,
});

const withStarting = (cents: number, over: Partial<Engine> = {}) =>
  engine({
    pricing: { ...engine().pricing, startingPriceCents: cents, startingUpdatedBy: "owner@x", startingUpdatedAt: "2026-12-14T00:00:00Z", startingSource: "manual" },
    ...over,
  });

describe("the public starting price", () => {
  it("is shown once an administrator set it, and only then", () => {
    expect(startingPrice(engine())).toBeNull();
    expect(startingPrice(withStarting(920000))).toBe(920000);
    expect(toPublic(withStarting(920000)).startingPriceCents).toBe(920000);
    expect(toPublic(engine()).startingPriceCents).toBeNull();
  });

  it("never shows a zero, negative or broken amount", () => {
    expect(startingPrice(withStarting(0))).toBeNull();
    expect(startingPrice(withStarting(-100))).toBeNull();
    expect(startingPrice(withStarting(12.5))).toBeNull();
  });

  it("steps back when the listing has an exact verified price: the exact price is the price", () => {
    const both = withStarting(920000, {
      price: { mode: "fixed", amountEur: 10200, vatIncluded: true, vatRate: 0.23 },
      fieldStatus: { code: "verified", price: "verified", vat: "verified" },
    });
    expect(verifiedPrice(both)).not.toBeNull();
    expect(startingPrice(both)).toBeNull();
    const pub = toPublic(both);
    expect(pub.price?.amountEur).toBe(10200);
    expect(pub.startingPriceCents).toBeNull();
  });

  it("reaches cards and summaries in euros", () => {
    expect(summarise(toPublic(withStarting(920000))).startingFromEur).toBe(9200);
    expect(summarise(toPublic(engine())).startingFromEur).toBeNull();
  });

  it("blocks publishing a NEW listing that would advertise nothing, and only a new one", () => {
    const never = engine({ publication: "draft", publishedAt: null });
    expect(publishProblems(never).join(" ")).toMatch(/starting price/);
    expect(publishProblems(engine({ publication: "draft", publishedAt: null, pricing: withStarting(920000).pricing }))).toEqual([]);
    // A listing that has been published before may come back as it was: unpublishing to fix a photo must
    // not strand it. The missing-price filter names it instead.
    expect(publishProblems(engine({ publication: "draft" }))).toEqual([]);
    expect(publishProblems(engine())).toEqual([]);
  });
});

describe("structured data", () => {
  const ctx = { base: "https://enginemarket.eu", path: "/engines/x", title: "BMW B58B30B", kind: "Engine assembly", currency: "EUR", seller: "EngineMarket", orderable: false };

  it("marks a starting price as an aggregate 'from' offer and never leaks costs or suppliers", () => {
    const e = toPublic(withStarting(920000, { pricing: { ...withStarting(920000).pricing, supplierCostCents: 700000, notes: "secret margin note" } }));
    const ld = productLd(e, ctx) as { offers?: { "@type": string; lowPrice?: string; price?: string } };
    expect(ld.offers?.["@type"]).toBe("AggregateOffer");
    expect(ld.offers?.lowPrice).toBe("9200.00");
    expect(JSON.stringify(ld)).not.toMatch(/7000|secret|supplier/i);
  });

  it("emits no offer at all without an approved amount", () => {
    expect((productLd(toPublic(engine()), ctx) as { offers?: unknown }).offers).toBeUndefined();
  });
});

describe("bulk price arithmetic", () => {
  const row = { startingCents: 920000, costCents: 700000 };

  it("covers every advertised operation", () => {
    expect(BULK_OPS).toEqual(["increase_pct", "decrease_pct", "increase_eur", "decrease_eur", "set", "copy_cost"]);
    expect(applyBulk("increase_pct", 10, row)).toEqual({ cents: 1012000 });
    expect(applyBulk("decrease_pct", 10, row)).toEqual({ cents: 828000 });
    expect(applyBulk("increase_eur", 150, row)).toEqual({ cents: 935000 });
    expect(applyBulk("decrease_eur", "99.50", row)).toEqual({ cents: 910050 });
    expect(applyBulk("set", "10200", row)).toEqual({ cents: 1020000 });
    expect(applyBulk("copy_cost", 0, row)).toEqual({ cents: 700000 });
    expect(applyBulk("copy_cost", 15, row)).toEqual({ cents: 805000 });
  });

  it("rounds to whole cents", () => {
    expect(applyBulk("increase_pct", 3.333, { startingCents: 9999, costCents: null })).toEqual({ cents: 10332 });
  });

  it("refuses what would not be a price", () => {
    expect(applyBulk("decrease_eur", 10000, row).problem).toMatch(/above zero/);
    expect(applyBulk("decrease_pct", 100, row).problem).toMatch(/above zero/);
    expect(applyBulk("set", -5, row).problem).toMatch(/above zero/);
    expect(applyBulk("set", "abc", row).problem).toBeTruthy();
    expect(applyBulk("increase_pct", 10, { startingCents: null, costCents: null }).problem).toMatch(/no starting price/);
    expect(applyBulk("copy_cost", 10, { startingCents: null, costCents: null }).problem).toMatch(/no supplier cost/);
    expect(applyBulk("nonsense", 10, row).problem).toMatch(/unknown/);
  });
});

describe("reading a supplier price list", () => {
  const engines = [
    { id: "em-0001", code: "B58B30B", aliases: [], manufacturer: "BMW" },
    { id: "em-0002", code: "B58B30A", aliases: ["11002420390"], manufacturer: "BMW" },
    { id: "em-0017", code: "B58B30B", aliases: [], manufacturer: "BMW" },
  ];

  it("matches by normalised code or exact id, and keeps configurations apart", () => {
    const plan = planSupplierSheet("engine_code;configuration;condition;cost_eur\nb58 b30-a;bare;new;7 700\nem-0002;complete;new;8200", [engines[1]]);
    expect(plan).toHaveLength(2);
    expect(plan[0]).toMatchObject({ outcome: "offer", engineId: "em-0002", configuration: "bare", condition: "new", costCents: 770000, ambiguous: false });
    expect(plan[1]).toMatchObject({ outcome: "offer", engineId: "em-0002", configuration: "complete", costCents: 820000 });
    expect(normCode("b58 b30-a")).toBe("B58B30A");
  });

  it("matches aliases such as part numbers", () => {
    const plan = planSupplierSheet("engine_code;cost_eur\n11002420390;7700", engines);
    expect(plan[0]).toMatchObject({ outcome: "offer", engineId: "em-0002", configuration: "unspecified", condition: "unknown" });
  });

  it("flags a code shared by several listings instead of guessing", () => {
    const plan = planSupplierSheet("engine_code;configuration;condition;cost_eur\nB58B30B;bare;new;9200", engines);
    expect(plan).toHaveLength(2);
    for (const p of plan) {
      expect(p.ambiguous).toBe(true);
      expect(p.reviewNote).toMatch(/matches 2 listings/);
    }
  });

  it("refuses rows it cannot read, with the reason, and never invents an amount", () => {
    const plan = planSupplierSheet(
      ["engine_code;configuration;condition;cost_eur", "B58B30A;bare;new;0", "B58B30A;tuned;new;100", "B58B30A;bare;shiny;100", "XYZ123;bare;new;100", ";bare;new;100"].join("\n"),
      engines,
    );
    expect(plan.map((p) => p.outcome)).toEqual(["refused", "refused", "refused", "refused", "refused"]);
    expect(plan[0].text).toMatch(/not an amount above zero/);
    expect(plan[1].text).toMatch(/configuration/);
    expect(plan[2].text).toMatch(/condition/);
    expect(plan[3].text).toMatch(/no listing with code/);
    expect(plan[4].text).toMatch(/no engine code/);
  });

  it("reads refurbished as remanufactured, and keeps the same row from landing twice", () => {
    const plan = planSupplierSheet("engine_code;configuration;condition;cost_eur\nB58B30A;bare;refurbished;4400\nB58B30A;bare;refurbished;4500", engines);
    expect(plan[0]).toMatchObject({ outcome: "offer", condition: "remanufactured", costCents: 440000 });
    expect(plan[1].outcome).toBe("refused");
    expect(plan[1].text).toMatch(/same listing, configuration and condition/);
  });
});
