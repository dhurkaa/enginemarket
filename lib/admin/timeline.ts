// One timeline per record. An enquiry's story was spread over a status list, a notes list and a notices
// panel; an order's over a history list and the mail outbox. This turns everything that happened to a record
// into one list, oldest first, in words a person on the team reads at a glance.
//
// Pure: it takes rows already loaded and returns what to show. No database, no clock.

export type Tone = "plain" | "ok" | "warn" | "alert";
export type TimelineKind = "start" | "status" | "money" | "mail" | "note" | "reply" | "assign" | "alert" | "document" | "hold";

export interface TimelineItem {
  at: string;
  kind: TimelineKind;
  title: string;
  /** Free text that belongs to the entry: the note, the reply, the reason. Shown as written. */
  body?: string;
  /** A short remark after the title: what happened to a mail, a reference. */
  detail?: string;
  actor?: string;
  tone: Tone;
}

type Outcome = { mode?: string; delivered?: boolean; error?: string } | null | undefined;

/** What happened to a mail, in words. */
export function mailWords(o: Outcome): string {
  if (!o) return "waiting to be sent";
  if (o.delivered) return "sent";
  if (o.mode === "console") return "not sent: no mail provider is configured";
  if (o.error?.startsWith("no recipient")) return "not sent: no team inbox is configured (MAIL_TO)";
  return `failed${o.error ? `: ${o.error}` : ""}`;
}
const mailTone = (o: Outcome): Tone => (!o ? "plain" : o.delivered ? "ok" : o.mode === "console" || o.error?.startsWith("no recipient") ? "warn" : "alert");

/** "system" and provider names are not people; anything else is a member of staff or the customer. */
export const actorWords = (actor: string | null | undefined): string | undefined => {
  if (!actor || actor === "system") return undefined;
  if (actor === "customer") return "the customer";
  if (actor.startsWith("provider:")) return `payment provider (${actor.slice(9)})`;
  if (actor.startsWith("sheet:")) return `price sheet ${actor.slice(6)}`;
  return actor;
};

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string) => s.replace(/_/g, " ");
const byTime = (a: TimelineItem, b: TimelineItem) => a.at.localeCompare(b.at);

// --- Enquiries --------------------------------------------------------------------------------------------------

export interface LeadTimelineInput {
  createdAt: string;
  kind: string;
  /** Outcomes of the two notices sent when the enquiry arrived. */
  notify: { customer?: Outcome; business?: Outcome } | null;
  events: { actor: string; from: string | null; to: string; createdAt: string }[];
  notes: { author: string; body: string; kind: string; subject: string | null; delivery: Outcome; createdAt: string }[];
  holds: { ref: string; status: string; until: string; createdAt?: string }[];
  audits: { actor: string; action: string; data: Record<string, unknown>; at: string }[];
}

export function leadTimeline(l: LeadTimelineInput): TimelineItem[] {
  const out: TimelineItem[] = [{ at: l.createdAt, kind: "start", title: `Enquiry received (${words(l.kind)})`, actor: "the customer", tone: "plain" }];
  if (l.notify?.customer !== undefined)
    out.push({ at: l.createdAt, kind: "mail", title: "Confirmation to the customer", detail: mailWords(l.notify.customer), tone: mailTone(l.notify.customer) });
  if (l.notify?.business !== undefined)
    out.push({ at: l.createdAt, kind: "mail", title: "Notice to the team", detail: mailWords(l.notify.business), tone: mailTone(l.notify.business) });
  for (const e of l.events)
    out.push({ at: e.createdAt, kind: "status", title: `Marked ${e.to}`, detail: e.from ? `was ${e.from}` : undefined, actor: actorWords(e.actor), tone: "plain" });
  for (const n of l.notes) {
    if (n.kind === "reply") {
      out.push({
        at: n.createdAt,
        kind: "reply",
        title: `Reply to the customer: ${n.subject ?? ""}`.trim(),
        body: n.body,
        detail: mailWords(n.delivery),
        actor: actorWords(n.author),
        tone: mailTone(n.delivery),
      });
    } else out.push({ at: n.createdAt, kind: "note", title: "Internal note", body: n.body, actor: actorWords(n.author), tone: "plain" });
  }
  for (const h of l.holds)
    if (h.createdAt) out.push({ at: h.createdAt, kind: "hold", title: `Listing held (${h.ref})`, detail: `${h.status}, until ${h.until.slice(0, 10)}`, tone: "plain" });
  for (const a of l.audits) out.push(...auditItem(a));
  return out.sort(byTime);
}

// --- Orders -----------------------------------------------------------------------------------------------------

export interface OrderEventRow {
  actor: string;
  type: string;
  from_status: string | null;
  to_status: string | null;
  data: Record<string, unknown>;
  created_at: string;
}

const ORDER_TITLES: Record<string, { title: string; kind: TimelineKind; tone?: Tone; body?: string }> = {
  placed: { title: "Order placed", kind: "start" },
  confirmed: { title: "Confirmed: fit and delivery price set", kind: "status", tone: "ok" },
  paid: { title: "Paid", kind: "money", tone: "ok" },
  paid_after_expiry: { title: "Paid after the hold ran out", kind: "money", tone: "ok", body: "The engine was still free and has been taken again." },
  shipped: { title: "Handed to the carrier", kind: "status", tone: "ok" },
  delivered: { title: "Delivered", kind: "status", tone: "ok" },
  cancelled: { title: "Cancelled", kind: "status", tone: "warn" },
  expired: { title: "Expired unpaid: the engine was released", kind: "status", tone: "warn" },
  refunded: { title: "Refunded in full", kind: "money", tone: "warn" },
  partial_refund: { title: "Refunded in part", kind: "money", tone: "warn" },
  refund_requested: { title: "Refund started", kind: "money" },
  refund_settled: { title: "Refund confirmed by the provider", kind: "money", tone: "ok" },
  refund_failed: { title: "Refund refused by the payment provider", kind: "alert", tone: "alert" },
  refund_unknown: { title: "Refund result unknown", kind: "alert", tone: "alert", body: "Check the provider's dashboard, then resolve it on this page." },
  payment_started: { title: "Card payment page opened", kind: "money" },
  payment_superseded: { title: "An earlier card payment page was replaced", kind: "money" },
  payment_mismatch: { title: "Payment amount does not match", kind: "alert", tone: "alert", body: "The provider reported a different amount or currency. Not treated as paid." },
  duplicate_payment: { title: "Paid a second time", kind: "alert", tone: "alert", body: "A second payment arrived for an order that is already paid. Refund the extra payment." },
  paid_after_close: {
    title: "Money received after the order closed",
    kind: "alert",
    tone: "alert",
    body: "The order was cancelled, expired or refunded. The money must go back: refund it.",
  },
  attention_resolved: { title: "Marked as dealt with", kind: "status", tone: "ok" },
  invoice_issued: { title: "Invoice issued", kind: "document", tone: "ok" },
  message: { title: "Message to the customer", kind: "reply" },
};

const MAIL_NAMES: Record<string, string> = {
  placed: "order received",
  confirmed: "order confirmed",
  paid: "payment received",
  shipped: "on its way",
  delivered: "delivered",
  cancelled: "cancelled",
  expired: "expired",
  refunded: "refund",
  message: "message from the team",
};

export function orderTimeline(events: OrderEventRow[], audits: LeadTimelineInput["audits"] = []): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const e of events) {
    const actor = actorWords(e.actor);
    if (e.type.startsWith("mail_")) {
      const name = e.type.slice(5);
      const label = name.startsWith("alert_") ? `alert to the team (${words(name.slice(6))})` : (MAIL_NAMES[name] ?? words(name));
      for (const audience of ["customer", "business"] as const) {
        const o = e.data[audience] as Outcome;
        if (o === undefined) continue;
        out.push({
          at: e.created_at,
          kind: "mail",
          title: `Mail ${audience === "customer" ? "to the customer" : "to the team"}: ${label}`,
          detail: mailWords(o),
          tone: mailTone(o),
        });
      }
      continue;
    }
    const known = ORDER_TITLES[e.type];
    const note = typeof e.data.note === "string" && e.data.note ? e.data.note : typeof e.data.reason === "string" && e.data.reason ? e.data.reason : undefined;
    const bits: string[] = [];
    if (typeof e.data.reference === "string" && e.data.reference) bits.push(`reference ${e.data.reference}`);
    if (typeof e.data.number === "string") bits.push(e.data.number);
    if (typeof e.data.carrier === "string" && e.data.carrier) bits.push(e.data.carrier);
    if (typeof e.data.error === "string" && e.data.error) bits.push(e.data.error);
    if (e.type === "message") {
      out.push({
        at: e.created_at,
        kind: "reply",
        title: `Message to the customer: ${String(e.data.subject ?? "")}`.trim(),
        body: typeof e.data.body === "string" ? e.data.body : undefined,
        actor,
        tone: "plain",
      });
      continue;
    }
    out.push({
      at: e.created_at,
      kind: known?.kind ?? "status",
      title: known?.title ?? sentence(words(e.type)),
      body: [known?.body, note].filter(Boolean).join("\n") || undefined,
      detail: bits.join(" · ") || undefined,
      actor,
      tone: known?.tone ?? "plain",
    });
  }
  for (const a of audits) out.push(...auditItem(a));
  return out.sort(byTime);
}

/** Audit entries that belong in a record's own story. Today: who it was given to. */
function auditItem(a: { actor: string; action: string; data: Record<string, unknown>; at: string }): TimelineItem[] {
  if (!a.action.endsWith(".assign")) return [];
  const to = typeof a.data.to === "string" ? a.data.to : null;
  const from = typeof a.data.from === "string" ? a.data.from : null;
  return [{ at: a.at, kind: "assign", title: to ? `Assigned to ${to}` : "Unassigned", detail: from ? `was ${from}` : undefined, actor: actorWords(a.actor), tone: "plain" }];
}
