import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { site } from "@/config/site";
import { audit, getDb, type Queryable } from "@/lib/db";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { verifiedPrice } from "@/lib/inventory/rules";
import { getSettings } from "@/lib/settings";
import { cardProvider, providerByName, type PaymentEvent } from "@/lib/payments";
import { log } from "@/lib/log";
import { seal, unseal } from "@/lib/seal";
import { orderableRecord, paymentMethods, type PaymentMethod } from "./eligibility";
import { priceItem, priceShipping, toCents, toEur, totals, type PricedItem } from "./pricing";
import { displayCode } from "@/lib/format";
import { notify } from "./mails";

// Concurrency rules for everything below:
// * Every change to an order happens in one transaction that first locks the order row (`for update`).
//   Locks are always taken in the order: order -> payments -> refunds -> engines (by id). No two code paths
//   take them in a different order, so they queue instead of deadlocking.
// * Engine rows are locked before a unit is allocated; `allocations` (primary key engine_id) is the single
//   record of who holds a unit, for orders and quote holds alike.
// * Calls to the payment provider never happen inside a transaction. State is claimed first (a pending
//   payment or refund row, guarded by a unique index), the provider is called, and the result is booked in
//   a second transaction. Reconciliation (lib/jobs.ts) finishes anything a crash left in between.

export const ORDER_STATUSES = ["pending_confirmation", "awaiting_payment", "paid", "shipped", "delivered", "cancelled", "expired", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
const OPEN: OrderStatus[] = ["pending_confirmation", "awaiting_payment"];
const PAID: OrderStatus[] = ["paid", "shipped", "delivered"];

/** Flags on an order that mean money needs a person. */
export const ATTENTION = ["refund_due", "duplicate_payment", "payment_mismatch", "refund_failed", "refund_unknown"] as const;
export type Attention = (typeof ATTENTION)[number];

export class OrderError extends Error {
  constructor(
    public code: "unavailable" | "invalid" | "not_found" | "state" | "payment" | "off" | "changed" | "busy",
    public detail: unknown = null,
  ) {
    super(code);
  }
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export const orderPath = (ref: string, token: string) => `/orders/${ref}?t=${encodeURIComponent(token)}`;
export const orderUrl = (ref: string, token: string) => `${site.url}${orderPath(ref, token)}`;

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
  items_gross: number;
  items_vat: number;
  shipping_gross: number | null;
  shipping_vat: number | null;
  total_gross: number | null;
  refunded_total: number;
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
  created_at: string;
  updated_at: string;
}
export interface OrderItem {
  engine_id: string;
  sku: string;
  manufacturer: string;
  code: string;
  title: string;
  unit_gross: number;
  unit_vat: number;
  vat_rate: number;
}
export interface PaymentRow {
  id: string;
  provider: "stripe" | "sandbox" | "bank_transfer";
  provider_ref: string | null;
  intent_ref: string | null;
  status: "pending" | "succeeded" | "failed" | "expired" | "cancelled" | "refunded" | "partially_refunded" | "superseded";
  amount: number;
  checkout_url: string | null;
  refunded_amount: number | null;
  expires_at: string | null;
  created_at: string;
}
export interface RefundRow {
  id: string;
  payment_id: string;
  amount: number;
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
  for (const k of ["expires_at", "confirmed_at", "paid_at", "shipped_at", "delivered_at", "cancelled_at", "refunded_at", "created_at", "updated_at"]) out[k] = iso(r[k]);
  for (const k of ["items_gross", "items_vat", "shipping_gross", "shipping_vat", "total_gross"]) out[k] = r[k] == null ? null : Number(r[k]);
  out.refunded_total = Number(r.refunded_total ?? 0);
  out.attention = (r.attention as string[] | null) ?? [];
  return out as unknown as OrderRow;
}

const PAYMENT_COLS = "id, provider, provider_ref, intent_ref, status, amount::float8 as amount, checkout_url, refunded_amount::float8 as refunded_amount, expires_at, created_at";

async function load(db: Queryable, where: string, params: unknown[]): Promise<FullOrder | null> {
  const { rows } = await db.query<Record<string, unknown>>(`select * from orders where ${where} limit 1`, params);
  if (!rows.length) return null;
  const o = normalise(rows[0]);
  const [items, payments, refunds, events] = await Promise.all([
    db.query<OrderItem>(
      "select engine_id, sku, manufacturer, code, title, unit_gross::float8 as unit_gross, unit_vat::float8 as unit_vat, vat_rate::float8 as vat_rate from order_items where order_id = $1 order by position",
      [o.id],
    ),
    db.query<PaymentRow>(`select ${PAYMENT_COLS} from payments where order_id = $1 order by created_at, id`, [o.id]),
    db.query<RefundRow>(
      "select id, payment_id, amount::float8 as amount, status, provider_ref, reason, error, actor, created_at from refunds where order_id = $1 order by created_at, id",
      [o.id],
    ),
    db.query<OrderEvent>("select actor, type, from_status, to_status, data, created_at from order_events where order_id = $1 order by created_at, id", [o.id]),
  ]);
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

export const customerLink = (o: Pick<OrderRow, "ref" | "token_enc">) => orderUrl(o.ref, unseal(o.token_enc));
export const customerPath = (o: Pick<OrderRow, "ref" | "token_enc">) => orderPath(o.ref, unseal(o.token_enc));

/** The account a customer was told to pay into for this order; the current settings only for older orders. */
export async function bankFor(o: Pick<OrderRow, "bank_snapshot">): Promise<BankSnapshot | null> {
  if (o.bank_snapshot?.iban) return o.bank_snapshot;
  const s = await getSettings();
  return s.bank.iban ? s.bank : null;
}

// --- Building blocks (all take a transaction that already holds the order lock) ----------------------------

interface LockedOrder {
  id: string;
  ref: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  total_gross: number | null;
  expires_at: string | null;
  attention: Attention[];
}

async function lockOrder(tx: Queryable, id: string): Promise<LockedOrder | null> {
  const { rows } = await tx.query<LockedOrder>(
    "select id, ref, status, payment_method, total_gross::float8 as total_gross, expires_at, attention from orders where id = $1 for update",
    [id],
  );
  if (!rows.length) return null;
  return { ...rows[0], attention: rows[0].attention ?? [], expires_at: iso(rows[0].expires_at) };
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

async function flag(tx: Queryable, orderId: string, a: Attention) {
  await tx.query("update orders set attention = case when $2 = any(attention) then attention else array_append(attention, $2) end, updated_at = now() where id = $1", [orderId, a]);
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
  await tx.query("update orders set status = 'paid', paid_at = now(), expires_at = null, updated_at = now() where id = $1", [o.id]);
  await tx.query("update engines set stock_status = 'sold', updated_at = now() where id in (select engine_id from allocations where order_id = $1)", [o.id]);
  await event(tx, o.id, actor, type, o.status, "paid", data);
}

/** For a payment that arrived after the hold ran out: take the units again if nobody else has them. */
async function reacquire(tx: Queryable, orderId: string): Promise<boolean> {
  const ids = (await tx.query<{ engine_id: string }>("select engine_id from order_items where order_id = $1 order by engine_id", [orderId])).rows.map((r) => r.engine_id);
  if (!ids.length) return false;
  const engines = (
    await tx.query<{ id: string; publication: string; stock_status: string; is_example: boolean }>(
      "select id, publication, stock_status, is_example from engines where id = any($1::text[]) order by id for update",
      [ids],
    )
  ).rows;
  if (engines.length !== ids.length || engines.some((e) => e.publication !== "published" || e.is_example || e.stock_status !== "available")) return false;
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
export async function expireStale(force = false) {
  if (!force && Date.now() - lastSweep < 30_000) return 0;
  lastSweep = Date.now();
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
      await tx.query("update orders set status = 'expired', updated_at = now() where id = $1", [o.id]);
      const open = await tx.query<{ provider: string; provider_ref: string | null }>(
        "update payments set status = 'expired', updated_at = now() where order_id = $1 and status = 'pending' returning provider, provider_ref",
        [o.id],
      );
      const released = await release(tx, o.id);
      await event(tx, o.id, "system", "expired", o.status, "expired", { released });
      return open.rows;
    });
    if (!closed) continue;
    n++;
    await closeCheckouts(closed);
    const o = await getOrderById(r.id);
    if (o) await notify("expired", o);
  }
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

const newRef = () => `EM-${randomBytes(4).toString("hex").toUpperCase()}`;

export async function placeOrder(input: CheckoutInput, engineIds: string[], meta: { ipHash: string; origin: string }): Promise<{ ref: string; token: string; next: string }> {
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
  const ref = newRef();
  const bank = input.paymentMethod === "bank_transfer" && s.bank.iban ? s.bank : null;
  const db = await getDb();

  const orderId = await db.transaction(async (tx) => {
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
         ship_postcode, ship_town, ship_country, vin, vehicle, notes, items_gross, items_vat, shipping_gross, shipping_vat, total_gross,
         payment_method, confirm_reasons, expires_at, confirmed_at, ip_hash, bank_snapshot)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25, now() + make_interval(hours => $26), $27, $28, $29)
       returning id`,
      [
        ref,
        sha(token),
        seal(token),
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
        toEur(q.totals.itemsGross),
        toEur(q.totals.itemsVat),
        q.totals.shippingGross == null ? null : toEur(q.totals.shippingGross),
        q.totals.shippingVat == null ? null : toEur(q.totals.shippingVat),
        q.totals.totalGross == null || status !== "awaiting_payment" ? null : toEur(q.totals.totalGross),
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
        "insert into order_items (order_id, engine_id, sku, manufacturer, code, title, unit_gross, unit_vat, vat_rate, position) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [
          id,
          engineId,
          e.sku,
          e.manufacturer,
          e.engine_code,
          `${e.manufacturer} ${displayCode(e.engine_code)}`,
          toEur(l.item.gross),
          toEur(l.item.vat),
          l.item.rate,
          position.get(engineId),
        ],
      );
    }
    await event(tx, id, "customer", "placed", null, status, { reasons: q.reasons, method: input.paymentMethod });
    return id;
  });

  await audit("customer", "order.place", "order", orderId, { ref, status });
  const order = (await getOrderById(orderId))!;
  await notify("placed", order);

  let next = orderPath(ref, token);
  if (status === "awaiting_payment" && input.paymentMethod === "card") {
    try {
      next = await startPayment(order, meta.origin);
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
    if (!cur || cur.status !== "awaiting_payment" || cur.payment_method !== "card" || cur.total_gross == null) throw new OrderError("state", cur?.status ?? null);
    const open = (
      await tx.query<{
        id: string;
        provider: string;
        provider_ref: string | null;
        checkout_url: string | null;
        expires_at: Date | string | null;
        created_at: Date | string;
        amount: number;
      }>(
        "select id, provider, provider_ref, checkout_url, expires_at, created_at, amount::float8 as amount from payments where order_id = $1 and status = 'pending' and provider in ('stripe','sandbox') for update",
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
        toCents(open.amount) === toCents(cur.total_gross);
      if (usable) return { kind: "reuse" as const, url: open.checkout_url! };
      await tx.query("update payments set status = 'superseded', updated_at = now() where id = $1", [open.id]);
      await event(tx, o.id, "customer", "payment_superseded", cur.status, cur.status, { payment: open.id });
      superseded = { provider: open.provider, provider_ref: open.provider_ref };
    }
    const hold = cur.expires_at ? time(cur.expires_at) - Date.now() : MAX_CHECKOUT_MS;
    const expiresAt = new Date(Date.now() + Math.min(MAX_CHECKOUT_MS, Math.max(MIN_CHECKOUT_MS, hold)));
    const pay = await tx.query<{ id: string }>("insert into payments (order_id, provider, status, amount, expires_at) values ($1, $2, 'pending', $3, $4) returning id", [
      o.id,
      provider.name,
      cur.total_gross,
      expiresAt.toISOString(),
    ]);
    return { kind: "new" as const, paymentId: pay.rows[0].id, amount: cur.total_gross, expiresAt, superseded };
  });
  if (claim.kind === "reuse") return claim.url;
  if (claim.superseded) await closeCheckouts([claim.superseded]);

  const back = `${origin}${customerPath(o)}`;
  let session: { providerRef: string; url: string };
  try {
    session = await provider.createCheckout({
      paymentId: claim.paymentId,
      ref: o.ref,
      amountCents: toCents(claim.amount),
      currency: "EUR",
      email: o.email,
      description: `${site.name} order ${o.ref}`,
      successUrl: `${back}&paid=1`,
      cancelUrl: `${back}&cancelled=1`,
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

type Mail = Parameters<typeof notify>[0];

/**
 * Applies one provider event exactly once. The event id is recorded in the same transaction as its effect:
 * if anything fails, neither is kept and the provider's retry is applied in full.
 */
export async function applyPaymentEvent(provider: string, ev: PaymentEvent): Promise<"applied" | "duplicate" | "ignored"> {
  const db = await getDb();
  const mails: { kind: Mail; orderId: string; amount?: number }[] = [];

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
        const okAmount = ev.amountCents == null || ev.amountCents === toCents(p.amount);
        const okCurrency = ev.currency == null || ev.currency.toUpperCase() === "EUR";
        await tx.query("update payments set status = 'succeeded', intent_ref = coalesce($2, intent_ref), last_event = $3, updated_at = now() where id = $1", [
          p.id,
          ev.intentRef,
          JSON.stringify(ev),
        ]);
        if (!okAmount || !okCurrency) {
          // Money arrived, but not the amount this order costs: never treat that as paid.
          await flag(tx, o.id, "payment_mismatch");
          await event(tx, o.id, actor, "payment_mismatch", o.status, o.status, { payment: p.id, expected: p.amount, got: ev.amountCents, currency: ev.currency });
          outcome = "mismatch";
        } else if (o.status === "awaiting_payment") {
          await markPaid(tx, o, actor, "paid", { payment: p.id });
          mails.push({ kind: "paid", orderId: o.id });
        } else if (o.status === "expired" && (await reacquire(tx, o.id))) {
          // Paid a little late, but the engine is still free: honour the payment.
          await markPaid(tx, o, actor, "paid_after_expiry", { payment: p.id });
          mails.push({ kind: "paid", orderId: o.id });
        } else if (PAID.includes(o.status)) {
          await flag(tx, o.id, "duplicate_payment");
          await event(tx, o.id, actor, "duplicate_payment", o.status, o.status, { payment: p.id, amount: p.amount });
          outcome = "duplicate_payment";
        } else {
          // Cancelled, expired with the unit gone, or already refunded: the money must go back.
          await flag(tx, o.id, "refund_due");
          await event(tx, o.id, actor, "paid_after_close", o.status, o.status, { payment: p.id, amount: p.amount });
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

  for (const m of mails) {
    const o = await getOrderById(m.orderId);
    if (o) await notify(m.kind, o);
  }
  return result;
}

/** A refund reported by the provider: ours confirmed, or one made in the provider's dashboard. */
async function applyProviderRefund(tx: Queryable, o: LockedOrder, p: PaymentRow, ev: PaymentEvent, actor: string): Promise<string> {
  const cumulative = ev.amountCents ?? toCents(p.amount);
  let known = toCents(p.refunded_amount ?? 0);
  const pending = (
    await tx.query<{ id: string; amount: number }>("select id, amount::float8 as amount from refunds where payment_id = $1 and status = 'pending' for update", [p.id])
  ).rows[0];
  if (pending && cumulative >= known + toCents(pending.amount)) {
    await tx.query("update refunds set status = 'succeeded', updated_at = now() where id = $1", [pending.id]);
    await bookRefund(tx, o, p.id, pending.amount, actor);
    known += toCents(pending.amount);
  }
  if (cumulative > known) {
    const extra = toEur(cumulative - known);
    await tx.query("insert into refunds (payment_id, order_id, amount, status, reason, actor) values ($1, $2, $3, 'succeeded', $4, $5)", [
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
async function bookRefund(tx: Queryable, o: LockedOrder, paymentId: string, amount: number, actor: string): Promise<boolean> {
  await tx.query(
    `update payments set refunded_amount = coalesce(refunded_amount, 0) + $2,
       status = case when coalesce(refunded_amount, 0) + $2 >= amount then 'refunded' else 'partially_refunded' end, updated_at = now()
     where id = $1`,
    [paymentId, amount],
  );
  await tx.query("update orders set refunded_total = refunded_total + $2, updated_at = now() where id = $1", [o.id, amount]);
  const held = (
    await tx.query<{ kept: number }>(
      "select coalesce(sum(amount - coalesce(refunded_amount, 0)), 0)::float8 as kept from payments where order_id = $1 and status in ('succeeded','partially_refunded')",
      [o.id],
    )
  ).rows[0].kept;
  const cur = (await tx.query<{ status: OrderStatus; total_gross: number | null }>("select status, total_gross::float8 as total_gross from orders where id = $1", [o.id])).rows[0];
  let closed = false;
  if (held <= 0.0001) {
    for (const a of ["refund_due", "duplicate_payment", "refund_failed", "payment_mismatch"] as const) await unflag(tx, o.id, a);
    if (PAID.includes(cur.status)) {
      await tx.query("update orders set status = 'refunded', refunded_at = now(), updated_at = now() where id = $1", [o.id]);
      await event(tx, o.id, actor, "refunded", cur.status, "refunded", { amount });
      closed = true;
    } else {
      await event(tx, o.id, actor, "refund_settled", cur.status, cur.status, { amount });
    }
  } else {
    // Money kept is back to the order total: the duplicate has been returned.
    if (cur.total_gross != null && held <= cur.total_gross + 0.0001) await unflag(tx, o.id, "duplicate_payment");
    await event(tx, o.id, actor, "partial_refund", cur.status, cur.status, { amount, kept: held });
  }
  return closed;
}

// --- Team actions ------------------------------------------------------------------------------------------

async function transition(id: string, actor: string, from: OrderStatus[], to: OrderStatus, set: string, params: unknown[], type: string, data: Record<string, unknown> = {}) {
  const db = await getDb();
  let prev: OrderStatus | null = null;
  const open = await db.transaction(async (tx) => {
    const o = await lockOrder(tx, id);
    if (!o) throw new OrderError("not_found");
    if (!from.includes(o.status)) throw new OrderError("state", o.status);
    prev = o.status;
    await tx.query(`update orders set status = $2, ${set}, updated_at = now() where id = $1`, [id, to, ...params]);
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
    return closed;
  });
  await closeCheckouts(open);
  await audit(actor, `order.${type}`, "order", id, { from: prev, to, ...data });
  return (await getOrderById(id))!;
}

export async function confirmOrder(id: string, actor: string, shippingEur: number, note: string) {
  const s = await getSettings();
  const o = await getOrderById(id);
  if (!o) throw new OrderError("not_found");
  const items = o.items.map((i) => ({ gross: toCents(i.unit_gross), vat: toCents(i.unit_vat), rate: i.vat_rate }));
  const t = totals(items, priceShipping(shippingEur, s.ordering.shippingVatRate));
  const bank = o.payment_method === "bank_transfer" && s.bank.iban ? JSON.stringify(s.bank) : null;
  const updated = await transition(
    id,
    actor,
    ["pending_confirmation"],
    "awaiting_payment",
    "shipping_gross = $3, shipping_vat = $4, total_gross = $5, confirmed_at = now(), expires_at = now() + make_interval(hours => $6), bank_snapshot = coalesce($7::jsonb, bank_snapshot)",
    [toEur(t.shippingGross!), toEur(t.shippingVat!), toEur(t.totalGross!), s.ordering.holdHours, bank],
    "confirmed",
    { shipping: shippingEur, note },
  );
  await notify("confirmed", updated, note);
  return updated;
}

const isUniqueViolation = (err: unknown) => {
  const e = err as { code?: string; message?: string };
  return e?.code === "23505" || /duplicate key/i.test(e?.message ?? "");
};

/** Records a bank transfer. A transfer that arrives after the hold ran out is accepted if the units are still free. */
export async function markPaidByTransfer(id: string, actor: string, reference: string) {
  const db = await getDb();
  try {
    await db.transaction(async (tx) => {
      const o = await lockOrder(tx, id);
      if (!o) throw new OrderError("not_found");
      if (o.total_gross == null || !["awaiting_payment", "expired"].includes(o.status)) throw new OrderError("state", o.status);
      if (o.status === "expired" && !(await reacquire(tx, o.id))) throw new OrderError("unavailable", "the units have been released and are no longer free");
      const pay = await tx.query<{ id: string }>(
        "insert into payments (order_id, provider, provider_ref, status, amount) values ($1, 'bank_transfer', $2, 'succeeded', $3) returning id",
        [id, reference || `transfer-${o.ref}`, o.total_gross],
      );
      await markPaid(tx, o, actor, o.status === "expired" ? "paid_after_expiry" : "paid", { reference, payment: pay.rows[0].id });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new OrderError("state", "that transfer reference is already recorded");
    throw err;
  }
  await audit(actor, "order.paid", "order", id, { reference });
  const updated = (await getOrderById(id))!;
  await notify("paid", updated);
  return updated;
}

export async function shipOrder(id: string, actor: string, carrier: string, trackingNumber: string, trackingUrl: string) {
  const updated = await transition(
    id,
    actor,
    ["paid"],
    "shipped",
    "shipped_at = now(), carrier = $3, tracking_number = $4, tracking_url = $5",
    [carrier, trackingNumber || null, trackingUrl || null],
    "shipped",
    { carrier, trackingNumber },
  );
  await notify("shipped", updated);
  return updated;
}

export async function deliverOrder(id: string, actor: string) {
  const updated = await transition(id, actor, ["shipped"], "delivered", "delivered_at = now()", [], "delivered");
  await notify("delivered", updated);
  return updated;
}

export async function cancelOrder(id: string, actor: string, reason: string) {
  const updated = await transition(id, actor, OPEN, "cancelled", "cancelled_at = now(), cancel_reason = $3", [reason || null], "cancelled", { reason });
  await notify("cancelled", updated, reason);
  return updated;
}

export interface RefundOptions {
  /** Euros to refund; null refunds everything left on the payment. */
  amountEur: number | null;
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
export async function refundOrder(id: string, actor: string, opts: RefundOptions) {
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
        const left = (p: PaymentRow) => toCents(p.amount) - toCents(p.refunded_amount ?? 0);
        const p = opts.paymentId ? pays.find((x) => x.id === opts.paymentId) : pays.find((x) => left(x) > 0);
        if (!p || left(p) <= 0) throw new OrderError("payment", "no payment with money left to refund");
        const cents = opts.amountEur == null ? left(p) : toCents(opts.amountEur);
        if (!(cents > 0) || cents > left(p)) throw new OrderError("invalid", { amount: `between 0.01 and ${toEur(left(p)).toFixed(2)}` });
        const r = await tx.query<{ id: string }>("insert into refunds (payment_id, order_id, amount, status, reason, actor) values ($1, $2, $3, 'pending', $4, $5) returning id", [
          p.id,
          id,
          toEur(cents),
          opts.note || null,
          actor,
        ]);
        await event(tx, id, actor, "refund_requested", o.status, o.status, { payment: p.id, amount: toEur(cents) });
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
        await flag(tx, id, "refund_failed");
        await event(tx, id, actor, "refund_failed", o.status, o.status, { payment: claim.payment.id, error: msg });
      });
      log.error("refund failed at the provider", err, { order: id });
      throw new OrderError("payment", msg);
    }
  }

  const closed = await settleRefund(claim.refundId, providerRef, actor, opts.restock);
  await audit(actor, "order.refund", "order", id, { amount: toEur(claim.cents), restock: opts.restock, closed });
  const updated = (await getOrderById(id))!;
  await notify("refunded", updated, opts.note, { amountEur: toEur(claim.cents) });
  return updated;
}

/** Books a pending refund as done. Safe to call twice: the second call finds nothing pending. */
export async function settleRefund(refundId: string, providerRef: string, actor: string, restock = false): Promise<boolean> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const r = (await tx.query<{ order_id: string; payment_id: string }>("select order_id, payment_id from refunds where id = $1", [refundId])).rows[0];
    if (!r) return false;
    const o = (await lockOrder(tx, r.order_id))!;
    await tx.query("select id from payments where id = $1 for update", [r.payment_id]);
    const done = await tx.query<{ amount: number }>(
      "update refunds set status = 'succeeded', provider_ref = $2, updated_at = now() where id = $1 and status = 'pending' returning amount::float8 as amount",
      [refundId, providerRef],
    );
    if (!done.rows.length) return false;
    const closed = await bookRefund(tx, o, r.payment_id, done.rows[0].amount, actor);
    if (closed && restock) await release(tx, o.id);
    return closed;
  });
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

export async function listOrders(f: { status?: string; q?: string; attention?: boolean } = {}) {
  await expireStale();
  const db = await getDb();
  const where: string[] = ["true"];
  const params: unknown[] = [];
  if (f.status && (ORDER_STATUSES as readonly string[]).includes(f.status)) {
    params.push(f.status);
    where.push(`status = $${params.length}`);
  }
  if (f.attention) where.push("cardinality(attention) > 0");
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
