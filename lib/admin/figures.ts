import "server-only";
import { getDb } from "@/lib/db";

// Figures over time for the overview. Every number is counted from rows in the database when the page is
// asked for; nothing is estimated or carried over. Where a figure rests on a definition, the definition is
// stated next to it on the page (and here), because "conversion" and "reply time" mean nothing without one.

export const WEEKS = 12;
export const WINDOW_DAYS = 90;

export interface Week {
  /** The Monday the week starts on, as YYYY-MM-DD (UTC). */
  start: string;
  enquiries: number;
  orders: number;
  /** Payments received minus refunds made in the week, in cents. */
  netCents: number;
}
export interface Bucket {
  label: string;
  n: number;
}
export interface Figures {
  weeks: Week[];
  /** Enquiries of the last 90 days (spam left out) that led to an order. */
  conversion: { enquiries: number; converted: number; rate: number | null };
  /** How long enquiries of the last 90 days waited for their first response. */
  firstReply: { answered: number; waiting: number; medianHours: number | null; buckets: Bucket[] };
  /** How long the listings now on sale have been published. */
  stockAge: { listings: number; medianDays: number | null; buckets: Bucket[] };
}

/** The Monday of the week a date falls in, in UTC. */
export function weekStart(d: Date): string {
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

/** The last `n` weeks, oldest first, ending with the week `now` is in. */
export function lastWeeks(now: Date, n = WEEKS): string[] {
  const end = new Date(`${weekStart(now)}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(end.getTime() - (n - 1 - i) * 7 * 86_400_000).toISOString().slice(0, 10));
}

/** The middle value; of two middle values their mean. Null for no values. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const REPLY_BUCKETS: [string, number][] = [
  ["within 1 hour", 1],
  ["within 4 hours", 4],
  ["within 24 hours", 24],
  ["within 3 days", 72],
  ["longer", Infinity],
];
const AGE_BUCKETS: [string, number][] = [
  ["up to 30 days", 30],
  ["31 to 90 days", 90],
  ["91 to 180 days", 180],
  ["over 180 days", Infinity],
];
/** Sorts values into ordered "up to" groups; every group is returned, empty ones included. */
export function bucket(values: number[], groups: [string, number][]): Bucket[] {
  const out = groups.map(([label]) => ({ label, n: 0 }));
  for (const v of values) out[groups.findIndex(([, upTo]) => v <= upTo)].n++;
  return out;
}

export async function getFigures(now = new Date()): Promise<Figures> {
  const db = await getDb();
  const weeks = lastWeeks(now);
  const since = `${weeks[0]}T00:00:00Z`;
  const week = (col: string) => `to_char(date_trunc('week', ${col} at time zone 'UTC'), 'YYYY-MM-DD')`;
  const [leads, orders, paid, refunded, conv, replies, waiting, stock] = await Promise.all([
    db.query<{ w: string; n: number }>(`select ${week("created_at")} as w, count(*)::int as n from leads where status <> 'spam' and created_at >= $1 group by 1`, [since]),
    db.query<{ w: string; n: number }>(`select ${week("created_at")} as w, count(*)::int as n from orders where created_at >= $1 group by 1`, [since]),
    db.query<{ w: string; v: number }>(
      `select ${week("created_at")} as w, coalesce(sum(amount_cents), 0)::float8 as v from payments
        where status in ('succeeded','partially_refunded','refunded') and created_at >= $1 group by 1`,
      [since],
    ),
    db.query<{ w: string; v: number }>(
      `select ${week("created_at")} as w, coalesce(sum(amount_cents), 0)::float8 as v from refunds where status = 'succeeded' and created_at >= $1 group by 1`,
      [since],
    ),
    // Led to an order: marked "won" by the team, or the same address placed an order after writing in.
    db.query<{ enquiries: number; converted: number }>(
      `select count(*)::int as enquiries,
              count(*) filter (where l.status = 'won' or exists (
                select 1 from orders o where lower(o.email) = lower(l.email) and o.created_at > l.created_at))::int as converted
         from leads l where l.status <> 'spam' and l.created_at > now() - make_interval(days => $1)`,
      [WINDOW_DAYS],
    ),
    // First response: the first time someone on the team moved the enquiry on from "new" (a reply sent from
    // the enquiry does this by itself). Hours from arrival to that moment.
    db.query<{ hours: number }>(
      `select extract(epoch from (min(e.created_at) - l.created_at)) / 3600.0 as hours
         from leads l join lead_events e on e.lead_id = l.id and e.from_status = 'new'
        where l.status <> 'spam' and l.created_at > now() - make_interval(days => $1)
        group by l.id, l.created_at`,
      [WINDOW_DAYS],
    ),
    db.query<{ n: number }>("select count(*)::int as n from leads where status = 'new' and created_at > now() - make_interval(days => $1)", [WINDOW_DAYS]),
    db.query<{ days: number }>(
      `select extract(epoch from (now() - coalesce(published_at, created_at))) / 86400.0 as days from engines
        where publication = 'published' and is_example = false and stock_status in ('available','on_request')`,
    ),
  ]);
  const by = <T extends { w: string }>(rows: T[]) => new Map(rows.map((r) => [r.w, r]));
  const l = by(leads.rows);
  const o = by(orders.rows);
  const p = by(paid.rows);
  const r = by(refunded.rows);
  const hours = replies.rows.map((x) => Math.max(0, Number(x.hours)));
  const days = stock.rows.map((x) => Math.max(0, Number(x.days)));
  const c = conv.rows[0];
  return {
    weeks: weeks.map((w) => ({
      start: w,
      enquiries: l.get(w)?.n ?? 0,
      orders: o.get(w)?.n ?? 0,
      netCents: Math.round(Number(p.get(w)?.v ?? 0) - Number(r.get(w)?.v ?? 0)),
    })),
    conversion: { enquiries: c.enquiries, converted: c.converted, rate: c.enquiries > 0 ? c.converted / c.enquiries : null },
    firstReply: { answered: hours.length, waiting: waiting.rows[0].n, medianHours: median(hours), buckets: bucket(hours, REPLY_BUCKETS) },
    stockAge: { listings: days.length, medianDays: median(days), buckets: bucket(days, AGE_BUCKETS) },
  };
}

/** Hours as people say them: "40 minutes", "3 hours", "2 days". */
export function durationWords(hours: number): string {
  if (hours < 1) {
    const m = Math.max(1, Math.round(hours * 60));
    return `${m} minute${m === 1 ? "" : "s"}`;
  }
  if (hours < 48) {
    const h = Math.round(hours);
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const d = Math.round(hours / 24);
  return `${d} days`;
}
