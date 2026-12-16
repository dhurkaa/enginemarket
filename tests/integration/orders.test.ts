// Regression tests for the payment and stock findings of the security audit (CRYSTALLIZATION.md, "Security").
// They run the real order service against a real database engine: PGlite in memory by default, PostgreSQL
// when TEST_DATABASE_URL is set. On PGlite transactions run one at a time, so the "at the same time" tests
// check that the outcome is correct in every order; on PostgreSQL they also exercise the row locks.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import type { PaymentEvent } from "@/lib/payments";
import { sumCents } from "@/lib/orders/pricing";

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
const ev = (p: { provider_ref: string | null; amount_cents: number }, outcome: PaymentEvent["outcome"] = "succeeded", over: Partial<PaymentEvent> = {}): PaymentEvent => ({
  eventId: `evt_test_${++n}`,
  outcome,
  providerRef: p.provider_ref,
  intentRef: `sbx_pi_${p.provider_ref}`,
  amountCents: p.amount_cents,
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
    await expect(db.query("insert into payments (order_id, provider, status, amount_cents) values ($1, 'sandbox', 'pending', 1)", [o.id])).rejects.toThrow();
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
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: false, note: "" });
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
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: false, note: "", paymentId: first.id });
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
    const total = (await order(o.id)).total_gross_cents!;
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: 10000, restock: false, note: "damaged bracket" });
    let after = await order(o.id);
    expect(after.status).toBe("paid");
    expect(after.refunded_total_cents).toBe(10000);
    expect(after.payments[0].status).toBe("partially_refunded");
    await expect(svc.refundOrder(o.id, "finance@example.test", { amountCents: total, restock: false, note: "" })).rejects.toMatchObject({ code: "invalid" });
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: true, note: "" });
    after = await order(o.id);
    expect(after.status).toBe("refunded");
    expect(after.refunded_total_cents).toBe(total);
    expect(sumCents(after.refunds.filter((r) => r.status === "succeeded").map((r) => r.amount_cents))).toBe(total);
    expect((await db.query("select 1 from allocations where order_id = $1", [o.id])).rows).toHaveLength(0);
  });

  it("records a refused refund, books nothing, and flags the order", async () => {
    await sellable("em-0003");
    const o = await place("em-0003");
    await pay(o.id);
    process.env.PAYMENTS_SANDBOX_FAIL_REFUNDS = "true";
    try {
      await expect(svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: false, note: "" })).rejects.toMatchObject({ code: "payment" });
    } finally {
      delete process.env.PAYMENTS_SANDBOX_FAIL_REFUNDS;
    }
    let after = await order(o.id);
    expect(after.status).toBe("paid");
    expect(after.refunded_total_cents).toBe(0);
    expect(after.refunds.map((r) => r.status)).toEqual(["failed"]);
    expect(after.attention).toContain("refund_failed");
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: false, note: "" });
    after = await order(o.id);
    expect(after.status).toBe("refunded");
    expect(after.attention).toEqual([]);
  });

  it("two refund clicks at once pay back once", async () => {
    await sellable("em-0004");
    const o = await place("em-0004");
    await pay(o.id);
    const total = (await order(o.id)).total_gross_cents!;
    await Promise.allSettled([
      svc.refundOrder(o.id, "a@example.test", { amountCents: null, restock: false, note: "" }),
      svc.refundOrder(o.id, "b@example.test", { amountCents: null, restock: false, note: "" }),
    ]);
    const after = await order(o.id);
    const succeeded = after.refunds.filter((r) => r.status === "succeeded");
    expect(succeeded).toHaveLength(1);
    expect(succeeded[0].amount_cents).toBe(total);
  });

  it("books a refund made in the provider's dashboard from the webhook", async () => {
    await sellable("em-0005");
    const o = await place("em-0005");
    const p = await pay(o.id);
    await svc.applyPaymentEvent("sandbox", ev(p, "refunded", { providerRef: null, amountCents: 5000 }));
    const after = await order(o.id);
    expect(after.refunded_total_cents).toBe(5000);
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

describe("money is whole cents (item 6)", () => {
  it("stores and returns integers, and the total is the sum of its parts", async () => {
    await sellable("em-0001", 1999.99);
    const o = await order((await place("em-0001")).id);
    for (const v of [
      o.items_gross_cents,
      o.items_vat_cents,
      o.shipping_gross_cents,
      o.shipping_vat_cents,
      o.total_gross_cents,
      o.items[0].unit_gross_cents,
      o.payments[0].amount_cents,
    ]) {
      expect(Number.isInteger(v)).toBe(true);
    }
    expect(o.items_gross_cents).toBe(199999);
    expect(o.shipping_gross_cents).toBe(10000);
    expect(o.total_gross_cents).toBe(209999);
    expect(o.payments[0].amount_cents).toBe(209999);
    const cols = await db.query<{ column_name: string; data_type: string }>(
      "select column_name, data_type from information_schema.columns where table_name in ('orders','order_items','payments','refunds') and column_name like '%cents'",
    );
    expect(cols.rows.length).toBe(11);
    expect(cols.rows.every((c) => c.data_type === "integer")).toBe(true);
    await svc.cancelOrder(o.id, "customer", "");
  });

  it("refuses a refund that is not a whole number of cents", async () => {
    await sellable("em-0002", 500);
    const o = await place("em-0002");
    await pay(o.id);
    await expect(svc.refundOrder(o.id, "finance@example.test", { amountCents: 10.5, restock: false, note: "" })).rejects.toMatchObject({ code: "invalid" });
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: true, note: "" });
  });
});

describe("mail outbox (item 7)", () => {
  const mails = async (orderId: string) =>
    (
      await db.query<{ kind: string; audience: string; status: string; attempts: number; to_addr: string; last_error: string | null }>(
        "select kind, audience, status, attempts, to_addr, last_error from mail_outbox where entity = 'order' and entity_id = $1 order by created_at, audience",
        [orderId],
      )
    ).rows;

  it("queues the customer and team mails with the order, and records what happened to each", async () => {
    await sellable("em-0003");
    const o = await place("em-0003");
    const queued = await mails(o.id);
    expect(queued.map((m) => `${m.kind}:${m.audience}`).sort()).toEqual(["placed:business", "placed:customer"]);
    // No mail provider in tests: nothing can be sent, and that is recorded rather than retried forever.
    expect(queued.every((m) => m.status === "skipped")).toBe(true);
    const events = (await order(o.id)).events.filter((e) => e.type === "mail_placed");
    expect(events.map((e) => Object.keys(e.data)[0]).sort()).toEqual(["business", "customer"]);
    await svc.cancelOrder(o.id, "customer", "");
    expect((await mails(o.id)).filter((m) => m.kind === "cancelled")).toHaveLength(2);
  });

  it("queues nothing when the order itself is not stored", async () => {
    await sellable("em-0004");
    const before = (await db.query<{ n: number }>("select count(*)::int as n from mail_outbox")).rows[0].n;
    await db.query("update engines set stock_status = 'reserved' where id = 'em-0004'");
    await expect(place("em-0004")).rejects.toMatchObject({ code: "unavailable" });
    expect((await db.query<{ n: number }>("select count(*)::int as n from mail_outbox")).rows[0].n).toBe(before);
  });

  it("a mail written in a transaction that fails is not left behind", async () => {
    const { enqueueMail } = await import("@/lib/outbox");
    await expect(
      db.transaction(async (tx) => {
        await enqueueMail(tx, { entity: "system", entityId: null, kind: "probe", audience: "business", to: "team@example.test", subject: "probe", text: "probe" });
        throw new Error("crash before commit");
      }),
    ).rejects.toThrow("crash before commit");
    expect((await db.query("select 1 from mail_outbox where kind = 'probe'")).rows).toHaveLength(0);
  });

  it("sends each mail with two parts: the stored text, and a branded HTML version of the same content", async () => {
    const net = await import("node:net");
    // A stand-in mail server on this machine: it accepts what the outbox hands over and keeps it for reading.
    const received: string[] = [];
    const server = net.createServer((sock) => {
      let buf = "";
      let inData = false;
      sock.write("220 stand-in ESMTP\r\n");
      sock.on("data", (chunk) => {
        buf += chunk.toString("latin1");
        for (;;) {
          if (inData) {
            const end = buf.indexOf("\r\n.\r\n");
            if (end < 0) return;
            received.push(buf.slice(0, end));
            buf = buf.slice(end + 5);
            inData = false;
            sock.write("250 kept\r\n");
            continue;
          }
          const i = buf.indexOf("\r\n");
          if (i < 0) return;
          const cmd = buf.slice(0, i).slice(0, 4).toUpperCase();
          buf = buf.slice(i + 2);
          if (cmd === "DATA") {
            inData = true;
            sock.write("354 go on\r\n");
          } else if (cmd === "QUIT") {
            sock.end("221 bye\r\n");
            return;
          } else sock.write("250 ok\r\n");
        }
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as { port: number }).port;

    // One part of a mail as its reader gets it: transfer encoding undone, bytes read as UTF-8.
    const decode = (part: string) => {
      const [head, ...rest] = part.split("\r\n\r\n");
      const body = rest.join("\r\n\r\n");
      const enc = /content-transfer-encoding:\s*(\S+)/i.exec(head)?.[1].toLowerCase() ?? "7bit";
      const bytes =
        enc === "base64"
          ? Buffer.from(body.replace(/\s+/g, ""), "base64")
          : enc === "quoted-printable"
            ? Buffer.from(
                body.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))),
                "latin1",
              )
            : Buffer.from(body, "latin1");
      return { type: /content-type:\s*([^;\s]+)/i.exec(head)?.[1].toLowerCase() ?? "", text: bytes.toString("utf8").replace(/\r\n/g, "\n") };
    };

    await sellable("em-0006");
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = String(port);
    process.env.MAIL_TO = "team@example.test";
    try {
      const o = await place("em-0006", { name: "Jana Nováková", email: "jana.html@example.test", paymentMethod: "bank_transfer", locale: "sk" });
      const { deliverOutbox } = await import("@/lib/outbox");
      await deliverOutbox();
      const stored = (
        await db.query<{ audience: string; status: string; mode: string; subject: string; body: string }>(
          "select audience, status, mode, subject, body from mail_outbox where entity = 'order' and entity_id = $1 and kind = 'placed' order by audience",
          [o.id],
        )
      ).rows;
      expect(stored.map((m) => `${m.audience}:${m.status}:${m.mode}`)).toEqual(["business:sent:smtp", "customer:sent:smtp"]);
      expect(received).toHaveLength(2);

      const raw = received.find((r) => /^To: jana\.html@example\.test/im.test(r))!;
      const boundary = /content-type:\s*multipart\/alternative;\s*boundary="?([^"\r\n]+)"?/i.exec(raw)?.[1];
      expect(boundary, "the mail is multipart/alternative").toBeTruthy();
      const parts = raw
        .split(`--${boundary}`)
        .slice(1, -1)
        .map((part) => decode(part.replace(/^\r\n/, "").replace(/\r\n$/, "")));
      // The plain text first, then the HTML: a mail program shows the last part it can.
      expect(parts.map((part) => part.type)).toEqual(["text/plain", "text/html"]);

      const customer = stored.find((m) => m.audience === "customer")!;
      const [plain, html] = parts;
      // The text part is the stored mail, to the letter.
      expect(plain.text.trim()).toBe(customer.body.trim());
      expect(plain.text).toContain("Dobrý deň, Jana Nováková,");
      // The HTML part: Slovak, branded, the same order, the same link.
      expect(html.text).toContain('<html lang="sk">');
      expect(html.text).toMatch(/<span style="color:#[0-9a-fA-F]{6};">E<\/span>ngine<span style="color:#[0-9a-fA-F]{6};">M<\/span>arket<\/td>/);
      expect(html.text).toContain(`>Vaša objednávka ${o.ref}</h1>`);
      expect(html.text).toContain("Dobrý deň, Jana Nováková,");
      const link = /https?:\/\/\S+\/sk\/orders\/\S+\?t=\S+/.exec(customer.body)![0];
      expect(html.text).toContain(`href="${link.replace(/&/g, "&amp;")}"`);
      expect(html.text).not.toMatch(/<img|<script|<link/i);

      // The team's mail: English, same two parts.
      const team = received.find((r) => /^To: team@example\.test/im.test(r))!;
      expect(team).toMatch(/multipart\/alternative/i);
      expect(team).toMatch(/<html lang=3D"en">|<html lang="en">/);
      await svc.cancelOrder(o.id, "customer", "");
    } finally {
      process.env.SMTP_HOST = "";
      process.env.MAIL_TO = "";
      delete process.env.SMTP_PORT;
      await new Promise((done) => server.close(done));
    }
  });

  it("retries a mail the provider refused, with a growing wait, and gives up after six attempts", async () => {
    const { enqueueMail, deliverOutbox, MAX_ATTEMPTS } = await import("@/lib/outbox");
    await sellable("em-0005");
    const o = await place("em-0005");
    // A mail server that refuses connections: nothing leaves this machine.
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = "9";
    try {
      await enqueueMail(db, { entity: "order", entityId: o.id, kind: "retry_probe", audience: "customer", to: "buyer@example.test", subject: "probe", text: "probe" });
      const first = await deliverOutbox();
      expect(first.retrying).toBe(1);
      let row = (await mails(o.id)).find((m) => m.kind === "retry_probe")!;
      expect(row).toMatchObject({ status: "pending", attempts: 1 });
      expect(row.last_error).toBeTruthy();
      // Not due yet: a second run leaves it alone.
      expect((await deliverOutbox()).retrying).toBe(0);
      // Last attempt.
      await db.query("update mail_outbox set attempts = $2, next_attempt_at = now() where entity_id = $1 and kind = 'retry_probe'", [o.id, MAX_ATTEMPTS - 1]);
      expect((await deliverOutbox()).failed).toBe(1);
      row = (await mails(o.id)).find((m) => m.kind === "retry_probe")!;
      expect(row).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
      const failed = (await order(o.id)).events.find((e) => e.type === "mail_retry_probe")!;
      expect((failed.data.customer as { delivered: boolean }).delivered).toBe(false);
    } finally {
      process.env.SMTP_HOST = "";
      delete process.env.SMTP_PORT;
    }
    await svc.cancelOrder(o.id, "customer", "");
  });

  it("an enquiry and its two mails are stored together, and the outcome shows on the enquiry", async () => {
    const { intakeLead } = await import("@/lib/leads/service");
    const { leadSchemas } = await import("@/lib/validation");
    const input = leadSchemas.contact.parse({
      kind: "contact",
      topic: "general",
      name: "Jana Novak",
      email: `jana.${Date.now()}@garage.example`,
      phone: "",
      message: "Do you have this engine?",
      consent: true,
      website: "",
      startedAt: Date.now() - 60_000,
    });
    const r = await intakeLead(input, { ip: "203.0.113.50", userAgent: "vitest" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const lead = (await db.query<{ id: string; notify: Record<string, { delivered: boolean; mode: string }> }>("select id, notify from leads where ref = $1", [r.ref])).rows[0];
    const queued = (
      await db.query<{ audience: string; status: string }>("select audience, status from mail_outbox where entity = 'lead' and entity_id = $1 order by audience", [lead.id])
    ).rows;
    expect(queued.map((m) => m.audience)).toEqual(["business", "customer"]);
    expect(Object.keys(lead.notify).sort()).toEqual(["business", "customer"]);
    expect(lead.notify.customer.delivered).toBe(false);
  });
});

describe("money that needs a decision reaches the team (item 3)", () => {
  it("mails the team once when a payment arrives after cancellation", async () => {
    await sellable("em-0017");
    const o = await place("em-0017");
    const p = await openPayment(o.id);
    await svc.cancelOrder(o.id, "customer", "");
    await svc.applyPaymentEvent("sandbox", ev(p));
    const alerts = (
      await db.query<{ subject: string; body: string; audience: string }>("select subject, body, audience from mail_outbox where entity_id = $1 and kind = 'alert_refund_due'", [
        o.id,
      ])
    ).rows;
    expect(alerts).toHaveLength(1);
    expect(alerts[0].audience).toBe("business");
    expect(alerts[0].subject).toContain("money received after the order closed");
    expect(alerts[0].body).toContain(`/admin/orders/${o.id}`);
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: false, note: "" });
  });

  it("mails the team when a refund is refused", async () => {
    await sellable("em-0019");
    const o = await place("em-0019");
    await pay(o.id);
    process.env.PAYMENTS_SANDBOX_FAIL_REFUNDS = "true";
    try {
      await expect(svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: false, note: "" })).rejects.toMatchObject({ code: "payment" });
    } finally {
      delete process.env.PAYMENTS_SANDBOX_FAIL_REFUNDS;
    }
    expect((await db.query("select 1 from mail_outbox where entity_id = $1 and kind = 'alert_refund_failed'", [o.id])).rows).toHaveLength(1);
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: true, note: "" });
  });
});

describe("references (item 9)", () => {
  it("draws a new order reference when the first is taken, without holding or mailing twice", async () => {
    await sellable("em-0020");
    const first = await place("em-0020");
    await svc.cancelOrder(first.id, "customer", "");
    await sellable("em-0020");
    const refs = [first.ref, first.ref, "EM-0A1B2C3D"];
    const r = await svc.placeOrder(buyer({ email: "retry@example.test" }), ["em-0020"], { ...meta, newRef: () => refs.shift()! });
    expect(r.ref).toBe("EM-0A1B2C3D");
    const o = (await db.query<{ id: string }>("select id from orders where ref = $1", [r.ref])).rows[0];
    expect((await db.query("select 1 from allocations where engine_id = 'em-0020'")).rows).toHaveLength(1);
    expect((await db.query("select 1 from mail_outbox where entity_id = $1 and kind = 'placed'", [o.id])).rows).toHaveLength(2);
    expect((await db.query("select 1 from orders where ref = $1", [first.ref])).rows).toHaveLength(1);
    await svc.cancelOrder(o.id, "customer", "");
  });

  it("gives up after five collisions and leaves the engine free", async () => {
    await sellable("em-0021");
    const taken = (await db.query<{ ref: string }>("select ref from orders limit 1")).rows[0].ref;
    let draws = 0;
    await expect(svc.placeOrder(buyer(), ["em-0021"], { ...meta, newRef: () => (draws++, taken) })).rejects.toThrow();
    expect(draws).toBe(5);
    expect((await db.query("select 1 from allocations where engine_id = 'em-0021'")).rows).toHaveLength(0);
    expect((await db.query<{ stock_status: string }>("select stock_status from engines where id = 'em-0021'")).rows[0].stock_status).toBe("available");
  });

  it("draws a new enquiry reference when the first is taken", async () => {
    const { intakeLead } = await import("@/lib/leads/service");
    const { leadSchemas } = await import("@/lib/validation");
    const body = (tag: string) =>
      leadSchemas.contact.parse({
        kind: "contact",
        topic: "general",
        name: "Jana Novak",
        email: `ref.${tag}.${Date.now()}@garage.example`,
        phone: "",
        message: "Question about delivery.",
        consent: true,
        website: "",
        startedAt: Date.now() - 60_000,
      });
    const a = await intakeLead(body("a"), { ip: "203.0.113.61", userAgent: "vitest" });
    if (!a.ok) throw new Error("first enquiry refused");
    const refs = [a.ref, "Q-0A1B2C3D"];
    const b = await intakeLead(body("b"), { ip: "203.0.113.62", userAgent: "vitest", newRef: () => refs.shift()! });
    expect(b).toMatchObject({ ok: true, ref: "Q-0A1B2C3D" });
  });
});

describe("races, many rounds (done-when)", () => {
  const ROUNDS = Number(process.env.RACE_ROUNDS ?? 6);
  const BUYERS = Number(process.env.RACE_BUYERS ?? 15);

  it(`${ROUNDS} rounds of ${BUYERS} buyers for one engine: exactly one winner each round, no errors`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await sellable("em-0024");
      const results = await Promise.allSettled(Array.from({ length: BUYERS }, (_, i) => place("em-0024", { email: `race.${round}.${i}@example.test` })));
      const won = results.filter((r) => r.status === "fulfilled");
      const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(won, `round ${round}`).toHaveLength(1);
      for (const l of lost) expect((l.reason as { code?: string }).code, `round ${round}`).toBe("unavailable");
      expect((await db.query("select 1 from allocations where engine_id = 'em-0024'")).rows).toHaveLength(1);
      await svc.cancelOrder((won[0] as PromiseFulfilledResult<{ id: string }>).value.id, "customer", "");
    }
  }, 300_000);

  it("the expiry sweep and the payment notification at the same moment: the order ends paid and still holds its engine", async () => {
    for (let round = 0; round < 6; round++) {
      await sellable("em-0001");
      const o = await place("em-0001", { email: `sweep.${round}@example.test` });
      const p = await openPayment(o.id);
      await db.query("update orders set expires_at = now() - interval '1 second' where id = $1", [o.id]);
      const tasks = [svc.expireStale(true), svc.applyPaymentEvent("sandbox", ev(p))];
      if (round % 2) tasks.reverse();
      const settled = await Promise.allSettled(tasks);
      expect(
        settled.every((r) => r.status === "fulfilled"),
        `round ${round}`,
      ).toBe(true);
      const after = await order(o.id);
      expect(after.status, `round ${round}`).toBe("paid");
      expect(after.attention).toEqual([]);
      expect((await db.query("select 1 from allocations where engine_id = 'em-0001' and order_id = $1", [o.id])).rows).toHaveLength(1);
      await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: true, note: "" });
    }
  }, 120_000);

  it("a transfer recorded and a cancellation at the same moment: one of them wins, cleanly", async () => {
    for (let round = 0; round < 4; round++) {
      await sellable("em-0002");
      const o = await place("em-0002", { paymentMethod: "bank_transfer", email: `transfer.${round}@example.test` });
      const tasks = [svc.markPaidByTransfer(o.id, "finance@example.test", `stmt-race-${round}-${Date.now()}`), svc.cancelOrder(o.id, "customer", "")];
      if (round % 2) tasks.reverse();
      const settled = await Promise.allSettled(tasks);
      expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const after = await order(o.id);
      const held = (await db.query("select 1 from allocations where order_id = $1", [o.id])).rows.length;
      if (after.status === "paid") {
        expect(held).toBe(1);
        expect(after.payments.filter((x) => x.status === "succeeded")).toHaveLength(1);
        await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: true, note: "" });
      } else {
        expect(after.status).toBe("cancelled");
        expect(held).toBe(0);
        expect(after.payments.filter((x) => x.status === "succeeded")).toHaveLength(0);
      }
    }
  }, 120_000);
});

describe("after the session secret is changed", () => {
  it("an existing order can still be moved on; its mails carry the order page without the key", async () => {
    await sellable("em-0003");
    const o = await place("em-0003", { paymentMethod: "bank_transfer", email: "rotated@example.test" });
    const before = svc.customerLink(await order(o.id));
    expect(before).toMatch(/\/orders\/EM-[0-9A-F]{8}\?t=.+/);

    const old = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "a-different-secret-after-rotation-0123456789";
    try {
      // The key was sealed with the old secret: it cannot be read any more, and nothing throws.
      const after = svc.customerLink(await order(o.id));
      expect(after).toBe(before.split("?")[0]);
      // The order still moves: paid, with its mails queued.
      await svc.markPaidByTransfer(o.id, "finance@example.test", `rotated-${Date.now()}`);
      expect((await order(o.id)).status).toBe("paid");
      const mail = (await db.query<{ body: string }>("select body from mail_outbox where entity = 'order' and entity_id = $1 and kind = 'paid' and audience = 'customer'", [o.id]))
        .rows[0];
      expect(mail.body).toContain(after);
      expect(mail.body).not.toContain("?t=");
      // An order placed after the change gets a working link again.
      await sellable("em-0004");
      const fresh = await place("em-0004", { paymentMethod: "bank_transfer", email: "fresh@example.test" });
      expect(svc.customerLink(await order(fresh.id))).toMatch(/\?t=.+/);
      await svc.cancelOrder(fresh.id, "customer", "");
    } finally {
      process.env.SESSION_SECRET = old;
    }
    await svc.refundOrder(o.id, "finance@example.test", { amountCents: null, restock: true, note: "" });
  });
});
