// Regression tests for the payment and stock findings of the security audit (CRYSTALLIZATION.md, "Security").
// They run the real order service against a real database engine: PGlite in memory by default, PostgreSQL
// when TEST_DATABASE_URL is set. On PGlite transactions run one at a time, so the "at the same time" tests
// check that the outcome is correct in every order; on PostgreSQL they also exercise the row locks.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import type { PaymentEvent } from "@/lib/payments";

type Svc = typeof import("@/lib/orders/service");
let svc: Svc;
let db: Db;
let n = 0;

const buyer = (over: Partial<Parameters<Svc["placeOrder"]>[0]> = {}) => ({
  customerType: "private" as const,
  name: "Test Buyer",
  email: "buyer@example.test",
  phone: "+421900000000",
  company: "",
  vatId: "",
  shipName: "",
  street: "Hlavna 1",
  postcode: "81101",
  town: "Bratislava",
  country: "SK",
  vin: "",
  vehicle: "",
  notes: "",
  paymentMethod: "card" as const,
  ...over,
});
const meta = { ipHash: "integration", origin: "https://enginemarket.test" };

/** Puts a listing on sale with a verified price, and clears any hold on it. */
async function sellable(id: string, price = 4920) {
  await db.query("delete from allocations where engine_id = $1", [id]);
  await db.query("update reservations set status = 'cancelled' where engine_id = $1", [id]);
  await db.query(
    `update engines set price_mode = 'fixed', price_eur = $2, vat_included = true, vat_rate = 0.23, stock_status = 'available',
       publication = 'published', is_example = false, field_status = field_status || '{"price":"verified","vat":"verified"}'::jsonb, updated_at = now()
     where id = $1`,
    [id, price],
  );
}

async function place(id: string, over: Partial<Parameters<Svc["placeOrder"]>[0]> = {}) {
  const r = await svc.placeOrder(buyer(over), [id], meta);
  const order = (await db.query<{ id: string }>("select id from orders where ref = $1", [r.ref])).rows[0];
  return { ...r, id: order.id };
}

const order = async (id: string) => (await svc.getOrderById(id))!;
const openPayment = async (orderId: string) => (await order(orderId)).payments.find((p) => p.status === "pending")!;
const ev = (p: { provider_ref: string | null; amount: number }, outcome: PaymentEvent["outcome"] = "succeeded", over: Partial<PaymentEvent> = {}): PaymentEvent => ({
  eventId: `evt_test_${++n}`,
  outcome,
  providerRef: p.provider_ref,
  intentRef: `sbx_pi_${p.provider_ref}`,
  amountCents: Math.round(p.amount * 100),
  currency: "EUR",
  ...over,
});
async function pay(orderId: string) {
  const p = await openPayment(orderId);
  expect(await svc.applyPaymentEvent("sandbox", ev(p))).toBe("applied");
  return p;
}
async function expireNow(orderId: string) {
  await db.query("update orders set expires_at = now() - interval '1 minute' where id = $1", [orderId]);
  await svc.expireStale(true);
}

beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db = await (await import("@/lib/db")).getDb();
  svc = await import("@/lib/orders/service");
  const upsert = "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value";
  await db.query(upsert, [
    "ordering",
    JSON.stringify({
      enabled: true,
      confirmBeforePayment: false,
      holdHours: 72,
      shippingVatRate: 0.23,
      rates: { SK: 100, CZ: 120 },
      homeCountry: "SK",
      foreignConsumerVat: "origin",
    }),
  ]);
  await db.query(upsert, ["bank", JSON.stringify({ holder: "EngineMarket Test", iban: "SK3112000000198742637541", bic: "TATRSKBX", bankName: "Test Bank" })]);
  // A switch the tests use to make a transaction fail half way, on PGlite and PostgreSQL alike.
  await db.query("create table if not exists test_faults (name text primary key)");
  await db.query(`create or replace function test_fault() returns trigger language plpgsql as $$
    begin
      if exists (select 1 from test_faults where name = 'orders_update') then raise exception 'injected failure'; end if;
      return new;
    end $$`);
  await db.query("drop trigger if exists test_fault_orders on orders");
  await db.query("create trigger test_fault_orders before update on orders for each row execute function test_fault()");
});

describe("checkout sessions (audit 1)", () => {
  it("reuses the open checkout page instead of opening a second one", async () => {
    await sellable("em-0001");
    const o = await place("em-0001");
    expect(o.next).toMatch(/^\/pay\/sandbox\/sbx_/);
    const again = await svc.startPayment(await order(o.id), meta.origin);
    expect(again).toBe(o.next);
    const pending = (await order(o.id)).payments.filter((p) => p.status === "pending");
    expect(pending).toHaveLength(1);
  });

  it("never holds two open checkouts for one order, however many clicks arrive together", async () => {
    await sellable("em-0002");
    const o = await place("em-0002");
    const full = await order(o.id);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => svc.startPayment(full, meta.origin)));
    for (const r of results) if (r.status === "rejected") expect((r.reason as { code?: string }).code).toBe("busy");
    const rows = (await db.query<{ n: number }>("select count(*)::int as n from payments where order_id = $1 and status = 'pending'", [o.id])).rows[0];
    expect(rows.n).toBe(1);
  });

  it("enforces one open checkout per order in the database itself", async () => {
    await sellable("em-0003");
    const o = await place("em-0003");
    await expect(db.query("insert into payments (order_id, provider, status, amount) values ($1, 'sandbox', 'pending', 1)", [o.id])).rejects.toThrow();
  });
});

describe("webhooks (audit 2)", () => {
  it("applies a retried delivery after the first attempt failed half way", async () => {
    await sellable("em-0004");
    const o = await place("em-0004");
    const p = await openPayment(o.id);
    const event = ev(p);
    await db.query("insert into test_faults (name) values ('orders_update')");
    try {
      await expect(svc.applyPaymentEvent("sandbox", event)).rejects.toThrow(/injected failure/);
    } finally {
      await db.query("delete from test_faults");
    }
    expect((await order(o.id)).status).toBe("awaiting_payment");
    // Before the fix the event id was already stored and the retry was ignored as a duplicate.
    expect(await svc.applyPaymentEvent("sandbox", event)).toBe("applied");
    expect((await order(o.id)).status).toBe("paid");
  });

  it("acknowledges a repeated delivery without applying it twice", async () => {
    await sellable("em-0005");
    const o = await place("em-0005");
    const p = await openPayment(o.id);
    const e = ev(p);
    expect(await svc.applyPaymentEvent("sandbox", e)).toBe("applied");
    expect(await svc.applyPaymentEvent("sandbox", e)).toBe("duplicate");
    const paid = await order(o.id);
    expect(paid.events.filter((x) => x.type === "paid")).toHaveLength(1);
  });

  it("never treats a different amount as paid", async () => {
    await sellable("em-0017");
    const o = await place("em-0017");
    const p = await openPayment(o.id);
    await svc.applyPaymentEvent("sandbox", ev(p, "succeeded", { amountCents: 100 }));
    const after = await order(o.id);
    expect(after.status).toBe("awaiting_payment");
    expect(after.attention).toContain("payment_mismatch");
  });
});

describe("payment, cancellation and expiry racing (audit 3, 4, 5, 6)", () => {
  it("accepts a late payment when the engine is still free", async () => {
    await sellable("em-0019");
    const o = await place("em-0019");
    const p = await openPayment(o.id);
    await expireNow(o.id);
    expect((await order(o.id)).status).toBe("expired");
    await svc.applyPaymentEvent("sandbox", ev(p));
    const after = await order(o.id);
    expect(after.status).toBe("paid");
    expect(after.events.map((e) => e.type)).toContain("paid_after_expiry");
    const held = await db.query("select 1 from allocations where engine_id = 'em-0019' and order_id = $1", [o.id]);
    expect(held.rows).toHaveLength(1);
  });

  it("flags a late payment for refund when someone else has the engine", async () => {
    await sellable("em-0020");
    const first = await place("em-0020");
    const p = await openPayment(first.id);
    await expireNow(first.id);
    const second = await place("em-0020", { email: "second@example.test" });
    await pay(second.id);
    await svc.applyPaymentEvent("sandbox", ev(p));
    const late = await order(first.id);
    expect(late.status).toBe("expired");
    expect(late.attention).toContain("refund_due");
    expect((await order(second.id)).status).toBe("paid");
  });

  it("flags a payment that arrives after cancellation, and the refund clears it", async () => {
    await sellable("em-0021");
    const o = await place("em-0021");
    const p = await openPayment(o.id);
    await svc.cancelOrder(o.id, "customer", "changed my mind");
    await svc.applyPaymentEvent("sandbox", ev(p));
    let after = await order(o.id);
    expect(after.status).toBe("cancelled");
    expect(after.attention).toEqual(["refund_due"]);
    await svc.refundOrder(o.id, "finance@example.test", { amountEur: null, restock: false, note: "" });
    after = await order(o.id);
    expect(after.attention).toEqual([]);
    expect(after.refunds.map((r) => r.status)).toEqual(["succeeded"]);
    expect(after.payments.find((x) => x.id === p.id)!.status).toBe("refunded");
  });

  it("cancel and payment at the same moment end in one consistent state", async () => {
    for (let round = 0; round < 4; round++) {
      await sellable("em-0024");
      const o = await place("em-0024");
      const p = await openPayment(o.id);
      const tasks = [svc.cancelOrder(o.id, "customer", ""), svc.applyPaymentEvent("sandbox", ev(p))];
      if (round % 2) tasks.reverse();
      await Promise.allSettled(tasks);
      const after = await order(o.id);
      const held = (await db.query("select 1 from allocations where order_id = $1", [o.id])).rows.length;
      if (after.status === "paid") {
        expect(held).toBe(1);
        expect(after.attention).toEqual([]);
      } else {
        expect(after.status).toBe("cancelled");
        expect(held).toBe(0);
        expect(after.attention).toContain("refund_due");
      }
    }
  });

  it("flags a second payment on an order that is already paid (audit 1, duplicate payment)", async () => {
    await sellable("em-0001");
    const o = await place("em-0001");
    const first = await openPayment(o.id);
    // The buyer opened a second page (another device); both get paid.
    await db.query("update payments set status = 'superseded' where id = $1", [first.id]);
    await svc.startPayment(await order(o.id), meta.origin);
    const second = await openPayment(o.id);
    await svc.applyPaymentEvent("sandbox", ev(second));
    await svc.applyPaymentEvent("sandbox", ev(first));
    let after = await order(o.id);
    expect(after.status).toBe("paid");
    expect(after.attention).toContain("duplicate_payment");
    await svc.refundOrder(o.id, "finance@example.test", { amountEur: null, restock: false, note: "", paymentId: first.id });
    after = await order(o.id);
    expect(after.status).toBe("paid");
    expect(after.attention).toEqual([]);
  });
});

describe("refunds (audit 7, 27)", () => {
  it("refunds in parts and closes the order only when everything is back", async () => {
    await sellable("em-0002", 1000);
    const o = await place("em-0002");
    await pay(o.id);
    const total = (await order(o.id)).total_gross!;
    await svc.refundOrder(o.id, "finance@example.test", { amountEur: 100, restock: false, note: "damaged bracket" });
    let after = await order(o.id);
    expect(after.status).toBe("paid");
    expect(after.refunded_total).toBe(100);
    expect(after.payments[0].status).toBe("partially_refunded");
    await expect(svc.refundOrder(o.id, "finance@example.test", { amountEur: total, restock: false, note: "" })).rejects.toMatchObject({ code: "invalid" });
    await svc.refundOrder(o.id, "finance@example.test", { amountEur: null, restock: true, note: "" });
    after = await order(o.id);
    expect(after.status).toBe("refunded");
    expect(after.refunded_total).toBeCloseTo(total, 2);
    expect(after.refunds.reduce((s, r) => s + (r.status === "succeeded" ? r.amount : 0), 0)).toBeCloseTo(total, 2);
    expect((await db.query("select 1 from allocations where order_id = $1", [o.id])).rows).toHaveLength(0);
  });

  it("records a refused refund, books nothing, and flags the order", async () => {
    await sellable("em-0003");
    const o = await place("em-0003");
    await pay(o.id);
    process.env.PAYMENTS_SANDBOX_FAIL_REFUNDS = "true";
    try {
      await expect(svc.refundOrder(o.id, "finance@example.test", { amountEur: null, restock: false, note: "" })).rejects.toMatchObject({ code: "payment" });
    } finally {
      delete process.env.PAYMENTS_SANDBOX_FAIL_REFUNDS;
    }
    let after = await order(o.id);
    expect(after.status).toBe("paid");
    expect(after.refunded_total).toBe(0);
    expect(after.refunds.map((r) => r.status)).toEqual(["failed"]);
    expect(after.attention).toContain("refund_failed");
    await svc.refundOrder(o.id, "finance@example.test", { amountEur: null, restock: false, note: "" });
    after = await order(o.id);
    expect(after.status).toBe("refunded");
    expect(after.attention).toEqual([]);
  });

  it("two refund clicks at once pay back once", async () => {
    await sellable("em-0004");
    const o = await place("em-0004");
    await pay(o.id);
    const total = (await order(o.id)).total_gross!;
    await Promise.allSettled([
      svc.refundOrder(o.id, "a@example.test", { amountEur: null, restock: false, note: "" }),
      svc.refundOrder(o.id, "b@example.test", { amountEur: null, restock: false, note: "" }),
    ]);
    const after = await order(o.id);
    const succeeded = after.refunds.filter((r) => r.status === "succeeded");
    expect(succeeded).toHaveLength(1);
    expect(succeeded[0].amount).toBeCloseTo(total, 2);
  });

  it("books a refund made in the provider's dashboard from the webhook", async () => {
    await sellable("em-0005");
    const o = await place("em-0005");
    const p = await pay(o.id);
    await svc.applyPaymentEvent("sandbox", ev(p, "refunded", { providerRef: null, amountCents: 5000 }));
    const after = await order(o.id);
    expect(after.refunded_total).toBe(50);
    expect(after.payments[0].status).toBe("partially_refunded");
    expect(after.refunds[0].actor).toBe("provider:sandbox");
  });
});

describe("stock (audit 9, 26)", () => {
  it("two buyers ordering the same engine at once: exactly one gets it", async () => {
    await sellable("em-0017");
    const results = await Promise.allSettled([place("em-0017"), place("em-0017", { email: "two@example.test" }), place("em-0017", { email: "three@example.test" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect((r.reason as { code?: string }).code).toBe("unavailable");
  });

  it("a quote hold and an order share one allocation: neither can take the other's unit", async () => {
    await sellable("em-0019");
    const { holdUnchecked } = await import("@/lib/reservations");
    await holdUnchecked("em-0019", 48);
    await expect(place("em-0019")).rejects.toMatchObject({ code: "unavailable" });
    await db.query("update reservations set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 hours' where engine_id = 'em-0019' and status = 'active'");
    const o = await place("em-0019");
    expect((await order(o.id)).status).toBe("awaiting_payment");
    await expect(holdUnchecked("em-0019", 48)).rejects.toMatchObject({ reason: "held" });
  });

  it("refuses an order whose prices changed after the buyer saw them", async () => {
    await sellable("em-0020", 2000);
    await expect(place("em-0020", { expectedItemsCents: 100 })).rejects.toMatchObject({ code: "changed" });
    const ok = await place("em-0020", { expectedItemsCents: 200000 });
    expect(ok.ref).toMatch(/^EM-/);
  });
});

describe("bank transfers (audit 28)", () => {
  it("keeps the account a customer was given when the settings change later", async () => {
    await sellable("em-0021");
    const o = await place("em-0021", { paymentMethod: "bank_transfer" });
    await db.query("update settings set value = jsonb_set(value, '{iban}', '\"SK0000000000000000000000\"') where key = 'bank'");
    const bank = await svc.bankFor(await order(o.id));
    expect(bank?.iban).toBe("SK3112000000198742637541");
  });

  it("accepts a transfer that arrives after the hold ran out if the engine is still free", async () => {
    await sellable("em-0024");
    const o = await place("em-0024", { paymentMethod: "bank_transfer" });
    await expireNow(o.id);
    await svc.markPaidByTransfer(o.id, "finance@example.test", `stmt-${n++}`);
    expect((await order(o.id)).status).toBe("paid");
  });
});
