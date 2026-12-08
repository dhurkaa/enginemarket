// Migration 0005 converts order money from numeric euros to integer cents. This applies the schema as it was
// before (0001–0004), stores an order with awkward amounts, then applies 0005 and checks every value.
// It always runs on its own in-memory database, whatever the other integration tests run on.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDb } from "@/db/runtime.mjs";

interface RawDb {
  query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;
  exec: (text: string) => Promise<void>;
  close: () => Promise<void>;
}

const sql = (name: string) => fs.readFileSync(path.join(process.cwd(), "db", "migrations", name), "utf8");

describe("migration 0005: euros to cents", () => {
  it("converts existing orders, payments and refunds exactly", async () => {
    // An empty url makes the runtime use the embedded database even when DATABASE_URL is set.
    const db = (await createDb({ url: "", pgliteDir: "memory://" })) as RawDb;
    try {
      for (const f of ["0001_init.sql", "0002_orders.sql", "0003_reviews.sql", "0004_hardening.sql"]) await db.exec(sql(f));
      await db.query(`insert into engines (id, sku, slug, manufacturer, engine_code) values ('em-9001', 'SKU-9001', 'test-em-9001', 'BMW', 'B58B30B')`);
      const order = await db.query<{ id: string }>(
        `insert into orders (ref, token_hash, token_enc, status, customer_type, name, email, phone, ship_name, ship_street, ship_postcode, ship_town, ship_country,
           items_gross, items_vat, shipping_gross, shipping_vat, total_gross, refunded_total, payment_method)
         values ('EM-AAAA0001', 'h', 'e', 'paid', 'private', 'A', 'a@example.test', '1', 'A', 'S', '1', 'T', 'SK',
           1999.99, 373.98, 120.50, 22.53, 2120.49, 0.07, 'card') returning id`,
      );
      const id = order.rows[0].id;
      await db.query(
        "insert into order_items (order_id, engine_id, sku, manufacturer, code, title, unit_gross, unit_vat, vat_rate) values ($1, 'em-9001', 'SKU-9001', 'BMW', 'B58B30B', 'BMW B58B30B', 1999.99, 373.98, 0.23)",
        [id],
      );
      const pay = await db.query<{ id: string }>(
        "insert into payments (order_id, provider, status, amount, refunded_amount) values ($1, 'sandbox', 'partially_refunded', 2120.49, 0.07) returning id",
        [id],
      );
      await db.query("insert into payments (order_id, provider, provider_ref, status, amount) values ($1, 'bank_transfer', 'x', 'succeeded', 0.01)", [id]);
      await db.query("insert into refunds (payment_id, order_id, amount, status, actor) values ($1, $2, 0.07, 'succeeded', 'test')", [pay.rows[0].id, id]);
      // An order still waiting for its delivery price: unknown stays unknown.
      await db.query(
        `insert into orders (ref, token_hash, token_enc, status, customer_type, name, email, phone, ship_name, ship_street, ship_postcode, ship_town, ship_country,
           items_gross, items_vat, payment_method)
         values ('EM-AAAA0002', 'h', 'e', 'pending_confirmation', 'private', 'A', 'a@example.test', '1', 'A', 'S', '1', 'T', 'SK', 4920.00, 920.00, 'bank_transfer')`,
      );

      await db.exec(sql("0005_cents_outbox.sql"));

      const o = (
        await db.query<Record<string, number | null>>(
          "select items_gross_cents, items_vat_cents, shipping_gross_cents, shipping_vat_cents, total_gross_cents, refunded_total_cents from orders where ref = 'EM-AAAA0001'",
        )
      ).rows[0];
      expect(o).toEqual({
        items_gross_cents: 199999,
        items_vat_cents: 37398,
        shipping_gross_cents: 12050,
        shipping_vat_cents: 2253,
        total_gross_cents: 212049,
        refunded_total_cents: 7,
      });
      const open = (
        await db.query<Record<string, number | null>>(
          "select items_gross_cents, shipping_gross_cents, total_gross_cents, refunded_total_cents from orders where ref = 'EM-AAAA0002'",
        )
      ).rows[0];
      expect(open).toEqual({ items_gross_cents: 492000, shipping_gross_cents: null, total_gross_cents: null, refunded_total_cents: 0 });
      expect((await db.query("select unit_gross_cents, unit_vat_cents from order_items")).rows[0]).toEqual({ unit_gross_cents: 199999, unit_vat_cents: 37398 });
      expect((await db.query("select amount_cents, refunded_cents from payments order by amount_cents")).rows).toEqual([
        { amount_cents: 1, refunded_cents: null },
        { amount_cents: 212049, refunded_cents: 7 },
      ]);
      expect((await db.query("select amount_cents from refunds")).rows[0]).toEqual({ amount_cents: 7 });
      // The rules that came with the columns still hold.
      await expect(db.query("update orders set items_gross_cents = 0 where ref = 'EM-AAAA0001'")).rejects.toThrow();
      await expect(db.query("update orders set refunded_total_cents = -1 where ref = 'EM-AAAA0001'")).rejects.toThrow();
      // New rows default to nothing refunded.
      expect(
        (await db.query<{ d: string }>("select column_default as d from information_schema.columns where table_name = 'orders' and column_name = 'refunded_total_cents'")).rows[0]
          .d,
      ).toBe("0");
    } finally {
      await db.close();
    }
  });
});
