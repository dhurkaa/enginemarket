import "server-only";
import { getDb } from "@/lib/db";
import { log } from "@/lib/log";
import { providerByName } from "@/lib/payments";
import { applyPaymentEvent, expireStale, flagRefundUnknown, settleRefund } from "@/lib/orders/service";
import { deliverOutbox } from "@/lib/outbox";

// Scheduled work. Run by a cron calling POST /api/jobs/<name> with the JOBS_SECRET (see docs/OPERATIONS.md).
// Each job is safe to run twice at once and safe to re-run after a crash: every effect goes through the same
// idempotent paths as live traffic.

export const JOBS = ["reconcile", "expire", "mail", "retention", "all"] as const;
export type JobName = (typeof JOBS)[number];

async function recorded<T extends Record<string, unknown>>(job: string, fn: () => Promise<T>): Promise<T> {
  const db = await getDb();
  const run = (await db.query<{ id: number }>("insert into job_runs (job) values ($1) returning id", [job])).rows[0].id;
  try {
    const detail = await fn();
    await db.query("update job_runs set finished_at = now(), ok = true, detail = $2 where id = $1", [run, JSON.stringify(detail)]);
    return detail;
  } catch (err) {
    await db.query("update job_runs set finished_at = now(), ok = false, detail = $2 where id = $1", [run, JSON.stringify({ error: (err as Error).message.slice(0, 300) })]);
    log.error(`job ${job} failed`, err);
    throw err;
  }
}

const RECONCILE_AFTER_MIN = 15;
/** Stripe keeps idempotency keys for 24 hours; after that a retried refund could be paid twice. */
const REFUND_RETRY_HOURS = 20;

/**
 * Finishes what webhooks and crashes left open:
 * 1. card checkouts with no final answer after 15 minutes are asked about at the provider;
 * 2. refunds claimed but never booked are retried with the same idempotency key, or flagged once that is
 *    no longer safe.
 */
export async function reconcilePayments() {
  return recorded("reconcile", async () => {
    const db = await getDb();
    let checked = 0;
    let applied = 0;
    const open = (
      await db.query<{ id: string; provider: string; provider_ref: string; status: string }>(
        `select id, provider, provider_ref, status from payments
          where status in ('pending','superseded') and provider = 'stripe' and provider_ref is not null
            and created_at < now() - make_interval(mins => $1) and created_at > now() - interval '3 days'
          order by created_at limit 100`,
        [RECONCILE_AFTER_MIN],
      )
    ).rows;
    for (const p of open) {
      const provider = providerByName(p.provider);
      if (!provider) continue;
      checked++;
      try {
        const st = await provider.checkoutState(p.provider_ref);
        if (!st) continue;
        if (st.state === "paid") {
          const r = await applyPaymentEvent(p.provider, {
            eventId: `reconcile:${p.provider_ref}:paid`,
            outcome: "succeeded",
            providerRef: p.provider_ref,
            intentRef: st.intentRef,
            amountCents: st.amountCents,
            currency: st.currency,
          });
          if (r === "applied") applied++;
        } else if (st.state === "expired" && p.status === "pending") {
          const r = await applyPaymentEvent(p.provider, {
            eventId: `reconcile:${p.provider_ref}:expired`,
            outcome: "expired",
            providerRef: p.provider_ref,
            intentRef: null,
            amountCents: null,
            currency: null,
          });
          if (r === "applied") applied++;
        }
      } catch (err) {
        log.warn("reconcile: provider check failed", { payment: p.id, error: (err as Error).message });
      }
    }

    let retried = 0;
    let flagged = 0;
    const stuck = (
      await db.query<{ id: string; order_id: string; amount_cents: number; provider: string; intent_ref: string | null; age_h: number }>(
        `select r.id, r.order_id, r.amount_cents, p.provider, p.intent_ref, extract(epoch from now() - r.created_at) / 3600 as age_h
           from refunds r join payments p on p.id = r.payment_id
          where r.status = 'pending' and r.created_at < now() - interval '10 minutes'
          order by r.created_at limit 50`,
      )
    ).rows;
    for (const r of stuck) {
      try {
        if (r.provider === "bank_transfer") {
          await settleRefund(r.id, "recorded by the team", "system:reconcile");
          retried++;
          continue;
        }
        const provider = providerByName(r.provider);
        if (provider && r.intent_ref && Number(r.age_h) < REFUND_RETRY_HOURS) {
          const done = await provider.refund(r.intent_ref, r.amount_cents, r.id);
          await settleRefund(r.id, done.id, "system:reconcile");
          retried++;
        } else {
          // Flags the order and mails the team, in one transaction.
          await flagRefundUnknown(r.order_id, r.id);
          flagged++;
        }
      } catch (err) {
        log.warn("reconcile: refund retry failed", { refund: r.id, error: (err as Error).message });
      }
    }
    return { checked, applied, retried, flagged };
  });
}

export async function expireJob() {
  return recorded("expire", async () => ({ expired: await expireStale(true) }));
}

/**
 * Data that is no longer needed goes. Order records themselves are kept: accounting law requires them for
 * years (see docs/SECURITY.md, data retention). Customer contact data in old enquiries is anonymised only
 * when RETENTION_LEAD_MONTHS is set, because that period is the owner's legal decision.
 */
export async function retentionJob() {
  return recorded("retention", async () => {
    const db = await getDb();
    const out: Record<string, number> = {};
    const count = async (k: string, sql: string, params: unknown[] = []) => {
      const r = await db.query<{ n: number }>(`with x as (${sql} returning 1) select count(*)::int as n from x`, params);
      out[k] = r.rows[0].n;
    };
    await count("rateEvents", "delete from rate_events where at < now() - interval '2 days'");
    await count("expiredSessions", "delete from admin_sessions where expires_at < now() or last_seen_at < now() - interval '1 day'");
    await count("webhookEvents", "delete from webhook_events where received_at < now() - interval '90 days'");
    // Delivered and abandoned mails hold names, addresses and order links: their outcome stays on the order
    // or enquiry, the mail text itself goes after 90 days.
    await count("oldMails", "delete from mail_outbox where status <> 'pending' and created_at < now() - interval '90 days'");
    await count("jobRuns", "delete from job_runs where started_at < now() - interval '90 days'");
    await count("spamLeads", "delete from leads where status = 'spam' and created_at < now() - interval '30 days'");
    const ipDays = Number(process.env.RETENTION_IP_DAYS ?? 90);
    await count(
      "leadIps",
      "update leads set ip_hash = null, user_agent = null where created_at < now() - make_interval(days => $1) and (ip_hash is not null or user_agent is not null)",
      [ipDays],
    );
    await count("orderIps", "update orders set ip_hash = null where created_at < now() - make_interval(days => $1) and ip_hash is not null", [ipDays]);
    // Sign-in history keeps who and when; where from goes after the same period.
    await count("auditIps", "update audit_log set data = data - 'ipHash' where at < now() - make_interval(days => $1) and jsonb_exists(data, 'ipHash')", [ipDays]);
    const months = Number(process.env.RETENTION_LEAD_MONTHS ?? 0);
    if (months > 0) {
      await count(
        "anonymisedLeads",
        `update leads set name = '[removed]', email = 'removed+' || ref || '@invalid.example', phone = null, company = null, vat_id = null, vin = null,
            message = null, details = '{}', updated_at = now()
          where status in ('won','lost','spam') and updated_at < now() - make_interval(months => $1) and name <> '[removed]'`,
        [months],
      );
    }
    return out;
  });
}

/** Sends mails that are due: new ones a request did not get to, and retries of failed attempts. */
export async function mailJob() {
  return recorded("mail", async () => ({ ...(await deliverOutbox(100)) }));
}

export async function runJob(name: JobName) {
  if (name === "reconcile") return { reconcile: await reconcilePayments() };
  if (name === "expire") return { expire: await expireJob() };
  if (name === "mail") return { mail: await mailJob() };
  if (name === "retention") return { retention: await retentionJob() };
  return { expire: await expireJob(), reconcile: await reconcilePayments(), mail: await mailJob(), retention: await retentionJob() };
}
