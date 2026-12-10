// Demo listings in a real shop's database: they must stay invisible and unorderable whatever is done to them,
// and the demo seeder must refuse to put them there. Runs against PGlite in memory, or PostgreSQL when
// TEST_DATABASE_URL is set. (Demo mode itself, on its own database, is exercised by tests/demo.spec.ts.)
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";

let db: Db;
const ID = "em-9901";

beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db = await (await import("@/lib/db")).getDb();
});
afterAll(async () => {
  await db.query("delete from engines where id = $1", [ID]);
});

describe("demo listings and real data", () => {
  it("the seeder refuses a database that holds real listings, and a real database holds no demo listing", async () => {
    const { seedDemo } = await import("@/db/runtime.mjs");
    expect((await db.query<{ n: number }>("select count(*)::int as n from engines where is_demo")).rows[0].n).toBe(0);
    const before = (await db.query<{ n: number }>("select count(*)::int as n from engines")).rows[0].n;
    expect(before).toBeGreaterThan(0);
    await expect(seedDemo(db)).rejects.toThrow(/not loaded into a database that holds \d+ real listing/);
    expect((await db.query<{ n: number }>("select count(*)::int as n from engines")).rows[0].n).toBe(before);
  });

  it("the schema itself keeps a demo listing an example record", async () => {
    // A real listing cannot be turned into a demo listing that is not an example…
    await expect(db.query("update engines set is_demo = true where id = 'em-0001'")).rejects.toThrow(/engines_demo_is_example|check constraint/i);
    // …and a demo listing cannot lose the example mark.
    await db.query(
      `insert into engines (id, sku, slug, manufacturer, engine_code, search_codes, family, listing_kind, stock_status, price_mode, price_eur, vat_included, vat_rate,
                            field_status, publication, is_example, is_demo, published_at)
       values ($1, 'DEMO-9901', 'demo-test-em-9901', 'Demo Motors', 'DEMO-TEST', 'DEMOTEST', 'Demo · test (fictional)', 'complete_engine', 'available', 'fixed', 1000, true, 0.23,
               '{"price":"verified","vat":"verified","code":"verified"}', 'published', true, true, now())`,
      [ID],
    );
    await expect(db.query("update engines set is_example = false where id = $1", [ID])).rejects.toThrow(/engines_demo_is_example|check constraint/i);
    expect((await db.query<{ is_example: boolean; is_demo: boolean }>("select is_example, is_demo from engines where id = $1", [ID])).rows[0]).toEqual({
      is_example: true,
      is_demo: true,
    });
  });

  it("in a shop a demo listing is never public, never orderable, and cannot be published or un-marked from the admin", async () => {
    const repo = await import("@/lib/inventory/repo");
    const { publishProblems, isPublic } = await import("@/lib/inventory/rules");
    const { orderableRecord } = await import("@/lib/orders/eligibility");
    const { readSettings } = await import("@/lib/settings");

    // Published, in stock, verified price: everything a real listing needs to be on sale. Still nowhere.
    expect(await repo.getPublicEngineById(ID)).toBeNull();
    expect(await repo.getPublicEngineBySlug("demo-test-em-9901")).toBeNull();
    expect((await repo.queryPublicStock({ q: "DEMO" })).total).toBe(0);
    expect((await repo.getPublicEnginesByIds([ID, "em-0001"])).map((e) => e.id)).toEqual(["em-0001"]);
    expect((await repo.getFacets()).makes.some((m) => m.value === "Demo Motors")).toBe(false);
    expect((await repo.publicSlugs()).some((s) => s.id === ID)).toBe(false);

    const e = (await repo.getEngineForAdmin(ID))!;
    expect(e).toMatchObject({ isDemo: true, isExample: true, publication: "published" });
    expect(isPublic(e)).toBe(false);
    expect(publishProblems(e)).toContain("This is a demo listing, invented for showing the shop. It can never be published as stock.");
    await db.query("insert into settings (key, value) values ('ordering', $1) on conflict (key) do update set value = excluded.value", [
      JSON.stringify({ enabled: true, confirmBeforePayment: false, holdHours: 72, shippingVatRate: 0.23, rates: { SK: 100 }, homeCountry: "SK", foreignConsumerVat: "origin" }),
    ]);
    await db.query("insert into settings (key, value) values ('bank', $1) on conflict (key) do update set value = excluded.value", [
      JSON.stringify({ holder: "Test", iban: "SK3112000000198742637541", bic: "TATRSKBX", bankName: "Test Bank" }),
    ]);
    expect(orderableRecord(e, await readSettings(db))).toBe("not_public");
    const svc = await import("@/lib/orders/service");
    const buyer = {
      customerType: "private" as const,
      name: "A",
      email: "a@example.test",
      phone: "+421900000000",
      company: "",
      vatId: "",
      shipName: "",
      street: "S 1",
      postcode: "1",
      town: "T",
      country: "SK",
      vin: "",
      vehicle: "",
      notes: "",
      paymentMethod: "bank_transfer" as const,
      acceptTerms: true as const,
    };
    await expect(svc.placeOrder(buyer as never, [ID], { ipHash: "t", origin: "https://enginemarket.test" })).rejects.toBeInstanceOf(svc.OrderError);
    expect((await db.query("select 1 from allocations where engine_id = $1", [ID])).rows).toHaveLength(0);

    // Saving it from the editor with "example" unticked leaves it an example record.
    // The editor sends the listing back without what the server keeps itself (dates, photographs, the demo mark).
    const input: Record<string, unknown> = { ...e, isExample: false, fitments: [] };
    for (const k of ["photos", "createdAt", "updatedAt", "publishedAt", "isDemo"]) delete input[k];
    await repo.saveEngine(input as never);
    expect((await db.query<{ is_example: boolean; is_demo: boolean }>("select is_example, is_demo from engines where id = $1", [ID])).rows[0]).toEqual({
      is_example: true,
      is_demo: true,
    });
    expect(await repo.getPublicEngineById(ID)).toBeNull();

    // The price sheet will not price it either.
    const { importPriceSheet } = await import("@/lib/inventory/price-import");
    const sheet = await importPriceSheet(`id;price_eur;in_stock;vat_included;vat_rate_percent\n${ID};500;yes;yes;23`, "ana@shop.example", true);
    expect(sheet).toMatchObject({ changes: 0, refused: 1, applied: false });
    expect(sheet.lines[0].text).toContain("example record");
  });
});
