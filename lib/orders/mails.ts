import "server-only";
import { site } from "@/config/site";
import { formatDateTime, formatIban } from "@/lib/format";
import { lines, salesInbox } from "@/lib/mailer";
import type { QueuedMail } from "@/lib/outbox";
import type { Settings } from "@/lib/settings";
import { formatCents } from "./pricing";
import type { Attention, BankSnapshot, FullOrder } from "./service";

// What each order mail says. Pure: given the order as it now stands, it returns the mails to queue. The
// order service queues them in the same transaction as the change (lib/outbox.ts).

export type OrderMail = "placed" | "confirmed" | "paid" | "shipped" | "delivered" | "cancelled" | "expired" | "refunded";

const money = (cents: number | null) => (cents == null ? "to be confirmed" : formatCents(cents));

function summary(o: FullOrder) {
  return [
    ...o.items.map((i) => `  ${i.title} (${i.sku})  ${formatCents(i.unit_gross_cents)}`),
    `  Delivery to ${o.ship_country}  ${money(o.shipping_gross_cents)}`,
    `  Total incl. VAT  ${money(o.total_gross_cents)}`,
  ].join("\n");
}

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

export function orderMails(kind: OrderMail, o: FullOrder, ctx: MailContext): QueuedMail[] {
  const { link, note = "" } = ctx;
  const bank =
    o.payment_method === "bank_transfer" && o.total_gross_cents != null && ctx.bank
      ? lines({
          "Account holder": ctx.bank.holder,
          IBAN: formatIban(ctx.bank.iban),
          BIC: ctx.bank.bic,
          Bank: ctx.bank.bankName,
          Amount: formatCents(o.total_gross_cents),
          Reference: o.ref,
        })
      : "";
  const pay =
    o.status === "awaiting_payment"
      ? o.payment_method === "card"
        ? `Pay securely by card from your order page:\n${link}`
        : `Please pay by bank transfer, quoting the reference exactly:\n${bank}`
      : "";

  const customer: Record<OrderMail, { subject: string; body: string[] }> = {
    placed: {
      subject: `Your order ${o.ref}`,
      body: [
        `Thank you, ${o.name}. We have your order ${o.ref} and the engine is held for you${o.expires_at ? ` until ${formatDateTime(o.expires_at)}` : ""}.`,
        summary(o),
        o.status === "pending_confirmation"
          ? "Before anything is charged we confirm the fit for your vehicle and the delivery price. You will hear from us by email; nothing is due until then."
          : pay,
        `Your order page: ${link}`,
      ],
    },
    confirmed: {
      subject: `Order ${o.ref} confirmed: ready for payment`,
      body: [`We have confirmed your order ${o.ref}.`, note, summary(o), pay, `Your order page: ${link}`],
    },
    paid: {
      subject: `Payment received for ${o.ref}`,
      body: [`We have received ${money(o.total_gross_cents)} for order ${o.ref}. We now prepare it for dispatch and write again with tracking.`, `Your order page: ${link}`],
    },
    shipped: {
      subject: `Order ${o.ref} is on its way`,
      body: [
        `Your order ${o.ref} has been handed to ${o.carrier ?? "the carrier"}.`,
        lines({ "Tracking number": o.tracking_number, Tracking: o.tracking_url }),
        "Please inspect the package on delivery and note any damage on the delivery note before you sign.",
        `Your order page: ${link}`,
      ],
    },
    delivered: {
      subject: `Order ${o.ref} delivered: how did it go?`,
      body: [
        `Our records show order ${o.ref} as delivered. Thank you for buying from ${site.name}.`,
        "If anything is not right with the engine or the delivery, reply to this mail and we will sort it out.",
        `If you have a minute, tell other buyers how it went. Reviews can only be written from this private link, so every review on our site comes from a real, delivered order. We publish good and bad ones alike:
${link}#review`,
      ],
    },
    cancelled: { subject: `Order ${o.ref} cancelled`, body: [`Order ${o.ref} has been cancelled and nothing will be charged.`, note] },
    expired: {
      subject: `Order ${o.ref} has expired`,
      body: [`The hold on order ${o.ref} has run out before payment, so the engine has been released. Reply to this mail if you still want it.`],
    },
    refunded: {
      subject: `Refund for ${o.ref}`,
      body: [`We have refunded ${money(ctx.refundCents ?? o.refunded_total_cents)} for order ${o.ref}. Card refunds usually show within 5–10 working days.`, note],
    },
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
      text: [`Hello ${o.name},`, "", ...c.body.filter(Boolean).flatMap((b) => [b, ""]), `${site.name} · ${site.url}`].join("\n"),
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
        summary(o),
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
