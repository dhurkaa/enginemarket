import "server-only";
import { site } from "@/config/site";
import { mailTexts } from "@/content/mails";
import { toLocale } from "@/i18n/config";
import { formatDateTime, formatIban } from "@/lib/format";
import { lines, salesInbox } from "@/lib/mailer";
import type { QueuedMail } from "@/lib/outbox";
import type { Settings } from "@/lib/settings";
import { formatCents } from "./pricing";
import type { Attention, BankSnapshot, FullOrder } from "./service";

// What each order mail says. Pure: given the order as it now stands, it returns the mails to queue. The
// order service queues them in the same transaction as the change (lib/outbox.ts).

export type OrderMail = "placed" | "confirmed" | "paid" | "shipped" | "delivered" | "cancelled" | "expired" | "refunded";

export interface MailContext {
  /** The customer's private order link. */
  link: string;
  /** The account this order was told to pay into (kept with the order), or null. */
  bank: BankSnapshot | null;
  settings: Settings;
  note?: string;
  /** For "refunded": the amount of this refund. */
  refundCents?: number;
}

/** The order's lines and totals as plain text, with labels and money in the given language. */
function summary(o: FullOrder, locale: string) {
  const t = mailTexts[toLocale(locale)];
  const money = (cents: number | null) => (cents == null ? t.toBeConfirmed : formatCents(cents, locale));
  return [
    ...o.items.map((i) => `  ${i.title} (${i.sku})  ${formatCents(i.unit_gross_cents, locale)}`),
    `  ${t.deliveryTo(o.ship_country)}  ${money(o.shipping_gross_cents)}`,
    `  ${t.totalInclVat}  ${money(o.total_gross_cents)}`,
  ].join("\n");
}

export function orderMails(kind: OrderMail, o: FullOrder, ctx: MailContext): QueuedMail[] {
  const { link, note = "" } = ctx;
  // The buyer is written to in the language they ordered in (content/mails.ts); the team in English.
  const locale = toLocale(o.locale);
  const t = mailTexts[locale];
  const money = (cents: number | null) => (cents == null ? t.toBeConfirmed : formatCents(cents, locale));
  const bank =
    o.payment_method === "bank_transfer" && o.total_gross_cents != null && ctx.bank
      ? lines({
          [t.bank.holder]: ctx.bank.holder,
          [t.bank.iban]: formatIban(ctx.bank.iban),
          [t.bank.bic]: ctx.bank.bic,
          [t.bank.bank]: ctx.bank.bankName,
          [t.bank.amount]: formatCents(o.total_gross_cents, locale),
          [t.bank.reference]: o.ref,
        })
      : "";
  const pay = o.status === "awaiting_payment" ? (o.payment_method === "card" ? `${t.payCard}\n${link}` : `${t.payTransfer}\n${bank}`) : "";
  const page = `${t.orderPage} ${link}`;

  const customer: Record<OrderMail, { subject: string; body: string[] }> = {
    placed: {
      subject: t.placed.subject(o.ref),
      body: [
        t.placed.thanks(o.name, o.ref, o.expires_at ? formatDateTime(o.expires_at, locale) : null),
        summary(o, locale),
        o.status === "pending_confirmation" ? t.placed.pending : pay,
        page,
      ],
    },
    confirmed: { subject: t.confirmed.subject(o.ref), body: [t.confirmed.line(o.ref), note, summary(o, locale), pay, page] },
    paid: { subject: t.paid.subject(o.ref), body: [t.paid.line(money(o.total_gross_cents), o.ref), page] },
    shipped: {
      subject: t.shipped.subject(o.ref),
      body: [t.shipped.line(o.ref, o.carrier), lines({ [t.shipped.trackingNumber]: o.tracking_number, [t.shipped.tracking]: o.tracking_url }), t.shipped.inspect, page],
    },
    delivered: { subject: t.delivered.subject(o.ref), body: [t.delivered.line(o.ref, site.name), t.delivered.problem, `${t.delivered.review}\n${link}#review`] },
    cancelled: { subject: t.cancelled.subject(o.ref), body: [t.cancelled.line(o.ref), note] },
    expired: { subject: t.expired.subject(o.ref), body: [t.expired.line(o.ref)] },
    refunded: { subject: t.refunded.subject(o.ref), body: [t.refunded.line(money(ctx.refundCents ?? o.refunded_total_cents), o.ref), note] },
  };

  const c = customer[kind];
  return [
    {
      entity: "order",
      entityId: o.id,
      kind,
      audience: "customer",
      to: o.email,
      replyTo: ctx.settings.contact.email || null,
      subject: `${site.name}: ${c.subject}`,
      text: [t.hello(o.name), "", ...c.body.filter(Boolean).flatMap((b) => [b, ""]), `${site.name} · ${site.url}`].join("\n"),
    },
    {
      entity: "order",
      entityId: o.id,
      kind,
      audience: "business",
      to: salesInbox(),
      replyTo: o.email,
      subject: `[${o.ref}] ${kind}: ${o.items.map((i) => i.code).join(", ")} for ${o.name}`,
      text: [
        lines({ Order: o.ref, Status: o.status, Customer: `${o.name} <${o.email}> ${o.phone}`, Company: o.company, "VAT ID": o.vat_id, Country: o.ship_country }),
        "",
        summary(o, "en"),
        note ? `\nNote: ${note}` : "",
        `\nAdmin: ${site.url}/admin/orders/${o.id}`,
      ].join("\n"),
    },
  ];
}

const ALERT: Record<Attention, { subject: string; line: string }> = {
  refund_due: {
    subject: "money received after the order closed",
    line: "A payment arrived for an order that was already cancelled, expired or refunded. The money must be returned: decide and refund it in the admin.",
  },
  duplicate_payment: { subject: "paid twice", line: "A second payment arrived for an order that is already paid. Refund the extra payment in the admin." },
  payment_mismatch: {
    subject: "payment amount does not match",
    line: "The payment provider reported an amount or currency that does not match the order. It has not been treated as paid. Check the provider's dashboard, then refund or resolve it in the admin.",
  },
  refund_failed: { subject: "refund refused by the payment provider", line: "A refund did not go through. Nothing was booked. Check the provider's dashboard and try again." },
  refund_unknown: {
    subject: "refund result unknown",
    line: "A refund was started but its result is unknown and it can no longer be retried safely. Check the provider's dashboard, then resolve it in the admin.",
  },
};

/** Tells the team that money on an order needs a person. Queued with the flag, in the same transaction. */
export function moneyAlertMail(o: Pick<FullOrder, "id" | "ref" | "name" | "status">, flag: Attention, detail: Record<string, string | number | null | undefined> = {}): QueuedMail {
  const a = ALERT[flag];
  return {
    entity: "order",
    entityId: o.id,
    kind: `alert_${flag}`,
    audience: "business",
    to: salesInbox(),
    subject: `[${o.ref}] Needs a decision: ${a.subject}`,
    text: [a.line, "", lines({ Order: o.ref, Customer: o.name, "Order status": o.status, ...detail }), "", `Admin: ${site.url}/admin/orders/${o.id}`].join("\n"),
  };
}
