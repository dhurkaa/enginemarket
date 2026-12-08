import "server-only";
import { getDb } from "@/lib/db";

// Figures for the admin overview. Everything is counted from the database at request time; nothing is
// estimated, and an empty shop shows zeros.

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export interface Queue {
  toConfirm: number;
  transfers: number;
  toShip: number;
  attention: number;
  newLeads: number;
  reviews: number;
  flagged: number;
}

/** What is waiting for a person right now. Also feeds the counts in the side navigation. */
export async function getQueue(): Promise<Queue> {
  const db = await getDb();
  const n = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n;
  const [toConfirm, transfers, toShip, attention, newLeads, reviews, flagged] = await Promise.all([
    n("orders where status = 'pending_confirmation'"),
    n("orders where status = 'awaiting_payment' and payment_method = 'bank_transfer'"),
    n("orders where status = 'paid'"),
    n("orders where cardinality(attention) > 0"),
    n("leads where status = 'new'"),
    n("reviews where status = 'pending'"),
    n("engines where publication in ('published','review') and is_example = false and jsonb_array_length(review_flags) > 0"),
  ]);
  return { toConfirm, transfers, toShip, attention, newLeads, reviews, flagged };
}

/** Money figures are whole cents. */
export interface Money {
  received: number;
  refunded: number;
  ordersPlaced: number;
  ordersPaid: number;
  enquiries: number;
}

async function moneyBetween(fromDays: number, toDays: number): Promise<Money> {
  const db = await getDb();
  const range = (col: string) => `${col} > now() - make_interval(days => $1) and ${col} <= now() - make_interval(days => $2)`;
  const p = [fromDays, toDays];
  const sum = async (sql: string) => Number((await db.query<{ v: number | null }>(sql, p)).rows[0].v ?? 0);
  const [received, refunded, ordersPlaced, ordersPaid, enquiries] = await Promise.all([
    sum(`select coalesce(sum(amount_cents), 0)::float8 as v from payments where status in ('succeeded','partially_refunded','refunded') and ${range("created_at")}`),
    sum(`select coalesce(sum(amount_cents), 0)::float8 as v from refunds where status = 'succeeded' and ${range("created_at")}`),
    sum(`select count(*)::float8 as v from orders where ${range("created_at")}`),
    sum(`select count(*)::float8 as v from orders where paid_at is not null and ${range("paid_at")}`),
    sum(`select count(*)::float8 as v from leads where status <> 'spam' and ${range("created_at")}`),
  ]);
  return { received, refunded, ordersPlaced, ordersPaid, enquiries };
}

export interface Day {
  day: string;
  orders: number;
  enquiries: number;
}

export interface Overview {
  days: Period;
  now: Money;
  before: Money;
  /** Total of orders confirmed and waiting to be paid, right now, in cents. */
  openValue: number;
  /** Published, in-stock listings at verified prices: what the stock on the site adds up to. */
  listedValue: number;
  listedCount: number;
  series: Day[];
  byCountry: { country: string; orders: number; total: number }[];
  latestOrders: { id: string; ref: string; name: string; status: string; total: number | null; createdAt: string; codes: string }[];
}

export async function getOverview(days: Period): Promise<Overview> {
  const db = await getDb();
  const [now, before, open, listed, orderDays, leadDays, byCountry, latest] = await Promise.all([
    moneyBetween(days, 0),
    moneyBetween(days * 2, days),
    db.query<{ v: number }>("select coalesce(sum(total_gross_cents), 0)::float8 as v from orders where status = 'awaiting_payment'"),
    db.query<{ v: number; n: number }>(
      `select coalesce(sum(price_eur), 0)::float8 as v, count(*)::int as n from engines
        where publication = 'published' and is_example = false and stock_status = 'available'
          and price_mode = 'fixed' and price_eur is not null and field_status->>'price' = 'verified'`,
    ),
    db.query<{ day: string; n: number }>(
      "select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from orders where created_at > now() - make_interval(days => $1) group by 1",
      [days],
    ),
    db.query<{ day: string; n: number }>(
      "select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from leads where status <> 'spam' and created_at > now() - make_interval(days => $1) group by 1",
      [days],
    ),
    db.query<{ country: string; orders: number; total: number }>(
      `select ship_country as country, count(*)::int as orders, coalesce(sum(total_gross_cents), 0)::float8 as total from orders
        where paid_at is not null and paid_at > now() - make_interval(days => $1) group by 1 order by 3 desc limit 6`,
      [days],
    ),
    db.query<{ id: string; ref: string; name: string; status: string; total: number | null; created_at: Date | string; codes: string | null }>(
      `select o.id, o.ref, o.name, o.status, o.total_gross_cents as total, o.created_at,
              (select string_agg(code, ', ' order by i.position) from order_items i where i.order_id = o.id) as codes
         from orders o order by o.created_at desc limit 6`,
    ),
  ]);
  const o = new Map(orderDays.rows.map((r) => [r.day, r.n]));
  const l = new Map(leadDays.rows.map((r) => [r.day, r.n]));
  const series: Day[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    series.push({ day: key, orders: o.get(key) ?? 0, enquiries: l.get(key) ?? 0 });
  }
  return {
    days,
    now,
    before,
    openValue: open.rows[0].v,
    listedValue: listed.rows[0].v,
    listedCount: listed.rows[0].n,
    series,
    byCountry: byCountry.rows,
    latestOrders: latest.rows.map((r) => ({
      id: r.id,
      ref: r.ref,
      name: r.name,
      status: r.status,
      total: r.total,
      createdAt: new Date(r.created_at).toISOString(),
      codes: r.codes ?? "",
    })),
  };
}

export interface SearchHit {
  kind: "listing" | "order" | "enquiry";
  title: string;
  detail: string;
  href: string;
}

/** Jump-to search for the command palette. Each kind is searched only if the caller may read it. */
export async function adminSearch(q: string, may: { inventory: boolean; orders: boolean; leads: boolean }): Promise<SearchHit[]> {
  const term = q.trim().toLowerCase().slice(0, 60);
  if (term.length < 2) return [];
  const db = await getDb();
  const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const out: SearchHit[] = [];
  if (may.inventory) {
    const { rows } = await db.query<{ id: string; manufacturer: string; engine_code: string; publication: string }>(
      `select id, manufacturer, engine_code, publication from engines
        where lower(id) like $1 or lower(engine_code) like $1 or lower(manufacturer) like $1 or lower(sku) like $1
        order by (lower(engine_code) = $2) desc, id limit 6`,
      [like, term],
    );
    out.push(
      ...rows.map((r) => ({ kind: "listing" as const, title: `${r.manufacturer} ${r.engine_code}`, detail: `${r.id} · ${r.publication}`, href: `/admin/inventory/${r.id}` })),
    );
  }
  if (may.orders) {
    const { rows } = await db.query<{ id: string; ref: string; name: string; status: string }>(
      "select id, ref, name, status from orders where lower(ref) like $1 or lower(name) like $1 or lower(email) like $1 order by created_at desc limit 5",
      [like],
    );
    out.push(...rows.map((r) => ({ kind: "order" as const, title: r.ref, detail: `${r.name} · ${r.status.replace(/_/g, " ")}`, href: `/admin/orders/${r.id}` })));
  }
  if (may.leads) {
    const { rows } = await db.query<{ id: string; ref: string; name: string; kind: string; status: string }>(
      "select id, ref, name, kind, status from leads where lower(ref) like $1 or lower(name) like $1 or lower(email) like $1 or lower(coalesce(company, '')) like $1 order by created_at desc limit 5",
      [like],
    );
    out.push(...rows.map((r) => ({ kind: "enquiry" as const, title: r.name, detail: `${r.ref} · ${r.kind} · ${r.status}`, href: `/admin/leads/${r.id}` })));
  }
  return out;
}
