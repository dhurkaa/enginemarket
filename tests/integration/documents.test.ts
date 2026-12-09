// Order documents against a real database engine: PGlite in memory by default, PostgreSQL when
// TEST_DATABASE_URL is set. On PostgreSQL the "at the same time" test exercises the row locks that keep
// invoice numbers free of gaps and duplicates; on PGlite it checks the outcome is right in every order.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";
import type { PaymentEvent } from "@/lib/payments";

type Svc = typeof import("@/lib/orders/service");
type Docs = typeof import("@/lib/documents/service");
let svc: Svc;
let docs: Docs;
let db: Db;
let n = 0;

const meta = { ipHash: "test", origin: "https://enginemarket.test" };
const buyer = (over: Record<string, unknown> = {}) => ({
  customerType: "private" as const,
  name: "Jana Nováková",
  email: `docs.${++n}@example.test`,
  phone: "+421900000000",
  company: "",
  vatId: "",
  shipName: "",
  street: "Hlavná 12",
  postcode: "022 01",
  town: "Čadca",
  country: "SK",
  vin: "",
  vehicle: "",
  notes: "",
  paymentMethod: "bank_transfer" as const,
  acceptTerms: true as const,
  locale: "sk",
  ...over,
});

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
async function place(id: string, over: Record<string, unknown> = {}) {
  await sellable(id);
  const r = await svc.placeOrder(buyer(over) as never, [id], meta);
  const row = (await db.query<{ id: string }>("select id from orders where ref = $1", [r.ref])).rows[0];
  return { ...r, id: row.id };
}
const order = async (id: string) => (await svc.getOrderById(id))!;
const upsert = "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value";
const COMPANY = {
  legalName: "EngineMarket s.r.o.",
  street: "Priemyselná 12",
  postcode: "010 01",
  town: "Žilina",
  country: "Slovakia",
  registerNumber: "55 123 456",
  vatId: "SK2120000000",
  managingDirector: "",
};
const setCompany = (value: Record<string, string>) => db.query(upsert, ["company", JSON.stringify(value)]);
const year = new Date().getFullYear();
const lastNumber = async () => (await db.query<{ last: number }>("select last from invoice_counters where year = $1", [year])).rows[0]?.last ?? 0;
const num = (seq: number) => `${year}-${String(seq).padStart(4, "0")}`;

beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db = await (await import("@/lib/db")).getDb();
  svc = await import("@/lib/orders/service");
  docs = await import("@/lib/documents/service");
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
  await db.query("delete from settings where key = 'company'");
});

afterAll(async () => {
  // The other test files expect a business without details (and therefore without documents).
  await db.query("delete from settings where key = 'company'");
});

describe("documents wait for the business's details", () => {
  it("without a legal name, address and VAT ID there is no confirmation, no invoice, and a payment is still recorded", async () => {
    const o = await place("em-0001");
    const s = await (await import("@/lib/settings")).readSettings(db);
    expect(docs.documentsReady(s)).toBe(false);
    expect(await docs.confirmationPdf(await order(o.id))).toBeNull();
    await svc.markPaidByTransfer(o.id, "finance@example.test", "T-1");
    expect((await order(o.id)).status).toBe("paid");
    expect(await docs.invoiceOf(o.id)).toBeNull();
    expect(await docs.invoicePdf(o.id)).toBeNull();
    await expect(docs.issueInvoice(o.id, "finance@example.test")).rejects.toMatchObject({ code: "not_ready" });
    expect(await docs.documentsFor(await order(o.id), s)).toEqual({ confirmation: false, invoice: null, canIssue: false });

    // A VAT ID alone is not enough; neither is everything but the VAT ID.
    await setCompany({ ...COMPANY, street: "" });
    await expect(docs.issueInvoice(o.id, "finance@example.test")).rejects.toMatchObject({ code: "not_ready" });
    await setCompany({ ...COMPANY, vatId: "" });
    await expect(docs.issueInvoice(o.id, "finance@example.test")).rejects.toMatchObject({ code: "not_ready" });

    // Once the details are in, staff can issue the invoice the payment could not.
    await setCompany(COMPANY);
    const ready = await (await import("@/lib/settings")).readSettings(db);
    expect(await docs.documentsFor(await order(o.id), ready)).toMatchObject({ confirmation: true, invoice: null, canIssue: true });
    const before = await lastNumber();
    const invoice = await docs.issueInvoice(o.id, "finance@example.test");
    expect(invoice).toMatchObject({ number: num(before + 1), issuedBy: "finance@example.test" });
    expect((await order(o.id)).events.filter((e) => e.type === "invoice_issued").map((e) => e.data)).toEqual([{ number: invoice.number }]);
  });
});

describe("invoices", () => {
  beforeAll(() => setCompany(COMPANY));

  it("a recorded bank transfer issues the invoice: numbered, in the buyer's language, adding up to the order", async () => {
    const o = await place("em-0002");
    const before = await lastNumber();
    await svc.markPaidByTransfer(o.id, "finance@example.test", "T-2");
    const invoice = (await docs.invoiceOf(o.id))!;
    expect(invoice).toMatchObject({ number: num(before + 1), issuedBy: "system" });
    const full = await order(o.id);
    expect(invoice.data).toMatchObject({
      kind: "invoice",
      locale: "sk",
      number: invoice.number,
      orderRef: full.ref,
      paymentMethod: "bank_transfer",
      bank: null,
      seller: { name: "EngineMarket s.r.o.", vatId: "SK2120000000", lines: ["Priemyselná 12", "010 01 Žilina", "Slovakia"] },
      buyer: { name: "Jana Nováková", lines: ["Hlavná 12", "022 01 Čadca", "Slovensko"] },
      totals: { grossCents: full.total_gross_cents },
    });
    expect(invoice.data.paidAt).toBe(full.paid_at);
    expect(invoice.data.lines.map((l) => l.kind)).toEqual(["item", "delivery"]);
    const pdf = (await docs.invoicePdf(o.id))!;
    expect(pdf.filename).toBe(`EngineMarket-invoice-${invoice.number}.pdf`);
    expect(pdf.bytes.subarray(0, 8).toString("latin1")).toBe("%PDF-1.7");
    expect(pdf.bytes.subarray(-6).toString("latin1")).toBe("%%EOF\n");
  });

  it("a card payment issues the invoice too", async () => {
    const o = await place("em-0003", { paymentMethod: "card" });
    const p = (await order(o.id)).payments.find((x) => x.status === "pending")!;
    const ev: PaymentEvent = {
      eventId: `evt_docs_${++n}`,
      outcome: "succeeded",
      providerRef: p.provider_ref,
      intentRef: `sbx_pi_${p.provider_ref}`,
      amountCents: p.amount_cents,
      currency: "EUR",
    } as PaymentEvent;
    expect(await svc.applyPaymentEvent("sandbox", ev)).toBe("applied");
    expect(await docs.invoiceOf(o.id)).toMatchObject({ issuedBy: "system", data: { paymentMethod: "card" } });
    // The provider repeating its event does not issue a second one.
    expect(await svc.applyPaymentEvent("sandbox", ev)).toBe("duplicate");
    expect((await db.query("select 1 from invoices where order_id = $1", [o.id])).rows).toHaveLength(1);
  });

  it("an order has one invoice, however often it is asked for", async () => {
    const o = await place("em-0004");
    await svc.markPaidByTransfer(o.id, "finance@example.test", "T-4");
    const first = (await docs.invoiceOf(o.id))!;
    const before = await lastNumber();
    const again = await Promise.all([docs.issueInvoice(o.id, "a@example.test"), docs.issueInvoice(o.id, "b@example.test"), docs.issueInvoice(o.id, "c@example.test")]);
    expect(again.map((i) => i.number)).toEqual([first.number, first.number, first.number]);
    expect(again[0].issuedBy).toBe("system");
    expect(await lastNumber()).toBe(before);
  });

  it("orders invoiced at the same time get consecutive numbers: none twice, none skipped", async () => {
    // Paid while the business had no details, so nothing was issued; then all issued at once.
    await db.query("delete from settings where key = 'company'");
    const ids: string[] = [];
    for (const engine of ["em-0005", "em-0006", "em-0007", "em-0008", "em-0009", "em-0010"]) {
      const o = await place(engine);
      await svc.markPaidByTransfer(o.id, "finance@example.test", `T-${engine}`);
      ids.push(o.id);
    }
    expect((await db.query("select 1 from invoices where order_id = any($1::uuid[])", [ids])).rows).toHaveLength(0);
    await setCompany(COMPANY);
    const before = await lastNumber();
    const issued = await Promise.all(ids.map((id) => docs.issueInvoice(id, "finance@example.test")));
    const seqs = issued.map((i) => Number(i.number.split("-")[1])).sort((a, b) => a - b);
    expect(seqs).toEqual(ids.map((_, i) => before + 1 + i));
    expect(await lastNumber()).toBe(before + ids.length);
    const stored = await db.query<{ seq: number; number: string }>("select seq, number from invoices where order_id = any($1::uuid[]) order by seq", [ids]);
    expect(stored.rows.map((r) => r.number)).toEqual(seqs.map(num));
  });

  it("a number is not used up when the invoice cannot be stored", async () => {
    const o = await place("em-0011");
    await svc.markPaidByTransfer(o.id, "finance@example.test", "T-11");
    const existing = (await docs.invoiceOf(o.id))!;
    // Take its invoice away and make the order's amounts disagree: issuing must fail and leave the counter alone.
    await db.query("delete from invoices where order_id = $1", [o.id]);
    await db.query("update invoice_counters set last = last - 1 where year = $1", [year]);
    const before = await lastNumber();
    await db.query("update orders set total_gross_cents = total_gross_cents + 1 where id = $1", [o.id]);
    await expect(docs.issueInvoice(o.id, "finance@example.test")).rejects.toThrow(/differs from order total/);
    expect(await lastNumber()).toBe(before);
    expect(await docs.invoiceOf(o.id)).toBeNull();
    await db.query("update orders set total_gross_cents = total_gross_cents - 1 where id = $1", [o.id]);
    expect((await docs.issueInvoice(o.id, "finance@example.test")).number).toBe(existing.number);
  });

  it("an issued invoice stays as issued when the business's details or the order change later", async () => {
    const o = await place("em-0012");
    await svc.markPaidByTransfer(o.id, "finance@example.test", "T-12");
    const before = (await docs.invoicePdf(o.id))!.bytes;
    await setCompany({ ...COMPANY, legalName: "Another Name a.s.", street: "Nová 1", vatId: "SK9999999999" });
    await db.query("update orders set name = 'Changed Name', ship_town = 'Elsewhere' where id = $1", [o.id]);
    const after = (await docs.invoicePdf(o.id))!.bytes;
    expect(after.equals(before)).toBe(true);
    expect((await docs.invoiceOf(o.id))!.data.seller.name).toBe("EngineMarket s.r.o.");
    // The confirmation is the order as it stands now, so it follows.
    const confirmation = await docs.confirmationPdf(await order(o.id));
    expect(confirmation!.filename).toMatch(/^EngineMarket-order-EM-[0-9A-F]{8}\.pdf$/);
    await setCompany(COMPANY);
  });

  it("only a paid order can be invoiced, and a closed order has no confirmation", async () => {
    const o = await place("em-0013");
    await expect(docs.issueInvoice(o.id, "finance@example.test")).rejects.toMatchObject({ code: "state" });
    expect(await docs.confirmationPdf(await order(o.id))).not.toBeNull();
    await svc.cancelOrder(o.id, "customer", "");
    await expect(docs.issueInvoice(o.id, "finance@example.test")).rejects.toMatchObject({ code: "state" });
    expect(await docs.confirmationPdf(await order(o.id))).toBeNull();
    await expect(docs.issueInvoice("00000000-0000-4000-8000-000000000000", "finance@example.test")).rejects.toMatchObject({ code: "not_found" });
    const s = await (await import("@/lib/settings")).readSettings(db);
    expect(await docs.documentsFor(await order(o.id), s)).toEqual({ confirmation: false, invoice: null, canIssue: false });
  });
});
