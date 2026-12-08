import "server-only";
import { site } from "@/config/site";
import { getDb } from "@/lib/db";
import { formatDateTime, formatEur, formatIban } from "@/lib/format";
import { lines, salesInbox, sendMail } from "@/lib/mailer";
import { getSettings } from "@/lib/settings";
import { bankFor, customerLink, type FullOrder } from "./service";

export type OrderMail = "placed" | "confirmed" | "paid" | "shipped" | "delivered" | "cancelled" | "expired" | "refunded";

const money = (v: number | null) => (v == null ? "to be confirmed" : formatEur(v));

function summary(o: FullOrder) {
  return [
    ...o.items.map((i) => `  ${i.title} (${i.sku})  ${formatEur(i.unit_gross)}`),
    `  Delivery to ${o.ship_country}  ${money(o.shipping_gross)}`,
    `  Total incl. VAT  ${money(o.total_gross)}`,
  ].join("\n");
}

export async function notify(kind: OrderMail, o: FullOrder, note = "", extra: { amountEur?: number } = {}) {
  const s = await getSettings();
  const link = customerLink(o);
  // The account given when the order was placed or confirmed, never one changed later.
  const account = o.payment_method === "bank_transfer" && o.total_gross != null ? await bankFor(o) : null;
  const bank = account
    ? lines({ "Account holder": account.holder, IBAN: formatIban(account.iban), BIC: account.bic, Bank: account.bankName, Amount: formatEur(o.total_gross!), Reference: o.ref })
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
    paid: { subject: `Payment received for ${o.ref}`, body: [`We have received ${money(o.total_gross)} for order ${o.ref}. We now prepare it for dispatch and write again with tracking.`, `Your order page: ${link}`] },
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
      body: [
        `We have refunded ${money(extra.amountEur ?? o.refunded_total ?? o.total_gross)} for order ${o.ref}. Card refunds usually show within 5–10 working days.`,
        note,
      ],
    },
  };

  const c = customer[kind];
  const customerOutcome = await sendMail({
    to: o.email,
    replyTo: s.contact.email || undefined,
    subject: `${site.name}: ${c.subject}`,
    text: [`Hello ${o.name},`, "", ...c.body.filter(Boolean).flatMap((b) => [b, ""]), `${site.name} · ${site.url}`].join("\n"),
  });
  const salesOutcome = await sendMail({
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
  });
  const db = await getDb();
  await db.query("insert into order_events (order_id, actor, type, data) values ($1, 'system', $2, $3)", [
    o.id,
    `mail_${kind}`,
    JSON.stringify({ customer: customerOutcome, sales: salesOutcome }),
  ]);
}
