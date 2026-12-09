import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { centsToDecimal, formatCents, parseEuros, parseRates, priceItem, priceShipping, remainingCents, shippingFromCents, sumCents, toCents, totals } from "@/lib/orders/pricing";
import { verifyStripeSignature } from "@/lib/payments";
import { checkoutSchema, reviewSchema, shortName } from "@/lib/validation";
import { displayCode, formatIban, splitFamily } from "@/lib/format";
import { brandGroups, typeCounts } from "@/lib/inventory/groups";

describe("pricing", () => {
  it("keeps a gross price and extracts the VAT it contains", () => {
    const p = priceItem(4920, true, 0.23);
    expect(p.gross).toBe(492000);
    expect(p.vat).toBe(92000);
  });

  it("adds VAT to a net price", () => {
    const p = priceItem(4000, false, 0.23);
    expect(p.gross).toBe(492000);
    expect(p.vat).toBe(92000);
  });

  it("rounds to whole cents without drifting", () => {
    const p = priceItem(1999.99, true, 0.23);
    expect(p.gross).toBe(199999);
    expect(p.gross - p.vat).toBe(Math.round(199999 / 1.23));
    expect(toCents(0.1 + 0.2)).toBe(30);
  });

  it("refuses a zero price and a VAT rate given in percent", () => {
    expect(() => priceItem(0, true, 0.23)).toThrow();
    expect(() => priceItem(100, true, 23)).toThrow();
  });

  it("leaves the total open while delivery is unconfirmed", () => {
    const items = [priceItem(4920, true, 0.23), priceItem(1230, true, 0.23)];
    const open = totals(items, null);
    expect(open.itemsGross).toBe(615000);
    expect(open.totalGross).toBeNull();
    const ship = priceShipping(123, 0.23);
    expect(ship).toEqual({ gross: 12300, vat: 2300 });
    const closed = totals(items, ship);
    expect(closed.totalGross).toBe(627300);
    expect(closed.totalVat).toBe(115000 + 2300);
  });

  it("reads the delivery price table and reports bad lines instead of guessing", () => {
    expect(parseRates("SK = 120\ncz: 150,50\n\n")).toEqual({ rates: { SK: 120, CZ: 150.5 }, errors: [] });
    expect(parseRates("Slovakia 120\nAT=").errors).toEqual(["Slovakia 120", "AT="]);
  });
});

describe("Stripe webhook signature", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const sign = (t: number, payload = body, key = secret) => `t=${t},v1=${createHmac("sha256", key).update(`${t}.${payload}`).digest("hex")}`;
  const now = Date.now();
  const t = Math.floor(now / 1000);

  it("accepts a correct, fresh signature", () => {
    expect(verifyStripeSignature(sign(t), body, secret, now)).toBe(true);
  });
  it("refuses a changed body, a wrong secret, a stale timestamp and a missing header", () => {
    expect(verifyStripeSignature(sign(t), body.replace("evt_1", "evt_2"), secret, now)).toBe(false);
    expect(verifyStripeSignature(sign(t, body, "whsec_other"), body, secret, now)).toBe(false);
    expect(verifyStripeSignature(sign(t - 3600), body, secret, now)).toBe(false);
    expect(verifyStripeSignature(null, body, secret, now)).toBe(false);
  });
});

describe("checkout schema", () => {
  const ok = {
    customerType: "private",
    name: "Jana Novak",
    email: "jana@garage.example",
    phone: "+421 900 123 456",
    street: "Hlavná 1",
    postcode: "811 01",
    town: "Bratislava",
    country: "SK",
    paymentMethod: "bank_transfer",
    terms: "true",
  };
  it("accepts a complete order and never carries an amount", () => {
    const r = checkoutSchema.safeParse({ ...ok, total: 1 });
    expect(r.success).toBe(true);
    expect(r.success && "total" in r.data).toBe(false);
  });
  it("asks a business for its company name and checks the VAT ID shape", () => {
    expect(checkoutSchema.safeParse({ ...ok, customerType: "business" }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...ok, customerType: "business", company: "Garage s.r.o.", vatId: "SK 2020123456" }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...ok, vatId: "12345" }).success).toBe(false);
  });
  it("requires the terms and a country we deliver to", () => {
    expect(checkoutSchema.safeParse({ ...ok, terms: "" }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...ok, country: "US" }).success).toBe(false);
  });
});

describe("catalogue helpers", () => {
  it("writes Mercedes engine numbers with their dot and leaves other codes alone", () => {
    expect(displayCode("139580")).toBe("139.580");
    expect(displayCode("B58B30B")).toBe("B58B30B");
  });
  it("prints an IBAN in groups of four, whatever spacing it was typed with", () => {
    expect(formatIban("sk31 12000000198742637541")).toBe("SK31 1200 0000 1987 4263 7541");
  });
  it("splits a family line into series and detail", () => {
    expect(splitFamily("B58 · 3.0 l inline-six turbo")).toEqual({ series: "B58", detail: "3.0 l inline-six turbo" });
    expect(splitFamily(null)).toEqual({ series: null, detail: null });
  });
  it("files Mercedes-AMG under Mercedes-Benz and counts product types", () => {
    const g = brandGroups([
      { value: "BMW", count: 9 },
      { value: "Mercedes-Benz", count: 2 },
      { value: "Mercedes-AMG", count: 1 },
    ]);
    expect(g.map((x) => [x.key, x.count])).toEqual([
      ["bmw", 9],
      ["mercedes-benz", 3],
    ]);
    // The group names AMG when it holds AMG listings, and only then.
    expect(g.map((x) => x.label)).toEqual(["BMW / BMW Group", "Mercedes-Benz / AMG"]);
    expect(brandGroups([{ value: "Mercedes-Benz", count: 2 }])[0].label).toBe("Mercedes-Benz");
    expect(
      typeCounts([
        { value: "complete_engine", count: 8 },
        { value: "components", count: 2 },
        { value: "crankshaft", count: 1 },
      ]),
    ).toEqual({ assembly: 8, components: 3 });
  });
});

describe("reviews", () => {
  const ok = { rating: "5", body: "Engine arrived on a pallet, exactly as photographed.", displayName: "Jana N.", consent: "on" };

  it("accepts a complete review and reads the rating as a number", () => {
    const r = reviewSchema.safeParse(ok);
    expect(r.success && r.data.rating).toBe(5);
  });

  it("needs a rating from 1 to 5, ten characters, a name and consent", () => {
    for (const bad of [{ rating: "0" }, { rating: "6" }, { rating: "4.5" }, { body: "Great" }, { displayName: "  " }, { consent: "" }]) {
      expect(reviewSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
  });

  it("suggests first name and initial", () => {
    expect(shortName("Jana Nováková")).toBe("Jana N.");
    expect(shortName("  Peter  van der  berg ")).toBe("Peter B.");
    expect(shortName("Cher")).toBe("Cher");
  });
});

describe("cents", () => {
  it("reads amounts as people type them, into whole cents", () => {
    expect(parseEuros("120")).toBe(12000);
    expect(parseEuros("120,5")).toBe(12050);
    expect(parseEuros("1 234,50")).toBe(123450);
    expect(parseEuros("€ 99.99")).toBe(9999);
    expect(parseEuros("0")).toBe(0);
    // 0.1 + 0.2 style traps never arise: nothing is multiplied as a fraction.
    expect(parseEuros("0.07")).toBe(7);
    expect(parseEuros("1999.99")).toBe(199999);
  });

  it("refuses what is not an amount", () => {
    for (const bad of ["", "abc", "-5", "1.234", "12.5.0", "1e3", "5,", "12,345"]) expect(parseEuros(bad), bad).toBeNull();
  });

  it("formats order money with its cents, always", () => {
    expect(formatCents(123000)).toBe("€1,230.00");
    expect(formatCents(7)).toBe("€0.07");
    expect(centsToDecimal(12050)).toBe("120.50");
  });

  it("adds, subtracts and splits VAT in cents", () => {
    expect(sumCents([199999, 12050])).toBe(212049);
    expect(remainingCents(212049, 7)).toBe(212042);
    expect(remainingCents(500, null)).toBe(500);
    expect(shippingFromCents(12300, 0.23)).toEqual({ gross: 12300, vat: 2300 });
    expect(() => shippingFromCents(12.5, 0.23)).toThrow();
    expect(priceShipping(123, 0.23)).toEqual(shippingFromCents(12300, 0.23));
  });
});
