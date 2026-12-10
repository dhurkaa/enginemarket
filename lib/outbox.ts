import "server-only";
import { getDb, type Queryable } from "@/lib/db";
import { log } from "@/lib/log";
import { site } from "@/config/site";
import { toLocale } from "@/i18n/config";
import { mailHtml } from "@/lib/mail-html";
import { mailerMode, sendMail, type Mail, type MailOutcome } from "@/lib/mailer";

// The mail outbox. A mail is written here in the same transaction as the change it reports (an order placed,
// a payment received, an enquiry stored), so it cannot be lost by a crash between the two. Delivery happens
// afterwards, here: straight after the request, and again from the scheduled job until it succeeds or runs
// out of attempts. Each final outcome is written back to the order or enquiry, where the admin shows what
// really happened to each mail.
//
// Delivery is at least once: if the server dies after the mail provider accepted a mail and before that is
// recorded, the mail is sent again when its lease runs out. A repeated notice is better than a missing one.
//
// A mail is stored as plain text. It is sent with two parts: that text, and a branded HTML version built
// from it at delivery (lib/mail-html.ts), so a mail program that shows no HTML still shows the whole mail.

export type Audience = "customer" | "business";

export interface QueuedMail {
  entity: "order" | "lead" | "system";
  entityId: string | null;
  /** What the mail reports: placed, paid, received, money_alert, bank_changed … */
  kind: string;
  audience: Audience;
  to: string;
  replyTo?: string | null;
  subject: string;
  text: string;
}

/** Queue a mail. Pass the transaction the reported change is made in. Returns the id of the queued mail. */
export async function enqueueMail(q: Queryable, m: QueuedMail): Promise<string> {
  const { rows } = await q.query<{ id: string }>(
    "insert into mail_outbox (entity, entity_id, kind, audience, to_addr, reply_to, subject, body) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
    [m.entity, m.entityId, m.kind, m.audience, m.to ?? "", m.replyTo ?? null, m.subject, m.text],
  );
  return String(rows[0].id);
}

export const MAX_ATTEMPTS = 6;
/** How long a claimed mail is left alone before another worker may try it. */
const LEASE_MINUTES = 5;
/** Minutes to wait after the nth failed attempt: 1, 4, 16, 64, 256. */
export const backoffMinutes = (attempts: number) => 4 ** Math.max(0, attempts - 1);

interface Claimed {
  id: string;
  entity: QueuedMail["entity"];
  entity_id: string | null;
  kind: string;
  audience: Audience;
  to_addr: string;
  reply_to: string | null;
  subject: string;
  body: string;
  attempts: number;
}

/** Takes one due mail and leases it, so two workers never send the same one at the same time. */
async function claim(): Promise<Claimed | null> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<Claimed>(
      `select id, entity, entity_id, kind, audience, to_addr, reply_to, subject, body, attempts from mail_outbox
        where status = 'pending' and next_attempt_at <= now() order by created_at, id limit 1 for update skip locked`,
    );
    if (!rows.length) return null;
    await tx.query("update mail_outbox set attempts = attempts + 1, next_attempt_at = now() + make_interval(mins => $2) where id = $1", [rows[0].id, LEASE_MINUTES]);
    return { ...rows[0], attempts: rows[0].attempts + 1 };
  });
}

type Stored = Pick<Claimed, "entity" | "entity_id" | "audience" | "to_addr" | "reply_to" | "subject" | "body">;

/**
 * The language a customer's mail is written in (the language of their order or enquiry), for the HTML part.
 * Mails to the team are English. A failed lookup only loses the language mark, never the mail.
 */
async function languageOf(m: Stored): Promise<string> {
  if (m.audience !== "customer" || !m.entity_id || m.entity === "system") return "en";
  try {
    const db = await getDb();
    const { rows } = await db.query<{ locale: string }>(`select locale from ${m.entity === "order" ? "orders" : "leads"} where id::text = $1`, [m.entity_id]);
    return toLocale(rows[0]?.locale);
  } catch {
    return "en";
  }
}

/** A stored mail as it is handed to the mail provider: its text, and the same content laid out. */
export async function composeMail(m: Stored): Promise<Mail> {
  return {
    to: m.to_addr,
    replyTo: m.reply_to ?? undefined,
    subject: m.subject,
    text: m.body,
    html: mailHtml({ subject: m.subject, text: m.body, brand: site.name, lang: await languageOf(m) }),
  };
}

/** Writes the final outcome where the admin shows it: the order's history, or the enquiry's mail status. */
async function record(tx: Queryable, m: Claimed, outcome: MailOutcome) {
  if (!m.entity_id) return;
  if (m.entity === "order") {
    await tx.query("insert into order_events (order_id, actor, type, data) select id, 'system', $2, $3 from orders where id::text = $1", [
      m.entity_id,
      `mail_${m.kind}`,
      JSON.stringify({ [m.audience]: outcome }),
    ]);
  } else if (m.entity === "lead" && m.kind === "reply") {
    // A reply a member of staff wrote: its outcome belongs to that reply, not to the enquiry’s own notices.
    await tx.query("update lead_notes set delivery = $2::jsonb where outbox_id = $1", [m.id, JSON.stringify(outcome)]);
  } else if (m.entity === "lead") {
    await tx.query("update leads set notify = notify || $2::jsonb where id::text = $1", [m.entity_id, JSON.stringify({ [m.audience]: outcome })]);
  }
}

export interface DeliveryReport {
  sent: number;
  skipped: number;
  retrying: number;
  failed: number;
}

/**
 * Delivers due mails, oldest first. Never throws: a mail problem must not fail the request that caused the
 * mail. Safe to run from several places at once.
 */
export async function deliverOutbox(limit = 20): Promise<DeliveryReport> {
  const report: DeliveryReport = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  try {
    const db = await getDb();
    for (let i = 0; i < limit; i++) {
      const m = await claim();
      if (!m) break;
      const outcome = await sendMail(await composeMail(m));
      // No provider configured, or no inbox to send to: retrying cannot help. Recorded as not sent.
      const unsendable = !outcome.delivered && (outcome.mode === "console" || !m.to_addr);
      const final = outcome.delivered || unsendable || m.attempts >= MAX_ATTEMPTS;
      await db.transaction(async (tx) => {
        if (outcome.delivered) {
          await tx.query("update mail_outbox set status = 'sent', sent_at = now(), mode = $2, last_error = null where id = $1", [m.id, outcome.mode]);
        } else if (final) {
          await tx.query("update mail_outbox set status = $2, mode = $3, last_error = $4 where id = $1", [
            m.id,
            unsendable ? "skipped" : "failed",
            outcome.mode,
            outcome.error ?? null,
          ]);
        } else {
          await tx.query("update mail_outbox set mode = $2, last_error = $3, next_attempt_at = now() + make_interval(mins => $4) where id = $1", [
            m.id,
            outcome.mode,
            outcome.error ?? null,
            backoffMinutes(m.attempts),
          ]);
        }
        if (final) await record(tx, m, outcome);
      });
      if (outcome.delivered) report.sent++;
      else if (unsendable) report.skipped++;
      else if (final) report.failed++;
      else report.retrying++;
    }
  } catch (err) {
    log.error("mail outbox delivery failed", err);
  }
  return report;
}

export interface OutboxRow {
  id: string;
  kind: string;
  audience: Audience;
  to: string;
  subject: string;
  status: "pending" | "sent" | "failed" | "skipped";
  attempts: number;
  mode: string | null;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  nextAttemptAt: string;
}

/** Every mail queued for one order or enquiry, for the admin. */
export async function outboxFor(entity: "order" | "lead", entityId: string): Promise<OutboxRow[]> {
  const db = await getDb();
  const { rows } = await db.query<Record<string, unknown>>(
    "select id, kind, audience, to_addr, subject, status, attempts, mode, last_error, created_at, sent_at, next_attempt_at from mail_outbox where entity = $1 and entity_id = $2 order by created_at, id",
    [entity, entityId],
  );
  const iso = (v: unknown) => (v == null ? null : new Date(v as string | Date).toISOString());
  return rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    audience: r.audience as Audience,
    to: String(r.to_addr),
    subject: String(r.subject),
    status: r.status as OutboxRow["status"],
    attempts: Number(r.attempts),
    mode: (r.mode as string) ?? null,
    error: (r.last_error as string) ?? null,
    createdAt: iso(r.created_at)!,
    sentAt: iso(r.sent_at),
    nextAttemptAt: iso(r.next_attempt_at)!,
  }));
}

/** Counts for the health check and the admin overview. */
export async function outboxCounts(): Promise<{ pending: number; failed: number }> {
  const db = await getDb();
  const { rows } = await db.query<{ status: string; n: number }>("select status, count(*)::int as n from mail_outbox where status in ('pending','failed') group by status");
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return { pending: by.pending ?? 0, failed: by.failed ?? 0 };
}

export const outboxMode = mailerMode;
