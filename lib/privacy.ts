import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { invalidate } from "@/lib/cache";
import { audit, getDb, type Queryable } from "@/lib/db";

/**
 * One customer's personal data: finding it, handing it over, removing it. A customer is identified by the
 * e-mail address they used; nothing else links an enquiry to an order.
 *
 * Erasing follows three rules, shown to the admin before they confirm:
 *   1. An order that is still in progress blocks erasing. It is a contract being carried out: finish or
 *      cancel it first.
 *   2. An order that was paid at some point stays as an accounting record: who bought what, where it went,
 *      what was paid and refunded. Its contact details, vehicle, notes and private link are removed.
 *   3. Everything else is removed: enquiries, unpaid orders, reviews, staff notes, stored mails.
 * How long accounting records must be kept is the owner's decision with their accountant; this module does
 * not delete them on a timer.
 */

export const OPEN_ORDER_STATUSES = ["pending_confirmation", "awaiting_payment", "paid", "shipped"] as const;
const REMOVED = "[removed]";

export const normaliseEmail = (v: string) => v.trim().toLowerCase();
/** What the audit log keeps of an erased or exported address: enough to answer "did we do this?" later. */
export const emailHash = (email: string) => createHash("sha256").update(normaliseEmail(email)).digest("hex");
const placeholder = (ref: string) => `removed+${ref.toLowerCase()}@invalid.example`;

export type OrderFate = "blocks" | "accounting" | "remove";

export interface CustomerLead {
  id: string;
  ref: string;
  kind: string;
  status: string;
  created_at: string;
  erased_at: string | null;
}
export interface CustomerOrder {
  id: string;
  ref: string;
  status: string;
  total_gross_cents: number | null;
  paid_at: string | null;
  created_at: string;
  erased_at: string | null;
  fate: OrderFate;
}
export interface CustomerSummary {
  email: string;
  leads: CustomerLead[];
  orders: CustomerOrder[];
  reviews: number;
  mails: number;
  notes: number;
}

const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

const fateOf = (o: { status: string; paid_at: unknown }): OrderFate =>
  (OPEN_ORDER_STATUSES as readonly string[]).includes(o.status) ? "blocks" : o.paid_at ? "accounting" : "remove";

async function idsFor(q: Queryable, email: string) {
  const leads = await q.query<{ id: string; ref: string; kind: string; status: string; created_at: Date; erased_at: Date | null }>(
    "select id, ref, kind, status, created_at, erased_at from leads where lower(email) = $1 order by created_at desc",
    [email],
  );
  const orders = await q.query<{ id: string; ref: string; status: string; total_gross_cents: number | null; paid_at: Date | null; created_at: Date; erased_at: Date | null }>(
    "select id, ref, status, total_gross_cents, paid_at, created_at, erased_at from orders where lower(email) = $1 order by created_at desc",
    [email],
  );
  return { leads: leads.rows, orders: orders.rows };
}

/** Every stored mail about these records (customer and team copies), or addressed to the customer. */
const MAILS_WHERE = `((entity = 'order' and entity_id = any($1::text[])) or (entity = 'lead' and entity_id = any($2::text[])) or lower(to_addr) = $3)`;

/** What is held under an address, without the contents: the screen an admin sees before exporting or erasing. */
export async function findCustomer(emailRaw: string): Promise<CustomerSummary> {
  const email = normaliseEmail(emailRaw);
  const db = await getDb();
  const { leads, orders } = await idsFor(db, email);
  const orderIds = orders.map((o) => o.id);
  const leadIds = leads.map((l) => l.id);
  const n = async (sql: string, params: unknown[]) => (await db.query<{ n: number }>(sql, params)).rows[0].n;
  return {
    email,
    leads: leads.map((l) => ({ ...l, created_at: iso(l.created_at)!, erased_at: iso(l.erased_at) })),
    orders: orders.map((o) => ({ ...o, paid_at: iso(o.paid_at), created_at: iso(o.created_at)!, erased_at: iso(o.erased_at), fate: fateOf(o) })),
    reviews: await n("select count(*)::int as n from reviews where order_id::text = any($1::text[])", [orderIds]),
    mails: await n(`select count(*)::int as n from mail_outbox where ${MAILS_WHERE}`, [orderIds, leadIds, email]),
    notes: await n("select count(*)::int as n from lead_notes where lead_id::text = any($1::text[])", [leadIds]),
  };
}

/**
 * Everything held about one address, as one document for the customer. Left out on purpose: the secret of
 * the order link, password-like values, and hashes of network addresses (they identify no one to the reader).
 */
export async function exportCustomer(emailRaw: string, actor: string): Promise<Record<string, unknown>> {
  const email = normaliseEmail(emailRaw);
  const db = await getDb();
  const { leads, orders } = await idsFor(db, email);
  const leadIds = leads.map((l) => l.id);
  const orderIds = orders.map((o) => o.id);
  const rows = async (sql: string, params: unknown[]) => (await db.query<Record<string, unknown>>(sql, params)).rows;

  const leadRows = await rows(
    `select id, ref, kind, status, customer_type, name, email, phone, country, company, vat_id, engine_id, engine_code, vin, vehicle, message, details,
            consent_at, created_at, updated_at, erased_at
       from leads where id::text = any($1::text[]) order by created_at`,
    [leadIds],
  );
  const notes = await rows("select lead_id, author, body, created_at from lead_notes where lead_id::text = any($1::text[]) order by created_at", [leadIds]);
  const holds = await rows("select lead_id, ref, engine_id, starts_at, ends_at, status from reservations where lead_id::text = any($1::text[]) order by created_at", [leadIds]);
  const orderRows = await rows(
    `select id, ref, status, customer_type, name, email, phone, company, vat_id, ship_name, ship_street, ship_postcode, ship_town, ship_country, vin, vehicle, notes,
            currency, items_gross_cents, items_vat_cents, shipping_gross_cents, shipping_vat_cents, total_gross_cents, refunded_total_cents, payment_method,
            created_at, confirmed_at, paid_at, shipped_at, delivered_at, cancelled_at, erased_at
       from orders where id::text = any($1::text[]) order by created_at`,
    [orderIds],
  );
  const items = await rows(
    "select order_id, sku, manufacturer, code, title, unit_gross_cents, unit_vat_cents, vat_rate from order_items where order_id::text = any($1::text[]) order by position",
    [orderIds],
  );
  const payments = await rows(
    "select order_id, provider, status, amount_cents, refunded_cents, currency, created_at from payments where order_id::text = any($1::text[]) order by created_at",
    [orderIds],
  );
  const refunds = await rows("select order_id, amount_cents, status, reason, created_at from refunds where order_id::text = any($1::text[]) order by created_at", [orderIds]);
  const events = await rows(
    "select order_id, actor, type, from_status, to_status, data, created_at from order_events where order_id::text = any($1::text[]) order by created_at, id",
    [orderIds],
  );
  const reviews = await rows(
    "select order_id, rating, body, display_name, country, engines, status, submitted_at, moderated_at, withdrawn_at from reviews where order_id::text = any($1::text[])",
    [orderIds],
  );
  // Only what was written to the customer: the team's own copies say nothing more about them.
  const mails = await rows(
    `select entity, entity_id, kind, to_addr, subject, body, status, created_at, sent_at from mail_outbox
      where audience = 'customer' and ${MAILS_WHERE} order by created_at`,
    [orderIds, leadIds, email],
  );

  const without = (r: Record<string, unknown>, ...keys: string[]) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));
  const of = (list: Record<string, unknown>[], key: string, id: unknown) => list.filter((r) => r[key] === id).map((r) => without(r, key));
  const out = {
    about: "Personal data held about one e-mail address",
    email,
    exportedAt: new Date().toISOString(),
    enquiries: leadRows.map(({ id, ...l }) => ({ ...l, staffNotes: of(notes, "lead_id", id), holds: of(holds, "lead_id", id) })),
    orders: orderRows.map(({ id, ...o }) => ({
      ...o,
      items: of(items, "order_id", id),
      payments: of(payments, "order_id", id),
      refunds: of(refunds, "order_id", id),
      history: of(events, "order_id", id),
      review: of(reviews, "order_id", id)[0] ?? null,
    })),
    // A copy of a mail must not double as a key: the secret in its order link is taken out.
    mailsSent: mails.map((m) => ({ ...without(m, "entity", "entity_id"), body: String(m.body).replace(/([?&]t=)[A-Za-z0-9_-]+/g, "$1[removed]") })),
    notIncluded: [
      "Card payments are processed by the payment provider, which keeps its own record.",
      "Mail text is kept for 90 days; older mails appear only as an outcome on the order or enquiry.",
    ],
  };
  await audit(actor, "privacy.export", "customer", null, { emailHash: emailHash(email), enquiries: leadRows.length, orders: orderRows.length });
  return out;
}

export class EraseBlocked extends Error {
  constructor(public readonly orders: string[]) {
    super(`orders in progress: ${orders.join(", ")}`);
  }
}

export interface EraseResult {
  enquiries: number;
  ordersRemoved: number;
  ordersKept: number;
  reviews: number;
  mails: number;
  notes: number;
  holdsReleased: number;
}

/**
 * Removes one customer's personal data by the rules at the top of this file, in one transaction: either all
 * of it happens or none. Throws EraseBlocked while an order is in progress.
 */
export async function eraseCustomer(emailRaw: string, actor: string): Promise<EraseResult> {
  const email = normaliseEmail(emailRaw);
  const db = await getDb();
  const result = await db.transaction(async (tx) => {
    // Locked so an order cannot be paid or shipped while its buyer is being removed.
    const orders = (
      await tx.query<{ id: string; ref: string; status: string; paid_at: Date | null }>(
        "select id, ref, status, paid_at from orders where lower(email) = $1 order by id for update",
        [email],
      )
    ).rows;
    const blocking = orders.filter((o) => fateOf(o) === "blocks");
    if (blocking.length) throw new EraseBlocked(blocking.map((o) => o.ref));
    const leads = (await tx.query<{ id: string; ref: string }>("select id, ref from leads where lower(email) = $1 order by id for update", [email])).rows;
    const orderIds = orders.map((o) => o.id);
    const leadIds = leads.map((l) => l.id);
    const count = async (sql: string, params: unknown[]) => (await tx.query<{ n: number }>(`with x as (${sql} returning 1) select count(*)::int as n from x`, params)).rows[0].n;

    // Enquiries: a quote hold is released, the enquiry is closed and emptied, staff notes about it go.
    const held = await tx.query<{ id: string }>("update reservations set status = 'cancelled' where lead_id::text = any($1::text[]) and status = 'active' returning id", [leadIds]);
    if (held.rows.length) await tx.query("delete from allocations where reservation_id::text = any($1::text[])", [held.rows.map((r) => r.id)]);
    const notes = await count("delete from lead_notes where lead_id::text = any($1::text[])", [leadIds]);
    for (const l of leads) {
      await tx.query(
        `update leads set name = $2, email = $3, phone = null, company = null, vat_id = null, vin = null, vehicle = null, message = null, details = '{}',
                ip_hash = null, user_agent = null, status = case when status in ('won','lost','spam') then status else 'lost' end,
                erased_at = now(), updated_at = now()
          where id = $1`,
        [l.id, REMOVED, placeholder(l.ref)],
      );
    }

    // Orders. The private link stops working for all of them: a new random hash that no token produces.
    const reviews = await count("delete from reviews where order_id::text = any($1::text[])", [orderIds]);
    let ordersRemoved = 0;
    let ordersKept = 0;
    for (const o of orders) {
      const dead = createHash("sha256").update(randomBytes(32)).digest("hex");
      if (fateOf(o) === "accounting") {
        ordersKept += 1;
        await tx.query(
          `update orders set email = $2, phone = '', vin = null, vehicle = null, notes = null, ip_hash = null, token_hash = $3, token_enc = '',
                  erased_at = now(), updated_at = now()
            where id = $1`,
          [o.id, placeholder(o.ref), dead],
        );
      } else {
        ordersRemoved += 1;
        await tx.query(
          `update orders set name = $2, email = $3, phone = '', company = null, vat_id = null, ship_name = $2, ship_street = $2, ship_postcode = '', ship_town = '',
                  vin = null, vehicle = null, notes = null, ip_hash = null, token_hash = $4, token_enc = '', erased_at = now(), updated_at = now()
            where id = $1`,
          [o.id, REMOVED, placeholder(o.ref), dead],
        );
      }
    }
    // Free text people typed into the order's history (a cancellation reason, a note to the customer).
    await tx.query("update order_events set data = data - 'note' - 'reason' - 'subject' - 'body' where order_id::text = any($1::text[])", [orderIds]);

    // Stored mails about these records, pending ones included: an erased record is never mailed again.
    const mails = await count(`delete from mail_outbox where ${MAILS_WHERE}`, [orderIds, leadIds, email]);
    return { enquiries: leads.length, ordersRemoved, ordersKept, reviews, mails, notes, holdsReleased: held.rows.length };
  });
  // Reviews are gone and quote holds are released: neither may linger on a public page.
  invalidate("reviews", "inventory");
  await audit(actor, "privacy.erase", "customer", null, { emailHash: emailHash(email), ...result });
  return result;
}
