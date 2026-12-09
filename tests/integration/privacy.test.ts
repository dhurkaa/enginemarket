// One customer's data: export, the rules of erasure, and what must keep working afterwards. Runs the real
// services against PGlite in memory, or PostgreSQL when TEST_DATABASE_URL is set.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import type { PaymentEvent } from "@/lib/payments";

type Svc = typeof import("@/lib/orders/service");
type Privacy = typeof import("@/lib/privacy");
let svc: Svc;
let privacy: Privacy;
let db: Db;
let n = 0;

const EMAIL = "Jana.Novak@Garage.example";
const OTHER = "someone.else@garage.example";

const buyer = (email: string, over: Record<string, unknown> = {}) => ({
  customerType: "private" as const,
  name: "Jana Novak",
  email,
  phone: "+421900123456",
  company: "",
  vatId: "",
  shipName: "",
  street: "Hlavna 1",
  postcode: "81101",
  town: "Bratislava",
  country: "SK",
  vin: "WBAJA51070B123456",
  vehicle: "BMW 540i 2018",
  notes: "Ring the bell twice.",
  paymentMethod: "card" as const,
  ...over,
});
const meta = { ipHash: "integration", origin: "https://enginemarket.test" };

async function sellable(id: string, price = 4920) {
  await db.query("delete from allocations where engine_id = $1", [id]);
  await db.query(
    `update engines set price_mode = 'fixed', price_eur = $2, vat_included = true, vat_rate = 0.23, stock_status = 'available',
       publication = 'published', is_example = false, field_status = field_status || '{"price":"verified","vat":"verified"}'::jsonb, updated_at = now()
     where id = $1`,
    [id, price],
  );
}
async function place(engine: string, email: string, over: Record<string, unknown> = {}) {
  await sellable(engine);
  const r = await svc.placeOrder(buyer(email, over), [engine], meta);
  const id = (await db.query<{ id: string }>("select id from orders where ref = $1", [r.ref])).rows[0].id;
  return { ...r, id };
}
async function pay(orderId: string) {
  const p = (await svc.getOrderById(orderId))!.payments.find((x) => x.status === "pending")!;
  const ev: PaymentEvent = {
    eventId: `evt_privacy_${++n}`,
    outcome: "succeeded",
    providerRef: p.provider_ref,
    intentRef: `sbx_pi_${p.provider_ref}`,
    amountCents: p.amount_cents,
    currency: "EUR",
  };
  expect(await svc.applyPaymentEvent("sandbox", ev)).toBe("applied");
}
async function enquiry(email: string, message: string) {
  const { intakeLead } = await import("@/lib/leads/service");
  const { leadSchemas } = await import("@/lib/validation");
  const input = leadSchemas.contact.parse({
    kind: "contact",
    topic: "general",
    name: "Jana Novak",
    email,
    phone: "+421 900 123 456",
    message,
    consent: true,
    website: "",
    startedAt: Date.now() - 60_000,
  });
  const r = await intakeLead(input, { ip: `203.0.113.${++n}`, userAgent: "vitest" });
  if (!r.ok) throw new Error(`enquiry refused: ${r.reason}`);
  return (await db.query<{ id: string; ref: string }>("select id, ref from leads where ref = $1", [r.ref])).rows[0];
}
const row = async <T>(sql: string, params: unknown[]) => (await db.query<T & Record<string, unknown>>(sql, params)).rows[0];

// What the customer has with the shop: an enquiry with a staff note and a quote hold, a delivered order with
// a review, an order they cancelled before paying — and another customer who must not be touched.
let lead: { id: string; ref: string };
let delivered: Awaited<ReturnType<typeof place>>;
let cancelled: Awaited<ReturnType<typeof place>>;
let stranger: Awaited<ReturnType<typeof place>>;
let strangerLead: { id: string; ref: string };

beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db = await (await import("@/lib/db")).getDb();
  svc = await import("@/lib/orders/service");
  privacy = await import("@/lib/privacy");
  const upsert = "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value";
  await db.query(upsert, [
    "ordering",
    JSON.stringify({ enabled: true, confirmBeforePayment: false, holdHours: 72, shippingVatRate: 0.23, rates: { SK: 100 }, homeCountry: "SK", foreignConsumerVat: "origin" }),
  ]);
  await db.query(upsert, ["bank", JSON.stringify({ holder: "EngineMarket Test", iban: "SK3112000000198742637541", bic: "TATRSKBX", bankName: "Test Bank" })]);

  lead = await enquiry(EMAIL, "Does this fit my 540i? Call me on 0900 123 456.");
  await db.query("insert into lead_notes (lead_id, author, body) values ($1, 'sales@enginemarket.test', 'Called Jana, she prefers evenings.')", [lead.id]);
  const hold = await row<{ id: string }>(
    "insert into reservations (ref, engine_id, lead_id, ends_at) values ('R-PRIVACY1', 'em-0003', $1, now() + interval '2 days') returning id",
    [lead.id],
  );
  await db.query("delete from allocations where engine_id = 'em-0003'");
  await db.query("insert into allocations (engine_id, reservation_id) values ('em-0003', $1)", [hold.id]);

  delivered = await place("em-0001", EMAIL);
  await pay(delivered.id);
  await svc.shipOrder(delivered.id, "warehouse@enginemarket.test", "DPD", "0123456789", "https://tracking.example/0123456789");
  await svc.deliverOrder(delivered.id, "warehouse@enginemarket.test");
  const { submitReview } = await import("@/lib/reviews/service");
  await submitReview((await svc.getOrderById(delivered.id))!, { rating: 5, body: "Arrived as photographed, fitted and running.", displayName: "Jana N.", consent: true });

  cancelled = await place("em-0002", EMAIL.toLowerCase(), { paymentMethod: "bank_transfer" });
  await svc.cancelOrder(cancelled.id, "customer", "Found one closer to home, sorry.");

  stranger = await place("em-0004", OTHER, { name: "Someone Else", phone: "+421911555777", paymentMethod: "bank_transfer" });
  strangerLead = await enquiry(OTHER, "A question from somebody else entirely.");
});

describe("finding and exporting one customer's data", () => {
  it("finds everything under the address whatever its capitals, and says what erasing would do to each order", async () => {
    const found = await privacy.findCustomer(`  ${EMAIL.toUpperCase()} `);
    expect(found.email).toBe(EMAIL.toLowerCase());
    expect(found.leads.map((l) => l.ref)).toEqual([lead.ref]);
    expect(Object.fromEntries(found.orders.map((o) => [o.ref, o.fate]))).toEqual({ [delivered.ref]: "accounting", [cancelled.ref]: "remove" });
    expect(found.reviews).toBe(1);
    expect(found.notes).toBe(1);
    expect(found.mails).toBeGreaterThanOrEqual(6);
    expect((await privacy.findCustomer("nobody@nowhere.example")).orders).toEqual([]);
  });

  it("exports their enquiries, orders, payments, review, notes and mails, without secrets or anyone else's data", async () => {
    const out = (await privacy.exportCustomer(EMAIL, "owner@enginemarket.test")) as {
      email: string;
      enquiries: Record<string, unknown>[];
      orders: (Record<string, unknown> & { items: unknown[]; payments: Record<string, unknown>[]; history: unknown[]; review: Record<string, unknown> | null })[];
      mailsSent: Record<string, unknown>[];
    };
    const text = JSON.stringify(out);
    expect(out.email).toBe(EMAIL.toLowerCase());
    expect(out.enquiries).toHaveLength(1);
    expect(out.enquiries[0]).toMatchObject({ ref: lead.ref, name: "Jana Novak", message: expect.stringContaining("540i") });
    expect(out.enquiries[0].staffNotes).toEqual([expect.objectContaining({ body: "Called Jana, she prefers evenings." })]);
    expect(out.enquiries[0].holds).toEqual([expect.objectContaining({ ref: "R-PRIVACY1", status: "active" })]);
    expect(out.orders.map((o) => o.ref).sort()).toEqual([cancelled.ref, delivered.ref].sort());
    const d = out.orders.find((o) => o.ref === delivered.ref)!;
    expect(d).toMatchObject({ status: "delivered", ship_street: "Hlavna 1", vin: "WBAJA51070B123456", notes: "Ring the bell twice." });
    expect(d.items).toHaveLength(1);
    expect(d.payments).toEqual([expect.objectContaining({ provider: "sandbox", status: "succeeded", amount_cents: d.total_gross_cents })]);
    expect(d.review).toMatchObject({ rating: 5, display_name: "Jana N." });
    expect(d.history.length).toBeGreaterThan(2);
    expect(out.mailsSent.length).toBeGreaterThanOrEqual(3);
    expect(out.mailsSent.every((m) => m.to_addr === EMAIL.toLowerCase() || m.to_addr === EMAIL)).toBe(true);

    // Never in the file: the order link's secret in any form, address hashes, or another customer.
    for (const secret of [delivered.token, cancelled.token, "token_hash", "token_enc", "ip_hash", OTHER, stranger.ref, strangerLead.ref]) expect(text).not.toContain(secret);

    const logged = await row<{ actor: string; data: Record<string, unknown> }>("select actor, data from audit_log where action = 'privacy.export' order by id desc limit 1", []);
    expect(logged.actor).toBe("owner@enginemarket.test");
    expect(logged.data).toMatchObject({ emailHash: privacy.emailHash(EMAIL), enquiries: 1, orders: 2 });
    expect(JSON.stringify(logged.data).toLowerCase()).not.toContain("jana");
  });
});

describe("erasing one customer's data", () => {
  it("refuses while an order is in progress, and changes nothing", async () => {
    const open = await place("em-0005", EMAIL, { paymentMethod: "bank_transfer" });
    await expect(privacy.eraseCustomer(EMAIL, "owner@enginemarket.test")).rejects.toMatchObject({ orders: [open.ref] });
    expect((await row<{ name: string }>("select name from leads where id = $1", [lead.id])).name).toBe("Jana Novak");
    expect((await row<{ email: string }>("select email from orders where id = $1", [delivered.id])).email).toBe(EMAIL);
    expect(await row("select 1 as x from audit_log where action = 'privacy.erase'", [])).toBeUndefined();
    await svc.cancelOrder(open.id, "sales@enginemarket.test", "Customer asked to be erased.");
  });

  it("empties enquiries and unpaid orders, keeps a paid order as an accounting record, and deletes the rest", async () => {
    const r = await privacy.eraseCustomer(EMAIL, "owner@enginemarket.test");
    expect(r).toMatchObject({ enquiries: 1, ordersRemoved: 2, ordersKept: 1, reviews: 1, notes: 1, holdsReleased: 1 });
    expect(r.mails).toBeGreaterThanOrEqual(6);

    // The enquiry: closed, nothing personal left, its hold released and its notes gone.
    const l = await row<Record<string, unknown>>("select * from leads where id = $1", [lead.id]);
    expect(l).toMatchObject({
      name: "[removed]",
      email: `removed+${lead.ref.toLowerCase()}@invalid.example`,
      phone: null,
      message: null,
      vin: null,
      ip_hash: null,
      user_agent: null,
      status: "lost",
    });
    expect(l.details).toEqual({});
    expect(l.erased_at).not.toBeNull();
    expect(await row("select 1 as x from lead_notes where lead_id = $1", [lead.id])).toBeUndefined();
    expect((await row<{ status: string }>("select status from reservations where ref = 'R-PRIVACY1'", [])).status).toBe("cancelled");
    expect(await row("select 1 as x from allocations where engine_id = 'em-0003'", [])).toBeUndefined();

    // The paid order: who bought what and what was paid stays; how to reach them and what they drive goes.
    const d = (await svc.getOrderById(delivered.id))!;
    expect(d).toMatchObject({
      status: "delivered",
      name: "Jana Novak",
      ship_street: "Hlavna 1",
      ship_town: "Bratislava",
      phone: "",
      vin: null,
      vehicle: null,
      notes: null,
      ip_hash: null,
    });
    expect(d.email).toBe(`removed+${delivered.ref.toLowerCase()}@invalid.example`);
    expect(d.erased_at).not.toBeNull();
    expect(d.total_gross_cents).toBeGreaterThan(0);
    expect(d.items).toHaveLength(1);
    expect(d.payments.filter((p) => p.status === "succeeded")).toHaveLength(1);
    expect(await row("select 1 as x from reviews where order_id = $1", [delivered.id])).toBeUndefined();

    // The order cancelled before payment: nothing personal at all.
    const c = (await svc.getOrderById(cancelled.id))!;
    expect(c).toMatchObject({
      status: "cancelled",
      name: "[removed]",
      ship_name: "[removed]",
      ship_street: "[removed]",
      ship_postcode: "",
      ship_town: "",
      phone: "",
      vin: null,
      notes: null,
    });
    expect(JSON.stringify(c.events)).not.toContain("closer to home");

    // The links from their mails no longer open anything.
    expect(await svc.getOrderForCustomer(delivered.ref, delivered.token)).toBeNull();
    expect(await svc.getOrderForCustomer(cancelled.ref, cancelled.token)).toBeNull();

    // No stored mail about them remains, to them or to the team.
    const mails = await db.query("select 1 from mail_outbox where entity_id = any($1::text[]) or lower(to_addr) = $2", [
      [delivered.id, cancelled.id, lead.id],
      EMAIL.toLowerCase(),
    ]);
    expect(mails.rows).toHaveLength(0);

    // Nothing in the database still contains the address or the phone number.
    for (const table of ["leads", "orders", "order_events", "mail_outbox", "lead_notes", "reviews"]) {
      const hit = await db.query(`select 1 from ${table} t where lower(t::text) like $1 or t::text like $2`, [`%${EMAIL.toLowerCase()}%`, "%900123456%"]);
      expect(hit.rows, table).toHaveLength(0);
    }

    const logged = await row<{ actor: string; data: Record<string, unknown> }>("select actor, data from audit_log where action = 'privacy.erase' order by id desc limit 1", []);
    expect(logged.actor).toBe("owner@enginemarket.test");
    expect(logged.data).toMatchObject({ emailHash: privacy.emailHash(EMAIL), enquiries: 1, ordersKept: 1, ordersRemoved: 2 });
    expect(JSON.stringify(logged.data).toLowerCase()).not.toContain("jana");
  });

  it("leaves every other customer exactly as they were", async () => {
    const o = (await svc.getOrderById(stranger.id))!;
    expect(o).toMatchObject({ name: "Someone Else", email: OTHER, phone: "+421911555777", erased_at: null });
    expect(await svc.getOrderForCustomer(stranger.ref, stranger.token)).not.toBeNull();
    expect((await row<{ message: string }>("select message from leads where id = $1", [strangerLead.id])).message).toContain("somebody else");
    expect((await db.query("select 1 from mail_outbox where entity_id = any($1::text[])", [[stranger.id, strangerLead.id]])).rows.length).toBeGreaterThan(0);
  });

  it("a refund on the kept order still works, and writes to the team only", async () => {
    const before = (await svc.getOrderById(delivered.id))!;
    await svc.refundOrder(delivered.id, "finance@enginemarket.test", { amountCents: 5000, restock: false, note: "Goodwill" });
    const after = (await svc.getOrderById(delivered.id))!;
    expect(after.refunded_total_cents).toBe(before.refunded_total_cents + 5000);
    const mails = (
      await db.query<{ audience: string; to_addr: string; body: string }>("select audience, to_addr, body from mail_outbox where entity = 'order' and entity_id = $1", [
        delivered.id,
      ])
    ).rows;
    expect(mails.filter((m) => m.audience === "customer")).toEqual([]);
    for (const m of mails) expect(m.body).not.toContain("?t=");
  });

  it("can be run again without harm, and reports nothing left to do", async () => {
    const again = await privacy.eraseCustomer(EMAIL, "owner@enginemarket.test");
    expect(again).toMatchObject({ enquiries: 0, ordersRemoved: 0, ordersKept: 0, reviews: 0, notes: 0, holdsReleased: 0 });
    const found = await privacy.findCustomer(EMAIL);
    expect(found.leads).toEqual([]);
    expect(found.orders).toEqual([]);
  });
});

describe("sign-in history", () => {
  it("lists one account's events, and the retention job removes where they came from but keeps what happened", async () => {
    const { audit } = await import("@/lib/db");
    const { listAuthEvents } = await import("@/lib/auth");
    const { retentionJob } = await import("@/lib/jobs");
    const user = "11111111-1111-4111-8111-111111111111";
    await audit("jana@enginemarket.test", "auth.sign_in", "admin_user", user, { method: "code", ipHash: "old-hash" });
    await audit("jana@enginemarket.test", "auth.sign_in_failed", "admin_user", user, { reason: "password", ipHash: "new-hash" });
    await audit("unknown", "auth.sign_in_failed", "admin_user", null, { reason: "unknown_account", ipHash: "new-hash" });
    await audit("owner@enginemarket.test", "engine.save", "engine", "em-0001", {});
    await db.query("update audit_log set at = now() - interval '120 days' where data->>'ipHash' = 'old-hash'");

    const mine = await listAuthEvents(user);
    expect(mine.map((e) => e.action)).toEqual(["auth.sign_in_failed", "auth.sign_in"]);
    const all = await listAuthEvents(null);
    expect(all.filter((e) => e.actor === "unknown")).toHaveLength(1);
    expect(all.some((e) => e.action === "engine.save")).toBe(false);

    await retentionJob();
    const after = await listAuthEvents(user);
    expect(after.find((e) => e.action === "auth.sign_in")!.data).toEqual({ method: "code" });
    expect(after.find((e) => e.action === "auth.sign_in_failed")!.data).toEqual({ reason: "password", ipHash: "new-hash" });
  });
});
