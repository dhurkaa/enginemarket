import "server-only";
import { mailTexts } from "@/content/mails";
import { toLocale } from "@/i18n/config";
import { invalidate } from "@/lib/cache";
import { site } from "@/config/site";
import { getDb } from "@/lib/db";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { lines, salesInbox, type MailOutcome } from "@/lib/mailer";
import { deliverOutbox, enqueueMail } from "@/lib/outbox";
import { canReserve, startingPrice, verifiedPrice } from "@/lib/inventory/rules";
import { newRef, ReservationConflict, reserveIn } from "@/lib/reservations";
import { LEAD_KINDS, type LeadInput, type LeadKind } from "@/lib/validation";
import { formatDateTime } from "@/lib/format";
import { hashIp } from "@/lib/net";

export const LEAD_STATUSES = ["new", "contacted", "quoted", "negotiating", "won", "lost", "spam"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export interface RequestMeta {
  ip: string;
  userAgent: string;
  /** For tests: where enquiry references come from. */
  newRef?: () => string;
}

export type IntakeResult =
  | { ok: true; ref: string; duplicate: boolean; reservation: { ref: string; until: string } | null; reservationRefused: string | null }
  | { ok: false; reason: "spam" | "rate_limited" | "engine_missing" };

const KIND_LABEL: Record<LeadKind, string> = {
  quote: "Quote request",
  question: "Question",
  compatibility: "Compatibility check",
  sourcing: "Engine sourcing request",
  trade: "Trade account application",
  contact: "Contact message",
  delivery: "Delivery quote request",
  reservation: "Reservation",
};

const TOPIC_LABEL: Record<string, string> = {
  quote: "Quote request",
  sourcing: "Engine sourcing request",
  fitment: "Fitment check",
  trade: "Trade account enquiry",
  delivery: "Delivery enquiry",
  condition: "Condition enquiry",
};
const labelOf = (input: LeadInput) => (input.kind === "contact" && TOPIC_LABEL[input.topic]) || KIND_LABEL[input.kind];

export async function intakeLead(input: LeadInput, meta: RequestMeta): Promise<IntakeResult> {
  if (!LEAD_KINDS.includes(input.kind)) return { ok: false, reason: "spam" };
  if (input.website) return { ok: false, reason: "spam" };
  if (input.startedAt && Date.now() - input.startedAt < site.leads.minFillMs) return { ok: false, reason: "spam" };

  const db = await getDb();
  const ipHash = hashIp(meta.ip);
  const { max, windowMinutes } = site.leads.rateLimit;
  const recent = await db.query<{ n: number }>("select count(*)::int as n from leads where ip_hash = $1 and created_at > now() - make_interval(mins => $2)", [
    ipHash,
    windowMinutes,
  ]);
  if (recent.rows[0].n >= max) return { ok: false, reason: "rate_limited" };

  const engineId = "engineId" in input && input.engineId ? input.engineId : null;
  const engine = engineId ? await getEngineForAdmin(engineId) : null;
  if (engineId && (!engine || engine.publication !== "published")) return { ok: false, reason: "engine_missing" };

  const dupe = await db.query<{ ref: string }>(
    `select ref from leads where lower(email) = lower($1) and kind = $2 and coalesce(engine_id, '') = coalesce($3, '')
       and created_at > now() - make_interval(mins => $4) order by created_at desc limit 1`,
    [input.email, input.kind, engineId, site.leads.duplicateWindowMinutes],
  );
  if (dupe.rows.length) return { ok: true, ref: dupe.rows[0].ref, duplicate: true, reservation: null, reservationRefused: null };

  const url = engine ? `${site.url}/engines/${engine.slug}` : null;
  const vehicle =
    "vehicle" in input && input.vehicle ? input.vehicle : input.kind === "compatibility" ? [input.make, input.model, input.year].filter(Boolean).join(" ") || null : null;
  const details: Record<string, unknown> = {};
  for (const k of ["topic", "volume", "businessType", "partType", "engineCode", "destination", "tailLift", "make", "model", "year"] as const) {
    if (k in input && (input as Record<string, unknown>)[k]) details[k] = (input as Record<string, unknown>)[k];
  }
  // What the site advertised for this listing at the moment of the enquiry, read on the server, never from
  // the form. The final quotation may differ; this records what the customer saw when they asked.
  if (engine) {
    const exact = verifiedPrice(engine);
    const from = startingPrice(engine);
    if (exact) details.advertised = { kind: "exact", cents: Math.round(exact.amountEur * 100), vatIncluded: exact.vatIncluded, at: new Date().toISOString() };
    else if (from != null) details.advertised = { kind: "starting", cents: from, at: new Date().toISOString() };
  }
  const wantsHold = input.kind === "quote" && input.reserve && engine != null && canReserve(engine, null);
  const holdRefusedUpfront = input.kind === "quote" && input.reserve && engine != null && !wantsHold ? "not_reservable" : null;

  // The enquiry, its hold and both mails are stored in one transaction: either all of them exist or none.
  const write = (ref: string) =>
    db.transaction(async (tx) => {
      const inserted = await tx.query<{ id: string }>(
        `insert into leads (ref, kind, customer_type, name, email, phone, country, company, vat_id, engine_id, engine_code, engine_url,
            vin, vehicle, message, details, consent_at, ip_hash, user_agent)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now(), $17, $18) returning id`,
        [
          ref,
          input.kind,
          "customerType" in input ? input.customerType : input.kind === "trade" ? "business" : null,
          input.name,
          input.email,
          ("phone" in input && input.phone) || null,
          ("country" in input && input.country) || null,
          ("company" in input && input.company) || null,
          ("vatId" in input && input.vatId) || null,
          engineId,
          engine?.code ?? null,
          url,
          ("vin" in input && input.vin) || null,
          vehicle,
          input.message || null,
          JSON.stringify(details),
          ipHash,
          meta.userAgent.slice(0, 300),
        ],
      );
      const leadId = inserted.rows[0].id;
      await tx.query("update leads set locale = $2 where id = $1", [leadId, toLocale(input.locale)]);

      let reservation: { ref: string; until: string } | null = null;
      let reservationRefused: string | null = holdRefusedUpfront;
      if (wantsHold && engine) {
        try {
          reservation = await reserveIn(tx, engine.id, leadId);
        } catch (err) {
          // Refused by a rule, not by the database: the transaction is still good and the enquiry is kept.
          if (err instanceof ReservationConflict) reservationRefused = err.reason;
          else throw err;
        }
      }

      // The customer's copy is in the language of the page they wrote from (content/mails.ts).
      const mt = mailTexts[toLocale(input.locale)];
      const customerLabel = (input.kind === "contact" && mt.leadTopics[input.topic as keyof typeof mt.leadTopics]) || mt.leadKinds[input.kind];
      const engineLine = engine ? `${engine.manufacturer} ${engine.code}${engine.family ? ` (${engine.family})` : ""}, ${engine.id}` : undefined;
      await enqueueMail(tx, {
        entity: "lead",
        entityId: leadId,
        kind: "received",
        audience: "business",
        to: salesInbox(),
        replyTo: input.email,
        subject: `[${ref}] ${labelOf(input)}${engine ? `: ${engine.manufacturer} ${engine.code}` : ""} from ${input.name}`,
        text: lines({
          Reference: ref,
          Type: labelOf(input),
          Engine: engineLine,
          "Listing URL": url,
          Reservation: reservation ? `${reservation.ref}, held until ${formatDateTime(reservation.until)}` : undefined,
          Name: input.name,
          Email: input.email,
          Phone: "phone" in input ? input.phone : undefined,
          Country: "country" in input ? input.country : undefined,
          "Customer type": "customerType" in input ? input.customerType : undefined,
          Company: "company" in input ? input.company : undefined,
          "VAT ID": "vatId" in input ? input.vatId : undefined,
          VIN: "vin" in input ? input.vin : undefined,
          Vehicle: vehicle,
          ...Object.fromEntries(Object.entries(details).map(([k, v]) => [k, String(v)])),
          Message: input.message,
          Admin: `${site.url}/admin/leads/${leadId}`,
        }),
      });
      await enqueueMail(tx, {
        entity: "lead",
        entityId: leadId,
        kind: "received",
        audience: "customer",
        to: input.email,
        subject: `${site.name}: ${mt.leadSubject(customerLabel, ref)}`,
        text: [
          mt.hello(input.name),
          "",
          mt.leadThanks(customerLabel, engine ? `${engine.manufacturer} ${engine.code}` : null, ref),
          reservation ? mt.leadHold(formatDateTime(reservation.until, input.locale), reservation.ref) : "",
          mt.leadNext,
          "",
          `${site.name} · ${site.url}`,
        ]
          .filter((l) => l !== "")
          .join("\n"),
      });
      return { reservation, reservationRefused };
    });

  // A reference is 32 random bits; if it is taken, the whole transaction is tried again with a new one.
  const draw = meta.newRef ?? (() => newRef("Q"));
  for (let attempt = 1; ; attempt++) {
    const ref = draw();
    try {
      const { reservation, reservationRefused } = await write(ref);
      // A hold placed with the enquiry changes what the catalogue shows as available.
      if (reservation) invalidate("inventory");
      await deliverOutbox();
      return { ok: true, ref, duplicate: false, reservation, reservationRefused };
    } catch (err) {
      const e = err as { code?: string; message?: string; constraint?: string };
      const taken = (e?.code === "23505" || /duplicate key/i.test(e?.message ?? "")) && (e.constraint === "leads_ref_key" || (e.message ?? "").includes("leads_ref_key"));
      if (attempt < 5 && taken) continue;
      throw err;
    }
  }
}

export interface LeadRow {
  id: string;
  ref: string;
  kind: LeadKind;
  status: LeadStatus;
  customerType: string | null;
  name: string;
  email: string;
  phone: string | null;
  country: string | null;
  company: string | null;
  vatId: string | null;
  engineId: string | null;
  engineCode: string | null;
  engineUrl: string | null;
  vin: string | null;
  vehicle: string | null;
  message: string | null;
  details: Record<string, unknown>;
  notify: Record<string, MailOutcome>;
  /** The member of staff this enquiry belongs to, or null. */
  assignedTo: string | null;
  createdAt: string;
  updatedAt: string;
}

const toLead = (r: Record<string, unknown>): LeadRow => ({
  id: String(r.id),
  ref: String(r.ref),
  kind: r.kind as LeadKind,
  status: r.status as LeadStatus,
  customerType: (r.customer_type as string) ?? null,
  name: String(r.name),
  email: String(r.email),
  phone: (r.phone as string) ?? null,
  country: (r.country as string) ?? null,
  company: (r.company as string) ?? null,
  vatId: (r.vat_id as string) ?? null,
  engineId: (r.engine_id as string) ?? null,
  engineCode: (r.engine_code as string) ?? null,
  engineUrl: (r.engine_url as string) ?? null,
  vin: (r.vin as string) ?? null,
  vehicle: (r.vehicle as string) ?? null,
  message: (r.message as string) ?? null,
  details: (typeof r.details === "string" ? JSON.parse(r.details) : r.details) as Record<string, unknown>,
  notify: (typeof r.notify === "string" ? JSON.parse(r.notify) : r.notify) as Record<string, MailOutcome>,
  assignedTo: r.assigned_to ? String(r.assigned_to) : null,
  createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
});

/** `assigned`: a member of staff's id, or "none" for enquiries that belong to nobody. */
export async function listLeads(f: { status?: string; kind?: string; q?: string; page?: number; assigned?: string } = {}) {
  const db = await getDb();
  const params: unknown[] = [];
  const where = ["true"];
  if (f.status && (LEAD_STATUSES as readonly string[]).includes(f.status)) {
    params.push(f.status);
    where.push(`status = $${params.length}`);
  } else where.push("status <> 'spam'");
  if (f.kind) {
    params.push(f.kind);
    where.push(`kind = $${params.length}`);
  }
  if (f.assigned === "none") where.push("assigned_to is null");
  else if (f.assigned && /^[0-9a-f-]{36}$/.test(f.assigned)) {
    params.push(f.assigned);
    where.push(`assigned_to = $${params.length}`);
  }
  if (f.q) {
    params.push(`%${f.q.toLowerCase()}%`);
    where.push(
      `(lower(name) like $${params.length} or lower(email) like $${params.length} or lower(ref) like $${params.length} or lower(coalesce(engine_code,'')) like $${params.length})`,
    );
  }
  const size = 50;
  const page = Math.max(1, f.page ?? 1);
  const total = (await db.query<{ n: number }>(`select count(*)::int as n from leads where ${where.join(" and ")}`, params)).rows[0].n;
  params.push(size, (page - 1) * size);
  const { rows } = await db.query(`select * from leads where ${where.join(" and ")} order by created_at desc limit $${params.length - 1} offset $${params.length}`, params);
  return { items: rows.map(toLead), total, page, pages: Math.max(1, Math.ceil(total / size)) };
}

export async function leadCounts(): Promise<Record<string, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ status: string; n: number }>("select status, count(*)::int as n from leads group by status");
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export async function getLead(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const db = await getDb();
  const { rows } = await db.query("select * from leads where id = $1", [id]);
  if (!rows.length) return null;
  const [notes, events, holds] = await Promise.all([
    db.query<{ id: number; author: string; body: string; kind: string; subject: string | null; delivery: unknown; created_at: Date | string }>(
      "select * from lead_notes where lead_id = $1 order by created_at desc",
      [id],
    ),
    db.query<{ id: number; actor: string; from_status: string | null; to_status: string; created_at: Date | string }>(
      "select * from lead_events where lead_id = $1 order by created_at desc",
      [id],
    ),
    db.query<{ ref: string; ends_at: Date | string; status: string; created_at: Date | string }>("select ref, ends_at, status, created_at from reservations where lead_id = $1", [
      id,
    ]),
  ]);
  const t = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v));
  return {
    lead: toLead(rows[0]),
    notes: notes.rows.map((n) => ({
      id: n.id,
      author: n.author,
      body: n.body,
      kind: n.kind ?? "note",
      subject: n.subject ?? null,
      delivery: (typeof n.delivery === "string" ? JSON.parse(n.delivery) : (n.delivery ?? null)) as MailOutcome | null,
      createdAt: t(n.created_at),
    })),
    events: events.rows.map((e) => ({ id: e.id, actor: e.actor, from: e.from_status, to: e.to_status, createdAt: t(e.created_at) })),
    holds: holds.rows.map((h) => ({ ref: h.ref, until: t(h.ends_at), status: h.status, createdAt: t(h.created_at) })),
  };
}

export async function setLeadStatus(id: string, status: LeadStatus, actor: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const prev = await tx.query<{ status: string }>("select status from leads where id = $1 for update", [id]);
    if (!prev.rows.length || prev.rows[0].status === status) return;
    await tx.query("update leads set status = $2, updated_at = now() where id = $1", [id, status]);
    await tx.query("insert into lead_events (lead_id, actor, from_status, to_status) values ($1,$2,$3,$4)", [id, actor, prev.rows[0].status, status]);
  });
}

export async function addLeadNote(id: string, author: string, body: string) {
  const db = await getDb();
  await db.query("insert into lead_notes (lead_id, author, body) values ($1,$2,$3)", [id, author, body]);
  await db.query("update leads set updated_at = now() where id = $1", [id]);
}
