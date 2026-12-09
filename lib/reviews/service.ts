import "server-only";
import { cached, invalidate } from "@/lib/cache";
import { site } from "@/config/site";
import { audit, getDb } from "@/lib/db";
import { displayCode } from "@/lib/format";
import { lines, salesInbox, sendMail } from "@/lib/mailer";
import type { FullOrder } from "@/lib/orders/service";
import type { RejectReason, ReviewForm } from "@/lib/validation";

export const REVIEW_STATUSES = ["pending", "published", "rejected", "withdrawn"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface Review {
  id: string;
  order_id: string;
  rating: number;
  body: string;
  display_name: string;
  country: string;
  engines: string;
  delivered_at: string;
  status: ReviewStatus;
  reject_reason: RejectReason | null;
  submitted_at: string;
  moderated_at: string | null;
  moderated_by: string | null;
}
export interface AdminReview extends Review {
  ref: string;
  email: string;
  name: string;
}

export class ReviewError extends Error {
  constructor(public code: "not_delivered" | "exists" | "not_found" | "state") {
    super(code);
  }
}

const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const COLS = "id, order_id, rating, body, display_name, country, engines, delivered_at, status, reject_reason, submitted_at, moderated_at, moderated_by";
const norm = <T extends Review>(r: Record<string, unknown>): T =>
  ({ ...r, rating: Number(r.rating), delivered_at: iso(r.delivered_at)!, submitted_at: iso(r.submitted_at)!, moderated_at: iso(r.moderated_at) }) as T;

async function orderEvent(orderId: string, actor: string, type: string, data: Record<string, unknown> = {}) {
  const db = await getDb();
  await db.query("insert into order_events (order_id, actor, type, data) values ($1,$2,$3,$4)", [orderId, actor, type, JSON.stringify(data)]);
}

export async function reviewForOrder(orderId: string): Promise<Review | null> {
  const db = await getDb();
  const { rows } = await db.query<Record<string, unknown>>(`select ${COLS} from reviews where order_id = $1`, [orderId]);
  return rows[0] ? norm(rows[0]) : null;
}

export const canReview = (o: Pick<FullOrder, "delivered_at">) => Boolean(o.delivered_at);

export async function submitReview(o: FullOrder, input: ReviewForm): Promise<Review> {
  if (!canReview(o)) throw new ReviewError("not_delivered");
  const db = await getDb();
  const engines = o.items.map((i) => `${i.manufacturer} ${displayCode(i.code)}`).join(", ");
  const { rows } = await db.query<Record<string, unknown>>(
    `insert into reviews (order_id, rating, body, display_name, country, engines, delivered_at)
     values ($1,$2,$3,$4,$5,$6,$7) on conflict (order_id) do nothing returning ${COLS}`,
    [o.id, input.rating, input.body, input.displayName, o.ship_country, engines, o.delivered_at],
  );
  if (!rows[0]) throw new ReviewError("exists");
  const review = norm<Review>(rows[0]);
  await orderEvent(o.id, "customer", "review_submitted", { rating: review.rating });
  await audit("customer", "review.submit", "review", review.id, { order: o.ref, rating: review.rating });
  if (salesInbox()) {
    await sendMail({
      to: salesInbox(),
      subject: `[${o.ref}] New review to check: ${review.rating}/5`,
      text: [lines({ Order: o.ref, Rating: `${review.rating}/5`, Name: review.display_name, Engines: engines }), "", review.body, "", `Admin: ${site.url}/admin/reviews`].join(
        "\n",
      ),
    });
  }
  return review;
}

export const withdrawReview = changesReviews(withdrawReviewImpl);
async function withdrawReviewImpl(o: FullOrder) {
  const db = await getDb();
  const { rows } = await db.query<{ id: string }>("update reviews set status = 'withdrawn', withdrawn_at = now() where order_id = $1 and status <> 'withdrawn' returning id", [
    o.id,
  ]);
  if (!rows[0]) throw new ReviewError("not_found");
  await orderEvent(o.id, "customer", "review_withdrawn");
  await audit("customer", "review.withdraw", "review", rows[0].id, { order: o.ref });
}

export const moderateReview = changesReviews(moderateReviewImpl);
async function moderateReviewImpl(id: string, actor: string, op: "publish" | "reject", reason: RejectReason | null) {
  const db = await getDb();
  const from = op === "publish" ? ["pending", "rejected"] : ["pending", "published"];
  const { rows } = await db.query<{ id: string; order_id: string; status: string }>(
    `update reviews set status = $2, reject_reason = $3, moderated_at = now(), moderated_by = $4
      where id = $1 and status = any($5::text[]) returning id, order_id, status`,
    [id, op === "publish" ? "published" : "rejected", op === "publish" ? null : reason, actor, from],
  );
  if (!rows[0]) throw new ReviewError("state");
  await orderEvent(rows[0].order_id, actor, op === "publish" ? "review_published" : "review_rejected", { reason });
  await audit(actor, `review.${op}`, "review", id, { reason });
}

export async function listReviews(status?: string): Promise<AdminReview[]> {
  const db = await getDb();
  const st = (REVIEW_STATUSES as readonly string[]).includes(status ?? "") ? status : "pending";
  const { rows } = await db.query<Record<string, unknown>>(
    `select ${COLS.split(", ")
      .map((c) => `r.${c}`)
      .join(", ")}, o.ref, o.email, o.name
       from reviews r join orders o on o.id = r.order_id where r.status = $1 order by r.submitted_at desc limit 200`,
    [st],
  );
  return rows.map((r) => norm<AdminReview>(r));
}

export async function reviewCounts(): Promise<Record<string, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ status: string; n: number }>("select status, count(*)::int as n from reviews group by status");
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

/** What is published changed: the cached list and figures (below) are dropped. */
function changesReviews<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R> => {
    try {
      return await fn(...args);
    } finally {
      invalidate("reviews");
    }
  };
}

export async function publishedReviews(limit = 100) {
  const db = await getDb();
  const { rows } = await db.query<Record<string, unknown>>(
    "select id, rating, body, display_name, country, engines, delivered_at from reviews where status = 'published' order by delivered_at desc, submitted_at desc limit $1",
    [limit],
  );
  return rows.map((r) => ({
    id: String(r.id),
    rating: Number(r.rating),
    body: String(r.body),
    displayName: String(r.display_name),
    country: String(r.country),
    engines: String(r.engines),
    deliveredAt: iso(r.delivered_at)!,
  }));
}
export type PublicReview = Awaited<ReturnType<typeof publishedReviews>>[number];

export async function reviewStats(): Promise<{ count: number; average: number }> {
  const db = await getDb();
  const { rows } = await db.query<{ n: number; avg: number | null }>("select count(*)::int as n, avg(rating)::float8 as avg from reviews where status = 'published'");
  return { count: rows[0]?.n ?? 0, average: rows[0]?.avg ?? 0 };
}

/** Published reviews and their figures as anonymous pages read them (lib/cache.ts, tag "reviews"). */
export const publicReviews = cached("reviews.published", ["reviews"], (limit: number) => publishedReviews(Math.min(Math.max(1, limit), 200)));
export const publicReviewStats = cached("reviews.stats", ["reviews"], () => reviewStats());
