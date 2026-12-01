/**
 * Orders: from "Place order" to delivered (or cancelled, expired, refunded).
 *
 *   placed ─┬─ pending_confirmation ── team confirms fitment / delivery price ──┐
 *           └─ awaiting_payment ◄──────────────────────────────────────────────┘
 *                   │ card: hosted checkout + verified webhook · bank transfer: team marks it received
 *                 paid ── shipped (carrier, tracking) ── delivered
 *   unpaid orders: cancelled (customer or team) or expired (hold ran out) → units released
 *   paid orders:   refunded (provider refund, or a transfer the team records) → units optionally restocked
 *
 * Every amount is computed here from the database (lib/orders/pricing.ts). Units are allocated inside one
 * transaction through the allocations table, whose primary key makes double-selling impossible.
 */
import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { site } from "@/config/site";
import { audit, getDb, type Queryable } from "@/lib/db";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { verifiedPrice } from "@/lib/inventory/rules";
import { getSettings } from "@/lib/settings";
import { cardProvider, providerByName, type PaymentEvent } from "@/lib/payments";
import { orderableRecord, paymentMethods, type PaymentMethod } from "./eligibility";
import { priceItem, priceShipping, toCents, toEur, totals, type PricedItem } from "./pricing";
import { displayCode } from "@/lib/format";
import { notify } from "./mails";

export const ORDER_STATUSES = ["pending_confirmation", "awaiting_payment", "paid", "shipped", "delivered", "cancelled", "expired", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
const OPEN: OrderStatus[] = ["pending_confirmation", "awaiting_payment"];

export class OrderError extends Error {
  constructor(
    public code: "unavailable" | "invalid" | "not_found" | "state" | "payment" | "off",
    public detail: unknown = null,
  ) {
    super(code);
  }
}

/* ------------------------------------------------------------------------------------ token */

const key = () => createHash("sha256").update(process.env.SESSION_SECRET ?? "engine-market-dev-secret").digest();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function seal(token: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}
function unseal(sealed: string) {
  const [iv, tag, enc] = sealed.split(".").map((s) => Buffer.from(s, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

/** The customer's private link to an order. */
export const orderPath = (ref: string, token: string) => `/orders/${ref}?t=${encodeURIComponent(token)}`;
export const orderUrl = (ref: string, token: string) => `${site.url}${orderPath(ref, token)}`;

/* ------------------------------------------------------------------------------------ model */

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
  payment_method: PaymentMethod;
  confirm_reasons: string[];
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
  status: "pending" | "succeeded" | "failed" | "expired" | "cancelled" | "refunded";
  amount: number;
  checkout_url: string | null;
  refunded_amount: number | null;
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
  events: OrderEvent[];
}

const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
function normalise(r: Record<string, unknown>): OrderRow {
  const out = { ...r } as Record<string, unknown>;
  for (const k of ["expires_at", "confirmed_at", "paid_at", "shipped_at", "delivered_at", "cancelled_at", "refunded_at", "created_at", "updated_at"]) out[k] = iso(r[k]);
  for (const k of ["items_gross", "items_vat", "shipping_gross", "shipping_vat", "total_gross"]) out[k] = r[k] == null ? null : Number(r[k]);
  return out as unknown as OrderRow;
}

async function load(db: Queryable, where: string, params: unknown[]): Promise<FullOrder | null> {
  const { rows } = await db.query<Record<string, unknown>>(`select * from orders where ${where} limit 1`, params);
  if (!rows.length) return null;
  const o = normalise(rows[0]);
  const [items, payments, events] = await Promise.all([
    db.query<OrderItem>("select engine_id, sku, manufacturer, code, title, unit_gross::float8 as unit_gross, unit_vat::float8 as unit_vat, vat_rate::float8 as vat_rate from order_items where order_id = $1 order by position", [o.id]),
    db.query<PaymentRow>(
      "select id, provider, provider_ref, intent_ref, status, amount::float8 as amount, checkout_url, refunded_amount::float8 as refunded_amount, created_at from payments where order_id = $1 order by created_at",
      [o.id],
    ),
    db.query<OrderEvent>("select actor, type, from_status, to_status, data, created_at from order_events where order_id = $1 order by created_at, id", [o.id]),
  ]);
  return {
    ...o,
    items: items.rows,
    payments: payments.rows.map((p) => ({ ...p, created_at: iso(p.created_at)! })),
    events: events.rows.map((e) => ({ ...e, created_at: iso(e.created_at)! })),
  };
}

export const getOrderById = async (id: string) => load(await getDb(), "id = $1", [id]);

/** The order behind a customer's private link, or null (wrong reference or token). */
export async function getOrderForCustomer(ref: string, token: string): Promise<FullOrder | null> {
  if (!/^EM-[0-9A-F]{8}$/.test(ref) || token.length < 20) return null;
  await expireStale();
  return load(await getDb(), "ref = $1 and token_hash = $2", [ref, sha(token)]);
}

export const customerLink = (o: Pick<OrderRow, "ref" | "token_enc">) => orderUrl(o.ref, unseal(o.token_enc));
export const customerPath = (o: Pick<OrderRow, "ref" | "token_enc">) => orderPath(o.ref, unseal(o.token_enc));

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

/** Give the units of an order back to the shop (unless they are already sold on, which never happens here). */
async function release(db: Queryable, orderId: string) {
  const { rows } = await db.query<{ engine_id: string }>("delete from allocations where order_id = $1 returning engine_id", [orderId]);
  for (const r of rows) await db.query("update engines set stock_status = 'available', updated_at = now() where id = $1 and stock_status in ('reserved','sold')", [r.engine_id]);
  return rows.map((r) => r.engine_id);
}

/* ------------------------------------------------------------------------------------ expiry */

let lastSweep = 0;
/** Release units of unpaid orders whose hold has run out. Cheap, and run at most every 30 s per process. */
export async function expireStale(force = false) {
  if (!force && Date.now() - lastSweep < 30_000) return 0;
  lastSweep = Date.now();
  const db = await getDb();
  const { rows } = await db.query<{ id: string; status: string }>(
    "select id, status from orders where status in ('pending_confirmation','awaiting_payment') and expires_at is not null and expires_at < now()",
  );
  for (const r of rows) {
    await db.transaction(async (tx) => {
      const upd = await tx.query<{ id: string }>(
        "update orders set status = 'expired', updated_at = now() where id = $1 and status in ('pending_confirmation','awaiting_payment') returning id",
        [r.id],
      );
      if (!upd.rows.length) return;
      await tx.query("update payments set status = 'expired', updated_at = now() where order_id = $1 and status = 'pending'", [r.id]);
      const released = await release(tx, r.id);
      await event(tx, r.id, "system", "expired", r.status, "expired", { released });
    });
    const o = await getOrderById(r.id);
    if (o) await notify("expired", o);
  }
  return rows.length;
}

/* ------------------------------------------------------------------------------------ placing */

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
}

/** What the order will cost and why it may wait for the team: shown on checkout, recomputed on placing. */
export async function quote(engineIds: string[], country: string, customerType: "private" | "business", vatId: string) {
  const s = await getSettings();
  const engines = (await Promise.all(engineIds.map((id) => getEngineForAdmin(id)))).filter((e) => e != null);
  const lines: { id: string; title: string; item: PricedItem }[] = [];
  const unavailable: string[] = [];
  for (const id of engineIds) {
    const e = engines.find((x) => x.id === id);
    if (!e || orderableRecord(e, s)) {
      unavailable.push(id);
      continue;
    }
    const p = verifiedPrice(e)!;
    lines.push({ id, title: `${e.manufacturer} ${e.code}`, item: priceItem(p.amountEur, p.vatIncluded!, p.vatRate!) });
  }
  const rate = country ? s.ordering.rates[country] : undefined;
  const shipping = rate != null ? priceShipping(rate, s.ordering.shippingVatRate) : null;
  const reasons: string[] = [];
  if (s.ordering.confirmBeforePayment) reasons.push("fitment");
  if (rate == null) reasons.push("delivery");
  // an EU business buying cross-border may be invoiced without VAT (reverse charge): the team decides
  if (customerType === "business" && vatId && country && country !== "SK") reasons.push("vat");
  return { lines, unavailable, shipping, reasons, totals: totals(lines.map((l) => l.item), shipping), methods: paymentMethods(s) };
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

  const status: OrderStatus = q.reasons.length ? "pending_confirmation" : "awaiting_payment";
  const token = randomBytes(24).toString("base64url");
  const ref = newRef();
  const db = await getDb();

  const orderId = await db.transaction(async (tx) => {
    const ins = await tx.query<{ id: string }>(
      `insert into orders (ref, token_hash, token_enc, status, customer_type, name, email, phone, company, vat_id, ship_name, ship_street,
         ship_postcode, ship_town, ship_country, vin, vehicle, notes, items_gross, items_vat, shipping_gross, shipping_vat, total_gross,
         payment_method, confirm_reasons, expires_at, confirmed_at, ip_hash)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25, now() + make_interval(hours => $26), $27, $28)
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
      ],
    );
    const id = ins.rows[0].id;
    let pos = 0;
    for (const l of q.lines) {
      // the guarantee: one row per unit; a second order for the same unit gets nothing back and fails
      const held = await tx.query("insert into allocations (engine_id, order_id) values ($1, $2) on conflict (engine_id) do nothing returning engine_id", [l.id, id]);
      const reserved = await tx.query("update engines set stock_status = 'reserved', updated_at = now() where id = $1 and stock_status = 'available' returning id", [l.id]);
      if (!held.rows.length || !reserved.rows.length) throw new OrderError("unavailable", [l.id]);
      const e = (await tx.query<{ sku: string; manufacturer: string; engine_code: string; family: string | null }>(
        "select sku, manufacturer, engine_code, family from engines where id = $1",
        [l.id],
      )).rows[0];
      await tx.query(
        "insert into order_items (order_id, engine_id, sku, manufacturer, code, title, unit_gross, unit_vat, vat_rate, position) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [id, l.id, e.sku, e.manufacturer, e.engine_code, `${e.manufacturer} ${displayCode(e.engine_code)}`, toEur(l.item.gross), toEur(l.item.vat), l.item.rate, pos++],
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
      // the order stands and the units stay held; the customer can pay from the order page
      console.error("[orders] could not start checkout", err);
    }
  }
  return { ref, token, next };
}

/* ------------------------------------------------------------------------------------ paying */

/** Open a hosted checkout for the order's current total and return its address. */
export async function startPayment(o: FullOrder, origin: string): Promise<string> {
  if (o.status !== "awaiting_payment" || o.payment_method !== "card" || o.total_gross == null) throw new OrderError("state");
  const provider = cardProvider();
  if (!provider) throw new OrderError("payment", "no card provider configured");
  const db = await getDb();
  const amount = o.total_gross;
  const pay = await db.query<{ id: string }>("insert into payments (order_id, provider, status, amount) values ($1, $2, 'pending', $3) returning id", [
    o.id,
    provider.name,
    amount,
  ]);
  const paymentId = pay.rows[0].id;
  const back = `${origin}${customerPath(o)}`;
  const session = await provider.createCheckout({
    paymentId,
    ref: o.ref,
    amountCents: toCents(amount),
    currency: "EUR",
    email: o.email,
    description: `${site.name} order ${o.ref}`,
    successUrl: `${back}&paid=1`,
    cancelUrl: `${back}&cancelled=1`,
  });
  await db.query("update payments set provider_ref = $2, checkout_url = $3, updated_at = now() where id = $1", [paymentId, session.providerRef, session.url]);
  await event(db, o.id, "customer", "payment_started", o.status, o.status, { provider: provider.name, payment: paymentId });
  return session.url;
}

/**
 * Apply a verified provider event. Idempotent: an event id seen before is ignored, and a payment already in
 * its final state is not changed again. An amount that differs from what was asked is never treated as paid.
 */
export async function applyPaymentEvent(provider: string, ev: PaymentEvent): Promise<"applied" | "duplicate" | "ignored"> {
  const db = await getDb();
  const fresh = await db.query("insert into webhook_events (provider, event_id) values ($1, $2) on conflict do nothing returning event_id", [provider, ev.eventId]);
  if (!fresh.rows.length) return "duplicate";

  const p = (
    await db.query<PaymentRow & { order_id: string }>(
      `select id, order_id, provider, provider_ref, intent_ref, status, amount::float8 as amount, checkout_url, refunded_amount::float8 as refunded_amount, created_at
         from payments where provider = $1 and (($2::text is not null and provider_ref = $2) or ($3::text is not null and intent_ref = $3))
         order by created_at desc limit 1`,
      [provider, ev.providerRef, ev.intentRef],
    )
  ).rows[0];
  if (!p) return "ignored";

  let paidNow = false;
  await db.transaction(async (tx) => {
    const o = (await tx.query<{ status: OrderStatus }>("select status from orders where id = $1", [p.order_id])).rows[0];
    if (ev.outcome === "succeeded") {
      if (p.status === "succeeded") return;
      const okAmount = ev.amountCents == null || ev.amountCents === toCents(p.amount);
      const okCurrency = ev.currency == null || ev.currency.toUpperCase() === "EUR";
      if (!okAmount || !okCurrency) {
        await event(tx, p.order_id, `provider:${provider}`, "payment_mismatch", o.status, o.status, { expected: p.amount, got: ev.amountCents, currency: ev.currency });
        return;
      }
      await tx.query("update payments set status = 'succeeded', intent_ref = coalesce($2, intent_ref), last_event = $3, updated_at = now() where id = $1", [
        p.id,
        ev.intentRef,
        JSON.stringify(ev),
      ]);
      if (o.status === "awaiting_payment") {
        await tx.query("update orders set status = 'paid', paid_at = now(), expires_at = null, updated_at = now() where id = $1", [p.order_id]);
        await tx.query("update engines set stock_status = 'sold', updated_at = now() where id in (select engine_id from allocations where order_id = $1)", [p.order_id]);
        await event(tx, p.order_id, `provider:${provider}`, "paid", o.status, "paid", { payment: p.id });
        paidNow = true;
      } else {
        // money arrived for an order that had already expired or been cancelled: the team must refund or re-open it
        await event(tx, p.order_id, `provider:${provider}`, "paid_after_close", o.status, o.status, { payment: p.id });
      }
    } else if (ev.outcome === "refunded") {
      await tx.query("update payments set status = 'refunded', refunded_amount = $2, last_event = $3, updated_at = now() where id = $1", [
        p.id,
        ev.amountCents == null ? p.amount : toEur(ev.amountCents),
        JSON.stringify(ev),
      ]);
      await event(tx, p.order_id, `provider:${provider}`, "provider_refund", o.status, o.status, { payment: p.id });
    } else if (p.status === "pending") {
      await tx.query("update payments set status = $2, last_event = $3, updated_at = now() where id = $1", [p.id, ev.outcome, JSON.stringify(ev)]);
      await event(tx, p.order_id, `provider:${provider}`, `payment_${ev.outcome}`, o.status, o.status, { payment: p.id });
    }
  });
  if (paidNow) {
    const o = await getOrderById(p.order_id);
    if (o) await notify("paid", o);
  }
  return "applied";
}

/* ------------------------------------------------------------------------------- team actions */

async function transition(id: string, actor: string, from: OrderStatus[], to: OrderStatus, set: string, params: unknown[], type: string, data: Record<string, unknown> = {}) {
  const db = await getDb();
  let prev: OrderStatus | null = null;
  await db.transaction(async (tx) => {
    const o = (await tx.query<{ status: OrderStatus }>("select status from orders where id = $1", [id])).rows[0];
    if (!o) throw new OrderError("not_found");
    if (!from.includes(o.status)) throw new OrderError("state", o.status);
    prev = o.status;
    await tx.query(`update orders set status = $2, ${set}, updated_at = now() where id = $1`, [id, to, ...params]);
    if (to === "cancelled" || to === "expired") {
      await tx.query("update payments set status = 'cancelled', updated_at = now() where order_id = $1 and status = 'pending'", [id]);
      data.released = await release(tx, id);
    }
    await event(tx, id, actor, type, o.status, to, data);
  });
  await audit(actor, `order.${type}`, "order", id, { from: prev, to, ...data });
  return (await getOrderById(id))!;
}

/** The team has checked fitment and priced delivery: the customer can now pay. */
export async function confirmOrder(id: string, actor: string, shippingEur: number, note: string) {
  const s = await getSettings();
  const o = await getOrderById(id);
  if (!o) throw new OrderError("not_found");
  const items = o.items.map((i) => ({ gross: toCents(i.unit_gross), vat: toCents(i.unit_vat), rate: i.vat_rate }));
  const t = totals(items, priceShipping(shippingEur, s.ordering.shippingVatRate));
  const updated = await transition(
    id,
    actor,
    ["pending_confirmation"],
    "awaiting_payment",
    "shipping_gross = $3, shipping_vat = $4, total_gross = $5, confirmed_at = now(), expires_at = now() + make_interval(hours => $6)",
    [toEur(t.shippingGross!), toEur(t.shippingVat!), toEur(t.totalGross!), s.ordering.holdHours],
    "confirmed",
    { shipping: shippingEur, note },
  );
  await notify("confirmed", updated, note);
  return updated;
}

/** A bank transfer has arrived (the team checked the account). */
export async function markPaidByTransfer(id: string, actor: string, reference: string) {
  const o = await getOrderById(id);
  if (!o || o.total_gross == null) throw new OrderError("state");
  const db = await getDb();
  const updated = await transition(id, actor, ["awaiting_payment"], "paid", "paid_at = now(), expires_at = null", [], "paid", { reference });
  await db.query("insert into payments (order_id, provider, provider_ref, status, amount) values ($1, 'bank_transfer', $2, 'succeeded', $3)", [
    id,
    reference || `transfer-${o.ref}`,
    o.total_gross,
  ]);
  await db.query("update engines set stock_status = 'sold', updated_at = now() where id in (select engine_id from allocations where order_id = $1)", [id]);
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

export const deliverOrder = (id: string, actor: string) => transition(id, actor, ["shipped"], "delivered", "delivered_at = now()", [], "delivered");

/** Cancel an unpaid order (customer from their link, or the team). Paid orders are refunded instead. */
export async function cancelOrder(id: string, actor: string, reason: string) {
  const updated = await transition(id, actor, OPEN, "cancelled", "cancelled_at = now(), cancel_reason = $3", [reason || null], "cancelled", { reason });
  await notify("cancelled", updated, reason);
  return updated;
}

/**
 * Refund a paid order in full. Card payments are refunded through the provider; a bank transfer is recorded
 * as refunded once the team has sent the money back. `restock` puts the units back on sale.
 */
export async function refundOrder(id: string, actor: string, restock: boolean, note: string) {
  const o = await getOrderById(id);
  if (!o) throw new OrderError("not_found");
  if (!["paid", "shipped", "delivered"].includes(o.status)) throw new OrderError("state", o.status);
  const paid = [...o.payments].reverse().find((p) => p.status === "succeeded");
  if (!paid) throw new OrderError("payment", "no successful payment to refund");
  let refundRef = note || "manual";
  if (paid.provider !== "bank_transfer") {
    const provider = providerByName(paid.provider);
    if (!provider || !paid.intent_ref) throw new OrderError("payment", "the payment provider is not configured, or the payment has no reference to refund");
    refundRef = (await provider.refund(paid.intent_ref, toCents(paid.amount))).id;
  }
  const db = await getDb();
  await db.query("update payments set status = 'refunded', refunded_amount = amount, updated_at = now() where id = $1", [paid.id]);
  const updated = await transition(id, actor, ["paid", "shipped", "delivered"], "refunded", "refunded_at = now()", [], "refunded", { refundRef, restock, note });
  if (restock) await db.transaction(async (tx) => void (await release(tx, id)));
  await notify("refunded", updated, note);
  return updated;
}

/* ------------------------------------------------------------------------------------ lists */

export async function listOrders(f: { status?: string; q?: string } = {}) {
  await expireStale();
  const db = await getDb();
  const where: string[] = ["true"];
  const params: unknown[] = [];
  if (f.status && (ORDER_STATUSES as readonly string[]).includes(f.status)) {
    params.push(f.status);
    where.push(`status = $${params.length}`);
  }
  if (f.q) {
    params.push(`%${f.q.toLowerCase()}%`);
    where.push(`(lower(ref) like $${params.length} or lower(email) like $${params.length} or lower(name) like $${params.length})`);
  }
  const { rows } = await db.query<Record<string, unknown>>(
    `select o.*, (select string_agg(code, ', ') from order_items i where i.order_id = o.id) as codes
       from orders o where ${where.join(" and ")} order by created_at desc limit 200`,
    params,
  );
  return rows.map((r) => ({ ...normalise(r), codes: String(r.codes ?? "") }));
}

export async function orderCounts(): Promise<Record<string, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ status: string; n: number }>("select status, count(*)::int as n from orders group by status");
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}
