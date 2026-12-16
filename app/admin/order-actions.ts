"use server";

import { InvoiceError, issueInvoice } from "@/lib/documents/service";
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission, requireSession, stepUpFresh } from "@/lib/auth";
import { audit, getDb } from "@/lib/db";
import { site } from "@/config/site";
import { getSettings, saveSettings, settingsSchema } from "@/lib/settings";
import { formatCents, parseEuros, parseRates } from "@/lib/orders/pricing";
import { salesInbox } from "@/lib/mailer";
import { deliverOutbox, enqueueMail } from "@/lib/outbox";
import { formatIban } from "@/lib/format";
import { can, type Permission } from "@/lib/permissions";
import { log } from "@/lib/log";
import { ATTENTION, cancelOrder, confirmOrder, deliverOrder, markPaidByTransfer, OrderError, refundOrder, resolveAttention, shipOrder, type Attention } from "@/lib/orders/service";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const back = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params).toString()}`;

function explain(err: unknown): string {
  if (err instanceof OrderError) {
    if (err.code === "state") return `That step is not possible from the order's current state (${String(err.detail ?? "")}). Reload the page.`;
    if (err.code === "payment") return `Payment provider: ${String(err.detail ?? "not available")}. Nothing was booked; the order is flagged.`;
    if (err.code === "not_found") return "The order no longer exists.";
    if (err.code === "unavailable") return `Not possible: ${String(err.detail ?? "the units are no longer free")}.`;
    if (err.code === "invalid") return `Check the amount: ${JSON.stringify(err.detail)}.`;
  }
  if (err instanceof InvoiceError) {
    if (err.code === "not_ready") return "Enter the company's legal name, full address and VAT ID in Settings first: an invoice cannot be issued without them.";
    if (err.code === "state") return "An invoice can only be issued for a paid order.";
    return "The order no longer exists.";
  }
  log.error("admin order action failed", err);
  return "Something failed on the server; nothing was changed. Try again.";
}

const OP_PERMISSION: Record<string, Permission> = {
  confirm: "orders.manage",
  cancel: "orders.manage",
  paid: "payments.record",
  ship: "orders.fulfil",
  deliver: "orders.fulfil",
  refund: "payments.refund",
  resolve: "payments.refund",
  invoice: "payments.record",
};

export async function orderAction(fd: FormData) {
  const id = str(fd, "id");
  const op = str(fd, "op");
  const path = `/admin/orders/${id}`;
  const permission = OP_PERMISSION[op];
  if (!permission) redirect(back(path, { error: "Unknown action." }));
  const user = await requirePermission(permission);
  let msg = "Saved.";
  try {
    if (op === "confirm") {
      const shippingCents = parseEuros(str(fd, "shipping"));
      if (shippingCents == null) redirect(back(path, { error: "Enter the confirmed delivery price in euros (0 or more), for example 120 or 120,50." }));
      await confirmOrder(id, user.email, shippingCents, str(fd, "note").slice(0, 1000));
      msg = "Order confirmed. The customer has been sent the payment step.";
    } else if (op === "paid") {
      await markPaidByTransfer(id, user.email, str(fd, "reference").slice(0, 120));
      msg = "Payment recorded. The engine is marked sold.";
    } else if (op === "invoice") {
      const invoice = await issueInvoice(id, user.email);
      msg = `Invoice ${invoice.number} issued.`;
    } else if (op === "ship") {
      if (!str(fd, "carrier")) redirect(back(path, { error: "Enter the carrier." }));
      const url = str(fd, "trackingUrl");
      if (url && !/^https:\/\//.test(url)) redirect(back(path, { error: "A tracking link must start with https://" }));
      await shipOrder(id, user.email, str(fd, "carrier").slice(0, 80), str(fd, "tracking").slice(0, 80), url.slice(0, 400));
      msg = "Marked as shipped. The customer has the tracking details.";
    } else if (op === "deliver") {
      await deliverOrder(id, user.email);
      msg = "Marked as delivered. The customer has been thanked and invited to review the order.";
    } else if (op === "cancel") {
      await cancelOrder(id, user.email, str(fd, "reason").slice(0, 300));
      msg = "Order cancelled and the engine released.";
    } else if (op === "refund") {
      if (str(fd, "confirm") !== "REFUND") redirect(back(path, { error: "Type REFUND to confirm the refund." }));
      const raw = str(fd, "amount");
      const amountCents = raw === "" ? null : parseEuros(raw);
      if (raw !== "" && !(amountCents != null && amountCents > 0))
        redirect(back(path, { error: "Enter the refund amount in euros, or leave it empty to refund everything left." }));
      await refundOrder(id, user.email, {
        amountCents,
        restock: fd.get("restock") === "on",
        note: str(fd, "note").slice(0, 300),
        paymentId: str(fd, "payment") || undefined,
      });
      msg = amountCents == null ? "Refunded in full." : `Refunded ${formatCents(amountCents)}.`;
    } else if (op === "resolve") {
      const flag = str(fd, "flag") as Attention;
      const note = str(fd, "note").slice(0, 300);
      if (!(ATTENTION as readonly string[]).includes(flag)) redirect(back(path, { error: "Unknown flag." }));
      if (note.length < 5) redirect(back(path, { error: "Say how it was resolved (at least a few words)." }));
      await resolveAttention(id, user.email, flag, note);
      msg = "Flag cleared, with your note in the history.";
    }
  } catch (err) {
    unstable_rethrow(err);
    redirect(back(path, { error: explain(err) }));
  }
  revalidatePath("/", "layout");
  redirect(back(path, { saved: msg }));
}

const maskIban = (iban: string) => (iban ? `${formatIban(iban).slice(0, 4)} … ${iban.slice(-4)}` : "(none)");

/** Tells every owner and the sales inbox that the account customers pay into has changed. */
async function announceBankChange(actor: string, from: string, to: string) {
  const db = await getDb();
  const owners = (await db.query<{ email: string }>("select email from admin_users where role = 'owner' and disabled = false")).rows.map((r) => r.email);
  const recipients = [...new Set([...owners, salesInbox()].filter(Boolean))];
  const text = [
    `The bank account shown to customers for transfers was changed by ${actor} at ${new Date().toISOString()}.`,
    `Before: ${maskIban(from)}`,
    `After:  ${maskIban(to)}`,
    "",
    "Orders placed before the change keep the account they were given.",
    "If you did not expect this change, sign in, put the correct account back, and remove the account that made it.",
    `${site.url}/admin/settings`,
  ].join("\n");
  // Queued, so a mail provider hiccup cannot swallow the warning: it is retried until it is delivered.
  for (const to of recipients)
    await enqueueMail(db, { entity: "system", entityId: null, kind: "bank_changed", audience: "business", to, subject: `${site.name}: bank account for transfers changed`, text });
  await deliverOutbox();
}

export async function settingsAction(fd: FormData) {
  const section = str(fd, "section");
  const path = "/admin/settings";
  const session = await requireSession();
  const user = session.user;
  const needed: Permission = section === "bank" ? "settings.bank" : "settings.write";
  if (!can(user.role, needed)) redirect(`/admin?denied=${needed}`);

  if (section === "contact") {
    const v = { email: str(fd, "email"), phone: str(fd, "phone"), whatsapp: str(fd, "whatsapp"), hours: str(fd, "hours"), address: str(fd, "address") };
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) redirect(back(path, { error: "The contact email does not look like an email address." }));
    await saveSettings("contact", settingsSchema.shape.contact.parse(v), user.email);
  } else if (section === "company") {
    const v = Object.fromEntries(["legalName", "street", "postcode", "town", "country", "registerNumber", "vatId", "managingDirector"].map((k) => [k, str(fd, k)]));
    await saveSettings("company", settingsSchema.shape.company.parse(v), user.email);
  } else if (section === "bank") {
    // Where customers send money is the most valuable thing to change for a fraudster: owner only, with the
    // password re-entered in the last few minutes, every owner told, and old orders keep their account.
    if (!stepUpFresh(session)) redirect(back(path, { error: "Confirm your password first (below), then save the bank details again.", step: "bank" }));
    const iban = str(fd, "iban").replace(/\s+/g, "").toUpperCase();
    if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) redirect(back(path, { error: "The IBAN does not look right (country code, two digits, then the account)." }));
    const before = (await getSettings()).bank;
    const next = settingsSchema.shape.bank.parse({ holder: str(fd, "holder"), iban, bic: str(fd, "bic").toUpperCase(), bankName: str(fd, "bankName") });
    await saveSettings("bank", next, user.email);
    if (before.iban !== next.iban || before.holder !== next.holder) {
      await audit(user.email, "settings.bank.changed", "settings", "bank", { from: maskIban(before.iban), to: maskIban(next.iban), holderChanged: before.holder !== next.holder });
      await announceBankChange(user.email, before.iban, next.iban);
    }
  } else if (section === "ordering") {
    const { rates, errors } = parseRates(str(fd, "rates"));
    if (errors.length) redirect(back(path, { error: `These delivery price lines are not "CC = amount": ${errors.join(" · ")}` }));
    const unknown = Object.keys(rates).filter((c) => !site.countries.includes(c as (typeof site.countries)[number]));
    if (unknown.length) redirect(back(path, { error: `Not a country we ship to: ${unknown.join(", ")}` }));
    const vat = Number(str(fd, "shippingVatRate").replace(",", "."));
    const hold = Number(str(fd, "holdHours"));
    const home = (str(fd, "homeCountry") || "SK").toUpperCase();
    const parsed = settingsSchema.shape.ordering.safeParse({
      enabled: fd.get("enabled") === "on",
      confirmBeforePayment: fd.get("confirmBeforePayment") === "on",
      holdHours: hold,
      shippingVatRate: vat > 1 ? vat / 100 : vat,
      rates,
      homeCountry: home,
      foreignConsumerVat: str(fd, "foreignConsumerVat") === "confirm" ? "confirm" : "origin",
    });
    if (!parsed.success) redirect(back(path, { error: "Hold time must be 1–336 hours, the VAT rate between 0 and 99 %, and the home country a two-letter code." }));
    await saveSettings("ordering", parsed.data, user.email);
  } else if (section === "pricing") {
    // The sentences shown beside advertised amounts. Empty fields fall back to the translated defaults.
    const perLocale = (name: string) =>
      Object.fromEntries((["en", "de", "cs", "sk"] as const).map((l) => [l, str(fd, `${name}_${l}`).slice(0, name === "disclaimer" ? 600 : 300)]));
    const parsed = settingsSchema.shape.pricing.safeParse({ disclaimer: perLocale("disclaimer"), deliveryNote: perLocale("deliveryNote") });
    if (!parsed.success) redirect(back(path, { error: "The pricing texts could not be saved. Keep each under 600 characters." }));
    await saveSettings("pricing", parsed.data, user.email);
  } else {
    redirect(back(path, { error: "Unknown section." }));
  }
  await audit(user.email, `settings.${section}`, "settings", section);
  revalidatePath("/", "layout");
  redirect(back(path, { saved: section }));
}
