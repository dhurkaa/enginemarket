import "server-only";
import { invalidate } from "@/lib/cache";
import { createHash, randomBytes } from "node:crypto";
import { site } from "@/config/site";
import { defaultLocale, localePath, toLocale } from "@/i18n/config";
import { audit, getDb, type Queryable } from "@/lib/db";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { verifiedPrice } from "@/lib/inventory/rules";
import { getSettings, type Settings } from "@/lib/settings";
import { cardProvider, providerByName, type PaymentEvent } from "@/lib/payments";
import { log } from "@/lib/log";
import { seal, unseal } from "@/lib/seal";
import { deliverOutbox, enqueueMail } from "@/lib/outbox";
import { demoMode } from "@/lib/demo";
import { issueInvoiceAfterPayment } from "@/lib/documents/service";
import { orderableRecord, paymentMethods, type PaymentMethod } from "./eligibility";
import { centsToDecimal, priceItem, priceShipping, remainingCents, shippingFromCents, totals, type PricedItem } from "./pricing";
import { displayCode } from "@/lib/format";
import { moneyAlertMail, orderMails, type OrderMail } from "./mails";

// Money: every amount on an order, payment or refund is a whole number of cents, in the database
// (integer columns named *_cents) and in every type below. Arithmetic on them lives in ./pricing.ts or SQL.
//
// Concurrency rules for everything below:
// * Every change to an order happens in one transaction that first locks the order row (`for update`), and
//   every status update also names the status it expects, so it cannot apply to a row that moved on.
//   Locks are always taken in the order: order -> payments -> refunds -> engines (by id). No two code paths
//   take them in a different order, so they queue instead of deadlocking.
// * Engine rows are locked before a unit is allocated; `allocations` (primary key engine_id) is the single
//   record of who holds a unit, for orders and quote holds alike.
// * Calls to the payment provider never happen inside a transaction. State is claimed first (a pending
//   payment or refund row, guarded by a unique index), the provider is called, and the result is booked in
//   a second transaction. Reconciliation (lib/jobs.ts) finishes anything a crash left in between.
// * Mails are queued in the same transaction as the change they report (lib/outbox.ts) and delivered after
//   it commits. Settings are read before a transaction starts, never inside it.

export const ORDER_STATUSES = ["pending_confirmation", "awaiting_payment", "paid", "shipped", "delivered", "cancelled", "expired", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
const OPEN: OrderStatus[] = ["pending_confirmation", "awaiting_payment"];
const PAID: OrderStatus[] = ["paid", "shipped", "delivered"];

/** Flags on an order that mean money needs a person. */
export const ATTENTION = ["refund_due", "duplicate_payment", "payment_mismatch", "refund_failed", "refund_unknown"] as const;
export type Attention = (typeof ATTENTION)[number];

/**
 * Orders take and release units, and a payment marks them sold. Whatever the outcome, the cached catalogue is
 * dropped afterwards, when the transaction is over, so no visitor is shown stock from before the change.
 */
const changesStock =
  <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    try {
      return await fn(...args);
    } finally {
      invalidate("inventory");
    }
  };

export class OrderError extends Error {
  constructor(
    public code: "unavailable" | "invalid" | "not_found" | "state" | "payment" | "off" | "changed" | "busy",
    public detail: unknown = null,
  ) {
    super(code);
  }
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** The order page. Whoever opens it needs the order's cookie (lib/orders/access.ts). */
export const orderPagePath = (ref: string) => `/orders/${ref}`;
/** The link sent by e-mail: the only place the secret appears in an address. Opening it swaps it for the cookie. */
export const orderPath = (ref: string, token: string, locale: string = defaultLocale) => `${localePath(toLocale(locale), orderPagePath(ref))}?t=${encodeURIComponent(token)}`;
export const orderUrl = (ref: string, token: string, locale: string = defaultLocale) => `${site.url}${orderPath(ref, token, locale)}`;

export interface BankSnapshot {
  holder: string;
  iban: string;
  bic: string;
  bankName: string;
}

export interface OrderRow {
  id: string;
  ref: string;
  status: OrderStatus;
  customer_type: "private" | "business";
  name: string;
  email: string;
  phone: string;
  company: string | null;
  vat_id: string | null;
  ship_name: string;
  ship_street: string;
  ship_postcode: string;
  ship_town: string;
  ship_country: string;
  vin: string | null;
  vehicle: string | null;
  notes: string | null;
  items_gross_cents: number;
  items_vat_cents: number;
  shipping_gross_cents: number | null;
  shipping_vat_cents: number | null;
  total_gross_cents: number | null;
  refunded_total_cents: number;
  payment_method: PaymentMethod;
  confirm_reasons: string[];
  attention: Attention[];
  bank_snapshot: BankSnapshot | null;
  expires_at: string | null;
  confirmed_at: string | null;
  paid_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  refunded_at: string | null;
  carrier: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  cancel_reason: string | null;
  token_enc: string;
  token_hash: string;
  /** When the buyer's personal data was removed on request (lib/privacy.ts). The order has no link and gets no mail. */
  erased_at: string | null;
  /** The member of staff this order belongs to, or null. */
  assigned_to: string | null;
  /** The language the buyer ordered in: their mails are written in it and their links lead to it. */
  locale: string;
  created_at: string;
  updated_at: string;
}
export interface OrderItem {
  engine_id: string;
  sku: string;
  manufacturer: string;
  code: string;
  title: string;
  unit_gross_cents: number;
  unit_vat_cents: number;
  vat_rate: number;
}
export interface PaymentRow {
  id: string;
  provider: "stripe" | "sandbox" | "bank_transfer";
  provider_ref: string | null;
  intent_ref: string | null;
  status: "pending" | "succeeded" | "failed" | "expired" | "cancelled" | "refunded" | "partially_refunded" | "superseded";
  amount_cents: number;
  checkout_url: string | null;
  refunded_cents: number | null;
  expires_at: string | null;
  created_at: string;
}
export interface RefundRow {
  id: string;
  payment_id: string;
  amount_cents: number;
  status: "pending" | "succeeded" | "failed";
  provider_ref: string | null;
  reason: string | null;
  error: string | null;
  actor: string;
  created_at: string;
}
export interface OrderEvent {
  actor: string;
  type: string;
  from_status: string | null;
  to_status: string | null;
  data: Record<string, unknown>;
  created_at: string;
}
export interface FullOrder extends OrderRow {
  items: OrderItem[];
  payments: PaymentRow[];
  refunds: RefundRow[];
  events: OrderEvent[];
}

const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const time = (v: unknown) => (v instanceof Date ? v.getTime() : new Date(String(v)).getTime());

function normalise(r: Record<string, unknown>): OrderRow {
  const out = { ...r } as Record<string, unknown>;
  for (const k of ["expires_at", "confirmed_at", "paid_at", "shipped_at", "delivered_at", "cancelled_at", "refunded_at", "erased_at", "created_at", "updated_at"])
    out[k] = iso(r[k]);
  for (const k of ["items_gross_cents", "items_vat_cents", "shipping_gross_cents", "shipping_vat_cents", "total_gross_cents"]) out[k] = r[k] == null ? null : Number(r[k]);
  out.refunded_total_cents = Number(r.refunded_total_cents ?? 0);
  out.attention = (r.attention as string[] | null) ?? [];
  out.assigned_to = r.assigned_to ? String(r.assigned_to) : null;
  return out as unknown as OrderRow;
}

const PAYMENT_COLS = "id, provider, provider_ref, intent_ref, status, amount_cents, checkout_url, refunded_cents, expires_at, created_at";

/** One order with its lines, payments, refunds and history. Queries run one after another: a transaction has one connection. */
async function load(db: Queryable, where: string, params: unknown[]): Promise<FullOrder | null> {
  const { rows } = await db.query<Record<string, unknown>>(`select * from orders where ${where} limit 1`, params);
  if (!rows.length) return null;
  const o = normalise(rows[0]);
  const items = await db.query<OrderItem>(
    "select engine_id, sku, manufacturer, code, title, unit_gross_cents, unit_vat_cents, vat_rate::float8 as vat_rate from order_items where order_id = $1 order by position",
    [o.id],
  );
  const payments = await db.query<PaymentRow>(`select ${PAYMENT_COLS} from payments where order_id = $1 order by created_at, id`, [o.id]);
  const refunds = await db.query<RefundRow>(
    "select id, payment_id, amount_cents, status, provider_ref, reason, error, actor, created_at from refunds where order_id = $1 order by created_at, id",
    [o.id],
  );
  const events = await db.query<OrderEvent>("select actor, type, from_status, to_status, data, created_at from order_events where order_id = $1 order by created_at, id", [o.id]);
  return {
    ...o,
    items: items.rows,
    payments: payments.rows.map((p) => ({ ...p, expires_at: iso(p.expires_at), created_at: iso(p.created_at)! })),
    refunds: refunds.rows.map((r) => ({ ...r, created_at: iso(r.created_at)! })),
    events: events.rows.map((e) => ({ ...e, created_at: iso(e.created_at)! })),
  };
}

export const getOrderById = async (id: string) => load(await getDb(), "id = $1", [id]);

export async function getOrderForCustomer(ref: string, token: string): Promise<FullOrder | null> {
  if (!/^EM-[0-9A-F]{8}$/.test(ref) || token.length < 20 || token.length > 100) return null;
  await expireStale();
  return load(await getDb(), "ref = $1 and token_hash = $2", [ref, sha(token)]);
}

/**
 * The private link to an order's page, as mailed to the buyer. The key in it is kept encrypted with the
 * session secret. If the secret has been changed since the order was placed, the key can no longer be read:
 * the link then leads to the order page without it, which a browser that already holds the order's cookie
 * opens and any other browser is told is private. An order must stay workable after a secret is rotated,
 * so this never throws.
 */
export function customerLink(o: Pick<OrderRow, "ref" | "token_enc" | "locale">): string {
  try {
    return orderUrl(o.ref, unseal(o.token_enc), o.locale);
  } catch {
    log.warn("order link key could not be read (was SESSION_SECRET changed?): mailing the order page without it", { ref: o.ref });
    return `${site.url}${localePath(toLocale(o.locale), orderPagePath(o.ref))}`;
  }
}

const bankOf = (o: Pick<OrderRow, "bank_snapshot">, s: Settings): BankSnapshot | null => (o.bank_snapshot?.iban ? o.bank_snapshot : s.bank.iban ? s.bank : null);

/** The account a customer was told to pay into for this order; the current settings only for older orders. */
export async function bankFor(o: Pick<OrderRow, "bank_snapshot">): Promise<BankSnapshot | null> {
  return bankOf(o, await getSettings());
}

// --- Building blocks (all take a transaction that already holds the order lock) ----------------------------

interface LockedOrder {
  id: string;
  ref: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  total_gross_cents: number | null;
  expires_at: string | null;
  attention: Attention[];
}

async function lockOrder(tx: Queryable, id: string): Promise<LockedOrder | null> {
  const { rows } = await tx.query<LockedOrder>("select id, ref, status, payment_method, total_gross_cents, expires_at, attention from orders where id = $1 for update", [id]);
  if (!rows.length) return null;
  return { ...rows[0], attention: rows[0].attention ?? [], expires_at: iso(rows[0].expires_at) };
}

/**
 * Moves an order from the status it was locked in to another. The update names the expected status as well
 * as the id: under the row lock it always matches, and if a code path ever forgot the lock it would change
 * nothing rather than overwrite another transition. Extra assignments in `set` use parameters from $4.
 */
async function setStatus(tx: Queryable, o: LockedOrder, to: OrderStatus, set = "", params: unknown[] = []) {
  const res = await tx.query<{ id: string }>(`update orders set status = $2${set ? `, ${set}` : ""}, updated_at = now() where id = $1 and status = $3 returning id`, [
    o.id,
    to,
    o.status,
    ...params,
  ]);
  if (!res.rows.length) throw new OrderError("state", o.status);
}

async function event(db: Queryable, orderId: string, actor: string, type: string, from: string | null, to: string | null, data: Record<string, unknown> = {}) {
  await db.query("insert into order_events (order_id, actor, type, from_status, to_status, data) values ($1,$2,$3,$4,$5,$6)", [
    orderId,
    actor,
    type,
    from,
    to,
    JSON.stringify(data),
  ]);
}

/** Queues the customer and team mails for a change, built from the order as the transaction leaves it. */
async function queueMails(tx: Queryable, kind: OrderMail, orderId: string, s: Settings, opts: { note?: string; refundCents?: number } = {}) {
  const o = await load(tx, "id = $1", [orderId]);
  if (!o) return;
  // A buyer whose data was removed has no address and no link: only the team's copy is written.
  const link = o.erased_at ? "" : customerLink(o);
  for (const m of orderMails(kind, o, { link, bank: bankOf(o, s), settings: s, note: opts.note, refundCents: opts.refundCents })) {
    if (o.erased_at && m.audience === "customer") continue;
    await enqueueMail(tx, m);
  }
}

/** Flags money that needs a person and, in the same transaction, queues a mail to the team about it. */
async function flag(tx: Queryable, orderId: string, a: Attention, detail: Record<string, string | number | null | undefined> = {}) {
  const before = (
    await tx.query<{ ref: string; name: string; status: OrderStatus; had: boolean }>("select ref, name, status, $2 = any(attention) as had from orders where id = $1", [orderId, a])
  ).rows[0];
  if (!before || before.had) return;
  await tx.query("update orders set attention = array_append(attention, $2), updated_at = now() where id = $1", [orderId, a]);
  // One mail when the flag is raised, not one per repeated notification.
  await enqueueMail(tx, moneyAlertMail({ id: orderId, ref: before.ref, name: before.name, status: before.status }, a, detail));
}

async function unflag(tx: Queryable, orderId: string, a: Attention) {
  await tx.query("update orders set attention = array_remove(attention, $2), updated_at = now() where id = $1", [orderId, a]);
}

async function release(db: Queryable, orderId: string) {
  const { rows } = await db.query<{ engine_id: string }>("delete from allocations where order_id = $1 returning engine_id", [orderId]);
  for (const r of rows) await db.query("update engines set stock_status = 'available', updated_at = now() where id = $1 and stock_status in ('reserved','sold')", [r.engine_id]);
  return rows.map((r) => r.engine_id);
}

/** Frees units whose quote hold has run out, so they can be ordered again. */
async function dropStaleHolds(db: Queryable, engineIds?: string[]) {
  if (engineIds) {
    await db.query(
      "delete from allocations a using reservations r where a.reservation_id = r.id and a.engine_id = any($1::text[]) and (r.status <> 'active' or r.ends_at <= now())",
      [engineIds],
    );
  } else {
    await db.query("delete from allocations a using reservations r where a.reservation_id = r.id and (r.status <> 'active' or r.ends_at <= now())");
  }
}

async function markPaid(tx: Queryable, o: LockedOrder, actor: string, type: string, data: Record<string, unknown>) {
  await setStatus(tx, o, "paid", "paid_at = now(), expires_at = null");
  await tx.query("update engines set stock_status = 'sold', updated_at = now() where id in (select engine_id from allocations where order_id = $1)", [o.id]);
  await event(tx, o.id, actor, type, o.status, "paid", data);
}

/** For a payment that arrived after the hold ran out: take the units again if nobody else has them. */
async function reacquire(tx: Queryable, orderId: string): Promise<boolean> {
  const ids = (await tx.query<{ engine_id: string }>("select engine_id from order_items where order_id = $1 order by engine_id", [orderId])).rows.map((r) => r.engine_id);
  if (!ids.length) return false;
  const engines = (
    await tx.query<{ id: string; publication: string; stock_status: string; is_example: boolean; is_demo: boolean }>(
      "select id, publication, stock_status, is_example, is_demo from engines where id = any($1::text[]) order by id for update",
      [ids],
    )
  ).rows;
  if (engines.length !== ids.length || engines.some((e) => e.publication !== "published" || (demoMode() ? !e.is_demo : e.is_example) || e.stock_status !== "available"))
    return false;
  await dropStaleHolds(tx, ids);
  const taken = await tx.query("select engine_id from allocations where engine_id = any($1::text[])", [ids]);
  if (taken.rows.length) return false;
  for (const id of ids) {
    await tx.query("insert into allocations (engine_id, order_id) values ($1, $2)", [id, orderId]);
    await tx.query("update engines set stock_status = 'reserved', updated_at = now() where id = $1", [id]);
  }
  return true;
}

async function closeCheckouts(open: { provider: string; provider_ref: string | null }[]) {
  for (const p of open) {
    if (!p.provider_ref || p.provider === "bank_transfer") continue;
    try {
      await providerByName(p.provider)?.expireCheckout(p.provider_ref);
    } catch (err) {
      // Not fatal: a payment that still arrives on this page is caught and flagged for a refund.
      log.warn("could not close a checkout page", { provider: p.provider, error: (err as Error).message });
    }
  }
}

// --- Expiry --------------------------------------------------------------------------------------------------

let lastSweep = 0;
/**
 * Releases the units of unpaid orders whose hold has run out. Runs from the scheduled job
 * (POST /api/jobs/expire) and, as a fallback, at most every 30 seconds when an order page is opened.
 */
export const expireStale = changesStock(expireStaleImpl);
async function expireStaleImpl(force = false) {
  if (!force && Date.now() - lastSweep < 30_000) return 0;
  lastSweep = Date.now();
  const s = await getSettings();
  const db = await getDb();
  await dropStaleHolds(db);
  const { rows } = await db.query<{ id: string }>(
    "select id from orders where status in ('pending_confirmation','awaiting_payment') and expires_at is not null and expires_at < now()",
  );
  let n = 0;
  for (const r of rows) {
    const closed = await db.transaction(async (tx) => {
      const o = await lockOrder(tx, r.id);
      if (!o || !OPEN.includes(o.status) || !o.expires_at || time(o.expires_at) >= Date.now()) return null;
      await setStatus(tx, o, "expired");
      const open = await tx.query<{ provider: string; provider_ref: string | null }>(
        "update payments set status = 'expired', updated_at = now() where order_id = $1 and status = 'pending' returning provider, provider_ref",
        [o.id],
      );
      const released = await release(tx, o.id);
      await event(tx, o.id, "system", "expired", o.status, "expired", { released });
      await queueMails(tx, "expired", o.id, s);
      return open.rows;
    });
    if (!closed) continue;
    n++;
    await closeCheckouts(closed);
  }
  if (n) await deliverOutbox();
  return n;
}

// --- Checkout ------------------------------------------------------------------------------------------------

export interface CheckoutInput {
  customerType: "private" | "business";
  name: string;
  email: string;
  phone: string;
  company: string;
  vatId: string;
  shipName: string;
  street: string;
  postcode: string;
  town: string;
  country: string;
  vin: string;
  vehicle: string;
  notes: string;
  paymentMethod: PaymentMethod;
  expectedItemsCents?: number;
  /** The language of the checkout page; English when a caller does not say. */
  locale?: string;
}

export async function quote(engineIds: string[], country: string, customerType: "private" | "business", vatId: string) {
  const s = await getSettings();
  const engines = (await Promise.all(engineIds.map((id) => getEngineForAdmin(id)))).filter((e) => e != null);
  const lines: { id: string; title: string; item: PricedItem; updatedAt: string }[] = [];
  const unavailable: string[] = [];
  for (const id of engineIds) {
    const e = engines.find((x) => x.id === id);
    if (!e || orderableRecord(e, s)) {
      unavailable.push(id);
      continue;
    }
    const p = verifiedPrice(e)!;
    lines.push({ id, title: `${e.manufacturer} ${e.code}`, item: priceItem(p.amountEur, p.vatIncluded!, p.vatRate!), updatedAt: e.updatedAt });
  }
  const rate = country ? s.ordering.rates[country] : undefined;
  const shipping = rate != null ? priceShipping(rate, s.ordering.shippingVatRate) : null;
  const home = s.ordering.homeCountry;
  const reasons: string[] = [];
  if (s.ordering.confirmBeforePayment) reasons.push("fitment");
  if (rate == null) reasons.push("delivery");
  // VAT across borders depends on facts only a person can check (a valid VAT ID, the OSS position).
  if (country && country !== home) {
    if (customerType === "business" && vatId) reasons.push("vat");
    else if (customerType === "private" && s.ordering.foreignConsumerVat === "confirm") reasons.push("vat");
  }
  return {
    lines,
    unavailable,
    shipping,
    reasons,
    totals: totals(
      lines.map((l) => l.item),
      shipping,
    ),
    methods: paymentMethods(s),
  };
}

/** "EM-" and eight hex digits: 32 bits, so two orders can draw the same one. placeOrder retries when they do. */
export const newOrderRef = () => `EM-${randomBytes(4).toString("hex").toUpperCase()}`;
const REF_ATTEMPTS = 5;

const isUniqueViolation = (err: unknown, constraint?: string) => {
  const e = err as { code?: string; message?: string; constraint?: string };
  const unique = e?.code === "23505" || /duplicate key/i.test(e?.message ?? "");
  return unique && (!constraint || e.constraint === constraint || (e.message ?? "").includes(constraint));
};

export const placeOrder = changesStock(placeOrderImpl);
async function placeOrderImpl(
  input: CheckoutInput,
  engineIds: string[],
  meta: { ipHash: string; origin: string; /** For tests: where order references come from. */ newRef?: () => string },
): Promise<{ ref: string; token: string; next: string }> {
  await expireStale(true);
  const s = await getSettings();
  if (!s.ordering.enabled) throw new OrderError("off");
  if (!engineIds.length) throw new OrderError("invalid", { cart: "empty" });
  if (!paymentMethods(s).includes(input.paymentMethod)) throw new OrderError("invalid", { paymentMethod: "unavailable" });
  if (!site.countries.includes(input.country as (typeof site.countries)[number])) throw new OrderError("invalid", { country: "country" });

  const q = await quote(engineIds, input.country, input.customerType, input.vatId);
  if (q.unavailable.length) throw new OrderError("unavailable", q.unavailable);
  if (input.expectedItemsCents != null && input.expectedItemsCents !== q.totals.itemsGross) throw new OrderError("changed", { itemsCents: q.totals.itemsGross });

  const status: OrderStatus = q.reasons.length ? "pending_confirmation" : "awaiting_payment";
  const token = randomBytes(24).toString("base64url");
  const sealed = seal(token);
  const bank = input.paymentMethod === "bank_transfer" && s.bank.iban ? s.bank : null;
  const db = await getDb();
  const draw = meta.newRef ?? newOrderRef;

  const write = (ref: string) =>
    db.transaction(async (tx) => {
      // Lock the units first (id order). Until commit nobody can change their price, publish state or holder.
      const ids = q.lines.map((l) => l.id).sort();
      const locked = (
        await tx.query<{ id: string; updated_at: Date | string; stock_status: string; publication: string }>(
          "select id, updated_at, stock_status, publication from engines where id = any($1::text[]) order by id for update",
          [ids],
        )
      ).rows;
      for (const l of q.lines) {
        const row = locked.find((r) => r.id === l.id);
        if (!row || row.publication !== "published" || row.stock_status !== "available") throw new OrderError("unavailable", [l.id]);
        // The listing was edited between pricing and now: price the order again rather than guess.
        if (time(row.updated_at) !== time(l.updatedAt)) throw new OrderError("changed", [l.id]);
      }
      await dropStaleHolds(tx, ids);

      const ins = await tx.query<{ id: string }>(
        `insert into orders (ref, token_hash, token_enc, status, customer_type, name, email, phone, company, vat_id, ship_name, ship_street,
           ship_postcode, ship_town, ship_country, vin, vehicle, notes, items_gross_cents, items_vat_cents, shipping_gross_cents, shipping_vat_cents,
           total_gross_cents, payment_method, confirm_reasons, expires_at, confirmed_at, ip_hash, bank_snapshot)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25, now() + make_interval(hours => $26), $27, $28, $29)
         returning id`,
        [
          ref,
          sha(token),
          sealed,
          status,
          input.customerType,
          input.name,
          input.email,
          input.phone,
          input.company || null,
          input.vatId || null,
          input.shipName || input.name,
          input.street,
          input.postcode,
          input.town,
          input.country,
          input.vin || null,
          input.vehicle || null,
          input.notes || null,
          q.totals.itemsGross,
          q.totals.itemsVat,
          q.totals.shippingGross,
          q.totals.shippingVat,
          q.totals.totalGross == null || status !== "awaiting_payment" ? null : q.totals.totalGross,
          input.paymentMethod,
          JSON.stringify(q.reasons),
          s.ordering.holdHours,
          status === "awaiting_payment" ? new Date().toISOString() : null,
          meta.ipHash,
          bank ? JSON.stringify(bank) : null,
        ],
      );
      const id = ins.rows[0].id;
      const position = new Map(q.lines.map((l, i) => [l.id, i]));
      for (const engineId of ids) {
        const l = q.lines.find((x) => x.id === engineId)!;
        const held = await tx.query("insert into allocations (engine_id, order_id) values ($1, $2) on conflict (engine_id) do nothing returning engine_id", [engineId, id]);
        if (!held.rows.length) throw new OrderError("unavailable", [engineId]);
        await tx.query("update engines set stock_status = 'reserved', updated_at = now() where id = $1", [engineId]);
        const e = (await tx.query<{ sku: string; manufacturer: string; engine_code: string }>("select sku, manufacturer, engine_code from engines where id = $1", [engineId]))
          .rows[0];
        await tx.query(
          "insert into order_items (order_id, engine_id, sku, manufacturer, code, title, unit_gross_cents, unit_vat_cents, vat_rate, position) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [id, engineId, e.sku, e.manufacturer, e.engine_code, `${e.manufacturer} ${displayCode(e.engine_code)}`, l.item.gross, l.item.vat, l.item.rate, position.get(engineId)],
        );
      }
      await event(tx, id, "customer", "placed", null, status, { reasons: q.reasons, method: input.paymentMethod });
      await tx.query("update orders set locale = $2 where id = $1", [id, toLocale(input.locale)]);
      await queueMails(tx, "placed", id, s);
      return id;
    });

  // A reference is 32 random bits. If it is already taken the whole transaction is rolled back and tried
  // again with a new one; nothing was held or queued by the failed attempt.
  let ref = "";
  let orderId = "";
  for (let attempt = 1; ; attempt++) {
    ref = draw();
    try {
      orderId = await write(ref);
      break;
    } catch (err) {
      if (attempt < REF_ATTEMPTS && isUniqueViolation(err, "orders_ref_key")) continue;
      throw err;
    }
  }

  await audit("customer", "order.place", "order", orderId, { ref, status });
  await deliverOutbox();

  let next = orderPagePath(ref);
  if (status === "awaiting_payment" && input.paymentMethod === "card") {
    try {
      next = await startPayment({ id: orderId, ref, email: input.email, token_enc: sealed }, meta.origin);
    } catch (err) {
      log.error("could not start checkout", err, { order: ref });
    }
  }
  return { ref, token, next };
}

// --- Card payment --------------------------------------------------------------------------------------------

const MIN_CHECKOUT_MS = 31 * 60_000; // Stripe refuses a checkout page that closes in under 30 minutes
const MAX_CHECKOUT_MS = 23 * 3600_000;
const REUSE_MARGIN_MS = 5 * 60_000;
const STARTING_MS = 30_000;

/**
 * Sends the buyer to a checkout page. One page per order at a time: a second click (another tab, a refresh,
 * an impatient double click) reuses the open page; a stale one is closed at the provider before a new one
 * is made. Two open pages would let one buyer pay twice.
 */
export async function startPayment(o: Pick<FullOrder, "id" | "ref" | "email" | "token_enc">, origin: string): Promise<string> {
  const provider = cardProvider();
  if (!provider) throw new OrderError("payment", "no card provider configured");
  const db = await getDb();

  const claim = await db.transaction(async (tx) => {
    const cur = await lockOrder(tx, o.id);
    if (!cur || cur.status !== "awaiting_payment" || cur.payment_method !== "card" || cur.total_gross_cents == null) throw new OrderError("state", cur?.status ?? null);
    const open = (
      await tx.query<{
        id: string;
        provider: string;
        provider_ref: string | null;
        checkout_url: string | null;
        expires_at: Date | string | null;
        created_at: Date | string;
        amount_cents: number;
      }>(
        "select id, provider, provider_ref, checkout_url, expires_at, created_at, amount_cents from payments where order_id = $1 and status = 'pending' and provider in ('stripe','sandbox') for update",
        [o.id],
      )
    ).rows[0];
    let superseded: { provider: string; provider_ref: string | null } | null = null;
    if (open) {
      const fresh = Date.now() - time(open.created_at) < STARTING_MS;
      if (!open.checkout_url && fresh) throw new OrderError("busy");
      const usable =
        open.provider === provider.name &&
        open.checkout_url &&
        open.expires_at != null &&
        time(open.expires_at) - Date.now() > REUSE_MARGIN_MS &&
        open.amount_cents === cur.total_gross_cents;
      if (usable) return { kind: "reuse" as const, url: open.checkout_url! };
      await tx.query("update payments set status = 'superseded', updated_at = now() where id = $1", [open.id]);
      await event(tx, o.id, "customer", "payment_superseded", cur.status, cur.status, { payment: open.id });
      superseded = { provider: open.provider, provider_ref: open.provider_ref };
    }
    const hold = cur.expires_at ? time(cur.expires_at) - Date.now() : MAX_CHECKOUT_MS;
    const expiresAt = new Date(Date.now() + Math.min(MAX_CHECKOUT_MS, Math.max(MIN_CHECKOUT_MS, hold)));
    const pay = await tx.query<{ id: string }>("insert into payments (order_id, provider, status, amount_cents, expires_at) values ($1, $2, 'pending', $3, $4) returning id", [
      o.id,
      provider.name,
      cur.total_gross_cents,
      expiresAt.toISOString(),
    ]);
    return { kind: "new" as const, paymentId: pay.rows[0].id, amountCents: cur.total_gross_cents, expiresAt, superseded };
  });
  if (claim.kind === "reuse") return claim.url;
  if (claim.superseded) await closeCheckouts([claim.superseded]);

  // The return address carries no secret: the buyer's browser already holds the order's cookie, and the
  // payment provider has no need to know it.
  // … and it is in the buyer's language.
  const lang = (await db.query<{ locale: string }>("select locale from orders where id = $1", [o.id])).rows[0]?.locale;
  const back = `${origin}${localePath(toLocale(lang), orderPagePath(o.ref))}`;
  let session: { providerRef: string; url: string };
  try {
    session = await provider.createCheckout({
      paymentId: claim.paymentId,
      ref: o.ref,
      amountCents: claim.amountCents,
      currency: "EUR",
      email: o.email,
      description: `${site.name} order ${o.ref}`,
      successUrl: `${back}?paid=1`,
      cancelUrl: `${back}?cancelled=1`,
      expiresAt: claim.expiresAt,
    });
  } catch (err) {
    await db.query("update payments set status = 'failed', updated_at = now() where id = $1 and status = 'pending'", [claim.paymentId]);
    log.error("checkout page could not be created", err, { order: o.ref });
    throw new OrderError("payment", "the payment page could not be opened");
  }
  await db.query("update payments set provider_ref = $2, checkout_url = $3, updated_at = now() where id = $1", [claim.paymentId, session.providerRef, session.url]);
  await event(db, o.id, "customer", "payment_started", "awaiting_payment", "awaiting_payment", { provider: provider.name, payment: claim.paymentId });
  return session.url;
}

// --- Provider events (webhooks and reconciliation) ------------------------------------------------------------

/**
 * Applies one provider event exactly once. The event id is recorded in the same transaction as its effect:
 * if anything fails, neither is kept and the provider's retry is applied in full.
 */
export const applyPaymentEvent = changesStock(applyPaymentEventImpl);
async function applyPaymentEventImpl(provider: string, ev: PaymentEvent): Promise<"applied" | "duplicate" | "ignored"> {
  const s = await getSettings();
  const db = await getDb();
  /** The order this event paid, if it did: its invoice is issued once the payment is safely stored. */
  let paidOrder: string | null = null;

  const result = await db.transaction(async (tx) => {
    const fresh = await tx.query("insert into webhook_events (provider, event_id) values ($1, $2) on conflict do nothing returning event_id", [provider, ev.eventId]);
    if (!fresh.rows.length) return "duplicate" as const;

    const found = (
      await tx.query<{ id: string; order_id: string }>(
        `select id, order_id from payments where provider = $1 and (($2::text is not null and provider_ref = $2) or ($3::text is not null and intent_ref = $3))
          order by created_at desc limit 1`,
        [provider, ev.providerRef, ev.intentRef],
      )
    ).rows[0];
    if (!found) {
      await tx.query("update webhook_events set outcome = 'no_payment' where provider = $1 and event_id = $2", [provider, ev.eventId]);
      return "ignored" as const;
    }
    // Lock order first, then the payment (the same order as every other path).
    const o = (await lockOrder(tx, found.order_id))!;
    const p = (await tx.query<PaymentRow & { order_id: string }>(`select ${PAYMENT_COLS}, order_id from payments where id = $1 for update`, [found.id])).rows[0];
    const actor = `provider:${provider}`;
    let outcome = "applied";

    if (ev.outcome === "succeeded") {
      if (["succeeded", "refunded", "partially_refunded"].includes(p.status)) {
        outcome = "already_paid";
      } else {
        const okAmount = ev.amountCents == null || ev.amountCents === p.amount_cents;
        const okCurrency = ev.currency == null || ev.currency.toUpperCase() === "EUR";
        await tx.query("update payments set status = 'succeeded', intent_ref = coalesce($2, intent_ref), last_event = $3, updated_at = now() where id = $1", [
          p.id,
          ev.intentRef,
          JSON.stringify(ev),
        ]);
        const received = { "Amount received": centsToDecimal(ev.amountCents ?? p.amount_cents), Currency: ev.currency ?? "EUR", Provider: provider };
        if (!okAmount || !okCurrency) {
          // Money arrived, but not the amount this order costs: never treat that as paid.
          await flag(tx, o.id, "payment_mismatch", { ...received, "Amount expected": centsToDecimal(p.amount_cents) });
          await event(tx, o.id, actor, "payment_mismatch", o.status, o.status, { payment: p.id, expectedCents: p.amount_cents, gotCents: ev.amountCents, currency: ev.currency });
          outcome = "mismatch";
        } else if (o.status === "awaiting_payment") {
          await markPaid(tx, o, actor, "paid", { payment: p.id });
          await queueMails(tx, "paid", o.id, s);
          paidOrder = o.id;
        } else if (o.status === "expired" && (await reacquire(tx, o.id))) {
          // Paid a little late, but the engine is still free: honour the payment.
          await markPaid(tx, o, actor, "paid_after_expiry", { payment: p.id });
          await queueMails(tx, "paid", o.id, s);
          paidOrder = o.id;
        } else if (PAID.includes(o.status)) {
          await flag(tx, o.id, "duplicate_payment", received);
          await event(tx, o.id, actor, "duplicate_payment", o.status, o.status, { payment: p.id, amountCents: p.amount_cents });
          outcome = "duplicate_payment";
        } else {
          // Cancelled, expired with the unit gone, or already refunded: the money must go back.
          await flag(tx, o.id, "refund_due", received);
          await event(tx, o.id, actor, "paid_after_close", o.status, o.status, { payment: p.id, amountCents: p.amount_cents });
          outcome = "refund_due";
        }
      }
    } else if (ev.outcome === "refunded") {
      outcome = await applyProviderRefund(tx, o, p, ev, actor);
    } else if (p.status === "pending") {
      await tx.query("update payments set status = $2, last_event = $3, updated_at = now() where id = $1", [p.id, ev.outcome, JSON.stringify(ev)]);
      await event(tx, o.id, actor, `payment_${ev.outcome}`, o.status, o.status, { payment: p.id });
    } else {
      outcome = "stale";
    }
    await tx.query("update webhook_events set outcome = $3 where provider = $1 and event_id = $2", [provider, ev.eventId, outcome]);
    return "applied" as const;
  });

  if (paidOrder) await issueInvoiceAfterPayment(paidOrder);
  if (result === "applied") await deliverOutbox();
  return result;
}

/** A refund reported by the provider: ours confirmed, or one made in the provider's dashboard. */
async function applyProviderRefund(tx: Queryable, o: LockedOrder, p: PaymentRow, ev: PaymentEvent, actor: string): Promise<string> {
  // The provider reports the total refunded so far on the payment, not this refund alone.
  const cumulative = ev.amountCents ?? p.amount_cents;
  let known = p.refunded_cents ?? 0;
  const pending = (await tx.query<{ id: string; amount_cents: number }>("select id, amount_cents from refunds where payment_id = $1 and status = 'pending' for update", [p.id]))
    .rows[0];
  if (pending && cumulative >= known + pending.amount_cents) {
    await tx.query("update refunds set status = 'succeeded', updated_at = now() where id = $1", [pending.id]);
    await bookRefund(tx, o, p.id, pending.amount_cents, actor);
    known += pending.amount_cents;
  }
  if (cumulative > known) {
    const extra = remainingCents(cumulative, known);
    await tx.query("insert into refunds (payment_id, order_id, amount_cents, status, reason, actor) values ($1, $2, $3, 'succeeded', $4, $5)", [
      p.id,
      o.id,
      extra,
      "made at the payment provider",
      actor,
    ]);
    await bookRefund(tx, o, p.id, extra, actor);
    return "external_refund";
  }
  return "refund_confirmed";
}

/** Books a succeeded refund on the payment and the order, and closes the order once all its money is back. */
async function bookRefund(tx: Queryable, o: LockedOrder, paymentId: string, amountCents: number, actor: string): Promise<boolean> {
  await tx.query(
    `update payments set refunded_cents = coalesce(refunded_cents, 0) + $2,
       status = case when coalesce(refunded_cents, 0) + $2 >= amount_cents then 'refunded' else 'partially_refunded' end, updated_at = now()
     where id = $1`,
    [paymentId, amountCents],
  );
  await tx.query("update orders set refunded_total_cents = refunded_total_cents + $2, updated_at = now() where id = $1", [o.id, amountCents]);
  const kept = (
    await tx.query<{ kept: number }>(
      "select coalesce(sum(amount_cents - coalesce(refunded_cents, 0)), 0)::int as kept from payments where order_id = $1 and status in ('succeeded','partially_refunded')",
      [o.id],
    )
  ).rows[0].kept;
  const cur = (await tx.query<{ status: OrderStatus; total_gross_cents: number | null }>("select status, total_gross_cents from orders where id = $1", [o.id])).rows[0];
  let closed = false;
  if (kept <= 0) {
    for (const a of ["refund_due", "duplicate_payment", "refund_failed", "payment_mismatch"] as const) await unflag(tx, o.id, a);
    if (PAID.includes(cur.status)) {
      await setStatus(tx, { ...o, status: cur.status }, "refunded", "refunded_at = now()");
      await event(tx, o.id, actor, "refunded", cur.status, "refunded", { amountCents });
      closed = true;
    } else {
      await event(tx, o.id, actor, "refund_settled", cur.status, cur.status, { amountCents });
    }
  } else {
    // Money kept is back to the order total: the duplicate has been returned.
    if (cur.total_gross_cents != null && kept <= cur.total_gross_cents) await unflag(tx, o.id, "duplicate_payment");
    await event(tx, o.id, actor, "partial_refund", cur.status, cur.status, { amountCents, keptCents: kept });
  }
  return closed;
}

// --- Team actions ------------------------------------------------------------------------------------------

async function transition(
  id: string,
  actor: string,
  from: OrderStatus[],
  to: OrderStatus,
  set: string,
  params: unknown[],
  type: string,
  data: Record<string, unknown> = {},
  mail?: { kind: OrderMail; note?: string },
) {
  const s = await getSettings();
  const db = await getDb();
  let prev: OrderStatus | null = null;
  const open = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, id);
    if (!o) throw new OrderError("not_found");
    if (!from.includes(o.status)) throw new OrderError("state", o.status);
    prev = o.status;
    await setStatus(tx, o, to, set, params);
    let closed: { provider: string; provider_ref: string | null }[] = [];
    if (to === "cancelled" || to === "expired") {
      closed = (
        await tx.query<{ provider: string; provider_ref: string | null }>(
          "update payments set status = 'cancelled', updated_at = now() where order_id = $1 and status = 'pending' returning provider, provider_ref",
          [id],
        )
      ).rows;
      data.released = await release(tx, id);
    }
    await event(tx, id, actor, type, o.status, to, data);
    if (mail) await queueMails(tx, mail.kind, id, s, { note: mail.note });
    return closed;
  });
  await closeCheckouts(open);
  await audit(actor, `order.${type}`, "order", id, { from: prev, to, ...data });
  await deliverOutbox();
  return (await getOrderById(id))!;
}

/** The team confirms fit and delivery; `shippingCents` is the delivery price including VAT. */
export async function confirmOrder(id: string, actor: string, shippingCents: number, note: string) {
  const s = await getSettings();
  const o = await getOrderById(id);
  if (!o) throw new OrderError("not_found");
  const items = o.items.map((i) => ({ gross: i.unit_gross_cents, vat: i.unit_vat_cents, rate: i.vat_rate }));
  const t = totals(items, shippingFromCents(shippingCents, s.ordering.shippingVatRate));
  const bank = o.payment_method === "bank_transfer" && s.bank.iban ? JSON.stringify(s.bank) : null;
  return transition(
    id,
    actor,
    ["pending_confirmation"],
    "awaiting_payment",
    "shipping_gross_cents = $4, shipping_vat_cents = $5, total_gross_cents = $6, confirmed_at = now(), expires_at = now() + make_interval(hours => $7), bank_snapshot = coalesce($8::jsonb, bank_snapshot)",
    [t.shippingGross, t.shippingVat, t.totalGross, s.ordering.holdHours, bank],
    "confirmed",
    { shippingCents, note },
    { kind: "confirmed", note },
  );
}

/** Records a bank transfer. A transfer that arrives after the hold ran out is accepted if the units are still free. */
export const markPaidByTransfer = changesStock(markPaidByTransferImpl);
async function markPaidByTransferImpl(id: string, actor: string, reference: string) {
  const s = await getSettings();
  const db = await getDb();
  try {
    await db.transaction(async (tx) => {
      const o = await lockOrder(tx, id);
      if (!o) throw new OrderError("not_found");
      if (o.total_gross_cents == null || !["awaiting_payment", "expired"].includes(o.status)) throw new OrderError("state", o.status);
      if (o.status === "expired" && !(await reacquire(tx, o.id))) throw new OrderError("unavailable", "the units have been released and are no longer free");
      const pay = await tx.query<{ id: string }>(
        "insert into payments (order_id, provider, provider_ref, status, amount_cents) values ($1, 'bank_transfer', $2, 'succeeded', $3) returning id",
        [id, reference || `transfer-${o.ref}`, o.total_gross_cents],
      );
      await markPaid(tx, o, actor, o.status === "expired" ? "paid_after_expiry" : "paid", { reference, payment: pay.rows[0].id });
      await queueMails(tx, "paid", id, s);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new OrderError("state", "that transfer reference is already recorded");
    throw err;
  }
  await audit(actor, "order.paid", "order", id, { reference });
  await issueInvoiceAfterPayment(id);
  await deliverOutbox();
  return (await getOrderById(id))!;
}

export async function shipOrder(id: string, actor: string, carrier: string, trackingNumber: string, trackingUrl: string) {
  return transition(
    id,
    actor,
    ["paid"],
    "shipped",
    "shipped_at = now(), carrier = $4, tracking_number = $5, tracking_url = $6",
    [carrier, trackingNumber || null, trackingUrl || null],
    "shipped",
    { carrier, trackingNumber },
    { kind: "shipped" },
  );
}

export async function deliverOrder(id: string, actor: string) {
  return transition(id, actor, ["shipped"], "delivered", "delivered_at = now()", [], "delivered", {}, { kind: "delivered" });
}

export const cancelOrder = changesStock(cancelOrderImpl);
async function cancelOrderImpl(id: string, actor: string, reason: string) {
  return transition(id, actor, OPEN, "cancelled", "cancelled_at = now(), cancel_reason = $4", [reason || null], "cancelled", { reason }, { kind: "cancelled", note: reason });
}

export interface RefundOptions {
  /** Cents to refund; null refunds everything left on the payment. */
  amountCents: number | null;
  restock: boolean;
  note: string;
  paymentId?: string;
}

const REFUNDABLE_FLAGS: Attention[] = ["refund_due", "duplicate_payment", "payment_mismatch", "refund_failed"];

/**
 * Refunds a payment in full or in part. The refund is claimed in the database first (one in flight per
 * payment), sent to the provider with the refund id as idempotency key, then booked. A failure is recorded
 * and flagged; a crash in between is finished by reconciliation.
 */
export const refundOrder = changesStock(refundOrderImpl);
async function refundOrderImpl(id: string, actor: string, opts: RefundOptions) {
  const db = await getDb();
  const claim = await (async () => {
    try {
      return await db.transaction(async (tx) => {
        const o = await lockOrder(tx, id);
        if (!o) throw new OrderError("not_found");
        if (!PAID.includes(o.status) && !o.attention.some((a) => REFUNDABLE_FLAGS.includes(a))) throw new OrderError("state", o.status);
        const pays = (
          await tx.query<PaymentRow>(
            `select ${PAYMENT_COLS} from payments where order_id = $1 and status in ('succeeded','partially_refunded') order by created_at desc, id for update`,
            [id],
          )
        ).rows;
        const left = (p: PaymentRow) => remainingCents(p.amount_cents, p.refunded_cents);
        const p = opts.paymentId ? pays.find((x) => x.id === opts.paymentId) : pays.find((x) => left(x) > 0);
        if (!p || left(p) <= 0) throw new OrderError("payment", "no payment with money left to refund");
        const cents = opts.amountCents == null ? left(p) : opts.amountCents;
        if (!Number.isInteger(cents) || !(cents > 0) || cents > left(p)) throw new OrderError("invalid", { amount: `between 0.01 and ${centsToDecimal(left(p))}` });
        const r = await tx.query<{ id: string }>(
          "insert into refunds (payment_id, order_id, amount_cents, status, reason, actor) values ($1, $2, $3, 'pending', $4, $5) returning id",
          [p.id, id, cents, opts.note || null, actor],
        );
        await event(tx, id, actor, "refund_requested", o.status, o.status, { payment: p.id, amountCents: cents });
        return { refundId: r.rows[0].id, payment: p, cents };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new OrderError("state", "a refund for this payment is already in progress");
      throw err;
    }
  })();

  let providerRef = opts.note || "recorded by the team";
  if (claim.payment.provider !== "bank_transfer") {
    const provider = providerByName(claim.payment.provider);
    try {
      if (!provider || !claim.payment.intent_ref) throw new Error("the payment provider is not configured, or the payment has no reference to refund");
      providerRef = (await provider.refund(claim.payment.intent_ref, claim.cents, claim.refundId)).id;
    } catch (err) {
      const msg = (err as Error).message.slice(0, 300);
      await db.transaction(async (tx) => {
        const o = (await lockOrder(tx, id))!;
        await tx.query("update refunds set status = 'failed', error = $2, updated_at = now() where id = $1 and status = 'pending'", [claim.refundId, msg]);
        await flag(tx, id, "refund_failed", { Amount: centsToDecimal(claim.cents), Error: msg });
        await event(tx, id, actor, "refund_failed", o.status, o.status, { payment: claim.payment.id, error: msg });
      });
      await deliverOutbox();
      log.error("refund failed at the provider", err, { order: id });
      throw new OrderError("payment", msg);
    }
  }

  const closed = await settleRefund(claim.refundId, providerRef, actor, opts.restock, opts.note);
  await audit(actor, "order.refund", "order", id, { amountCents: claim.cents, restock: opts.restock, closed });
  return (await getOrderById(id))!;
}

/**
 * Books a pending refund as done and queues the customer's refund mail in the same transaction. Safe to
 * call twice: the second call finds nothing pending and does nothing.
 */
export const settleRefund = changesStock(settleRefundImpl);
async function settleRefundImpl(refundId: string, providerRef: string, actor: string, restock = false, note = ""): Promise<boolean> {
  const s = await getSettings();
  const db = await getDb();
  const closed = await db.transaction(async (tx) => {
    const r = (await tx.query<{ order_id: string; payment_id: string }>("select order_id, payment_id from refunds where id = $1", [refundId])).rows[0];
    if (!r) return false;
    const o = (await lockOrder(tx, r.order_id))!;
    await tx.query("select id from payments where id = $1 for update", [r.payment_id]);
    const done = await tx.query<{ amount_cents: number }>(
      "update refunds set status = 'succeeded', provider_ref = $2, updated_at = now() where id = $1 and status = 'pending' returning amount_cents",
      [refundId, providerRef],
    );
    if (!done.rows.length) return false;
    const wasClosed = await bookRefund(tx, o, r.payment_id, done.rows[0].amount_cents, actor);
    if (wasClosed && restock) await release(tx, o.id);
    await queueMails(tx, "refunded", o.id, s, { note, refundCents: done.rows[0].amount_cents });
    return wasClosed;
  });
  await deliverOutbox();
  return closed;
}

/** Raises "refund result unknown" on an order (reconciliation), with the team mail. */
export async function flagRefundUnknown(orderId: string, refundId: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!o) return;
    await flag(tx, orderId, "refund_unknown", { Refund: refundId });
    await event(tx, orderId, "system:reconcile", "refund_unknown", o.status, o.status, { refund: refundId });
  });
  await deliverOutbox();
}

/** Clears a money flag that was resolved outside the system (with the reason recorded). */
export async function resolveAttention(id: string, actor: string, a: Attention, note: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, id);
    if (!o) throw new OrderError("not_found");
    await unflag(tx, id, a);
    await event(tx, id, actor, "attention_resolved", o.status, o.status, { flag: a, note });
  });
  await audit(actor, "order.attention_resolved", "order", id, { flag: a, note });
}

/** `assigned`: a member of staff's id, or "none" for orders that belong to nobody. */
export async function listOrders(f: { status?: string; q?: string; attention?: boolean; assigned?: string } = {}) {
  await expireStale();
  const db = await getDb();
  const where: string[] = ["true"];
  const params: unknown[] = [];
  if (f.status && (ORDER_STATUSES as readonly string[]).includes(f.status)) {
    params.push(f.status);
    where.push(`status = $${params.length}`);
  }
  if (f.attention) where.push("cardinality(attention) > 0");
  if (f.assigned === "none") where.push("assigned_to is null");
  else if (f.assigned && /^[0-9a-f-]{36}$/.test(f.assigned)) {
    params.push(f.assigned);
    where.push(`assigned_to = $${params.length}`);
  }
  if (f.q) {
    params.push(`%${f.q.toLowerCase()}%`);
    where.push(`(lower(ref) like $${params.length} or lower(email) like $${params.length} or lower(name) like $${params.length})`);
  }
  const { rows } = await db.query<Record<string, unknown>>(
    `select o.*, (select string_agg(code, ', ' order by i.position) from order_items i where i.order_id = o.id) as codes
       from orders o where ${where.join(" and ")} order by created_at desc limit 200`,
    params,
  );
  return rows.map((r) => ({ ...normalise(r), codes: String(r.codes ?? "") }));
}

export async function orderCounts(): Promise<Record<string, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ status: string; n: number }>("select status, count(*)::int as n from orders group by status");
  const attention = await db.query<{ n: number }>("select count(*)::int as n from orders where cardinality(attention) > 0");
  return { ...Object.fromEntries(rows.map((r) => [r.status, r.n])), attention: attention.rows[0].n };
}
