"use server";

/**
 * Admin actions for orders and settings. Each one checks the session first (an action is a public
 * endpoint), validates its input, and leaves an audit entry (lib/orders/service.ts records every order
 * transition; settings changes are audited here).
 */
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/db";
import { site } from "@/config/site";
import { saveSettings, settingsSchema } from "@/lib/settings";
import { parseRates } from "@/lib/orders/pricing";
import { cancelOrder, confirmOrder, deliverOrder, markPaidByTransfer, OrderError, refundOrder, shipOrder } from "@/lib/orders/service";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const back = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params).toString()}`;

function explain(err: unknown): string {
  if (err instanceof OrderError) {
    if (err.code === "state") return `That step is not possible from the order's current status (${String(err.detail ?? "")}). Reload the page.`;
    if (err.code === "payment") return `Payment provider: ${String(err.detail ?? "not available")}.`;
    if (err.code === "not_found") return "The order no longer exists.";
  }
  console.error("[admin/orders]", err);
  return "Something failed on the server; nothing was changed. Try again.";
}

export async function orderAction(fd: FormData) {
  const user = await requireAdmin();
  const id = str(fd, "id");
  const op = str(fd, "op");
  const path = `/admin/orders/${id}`;
  let msg = "Saved.";
  try {
    if (op === "confirm") {
      const amount = Number(str(fd, "shipping").replace(",", "."));
      if (!Number.isFinite(amount) || amount < 0) redirect(back(path, { error: "Enter the confirmed delivery price in euros (0 or more)." }));
      await confirmOrder(id, user.email, amount, str(fd, "note").slice(0, 1000));
      msg = "Order confirmed. The customer has been sent the payment step.";
    } else if (op === "paid") {
      await markPaidByTransfer(id, user.email, str(fd, "reference").slice(0, 120));
      msg = "Payment recorded. The engine is marked sold.";
    } else if (op === "ship") {
      if (!str(fd, "carrier")) redirect(back(path, { error: "Enter the carrier." }));
      const url = str(fd, "trackingUrl");
      if (url && !/^https:\/\//.test(url)) redirect(back(path, { error: "A tracking link must start with https://" }));
      await shipOrder(id, user.email, str(fd, "carrier").slice(0, 80), str(fd, "tracking").slice(0, 80), url.slice(0, 400));
      msg = "Marked as shipped. The customer has the tracking details.";
    } else if (op === "deliver") {
      await deliverOrder(id, user.email);
      msg = "Marked as delivered.";
    } else if (op === "cancel") {
      await cancelOrder(id, user.email, str(fd, "reason").slice(0, 300));
      msg = "Order cancelled and the engine released.";
    } else if (op === "refund") {
      if (str(fd, "confirm") !== "REFUND") redirect(back(path, { error: "Type REFUND to confirm the refund." }));
      await refundOrder(id, user.email, fd.get("restock") === "on", str(fd, "note").slice(0, 300));
      msg = "Refunded.";
    } else {
      redirect(back(path, { error: "Unknown action." }));
    }
  } catch (err) {
    unstable_rethrow(err);
    redirect(back(path, { error: explain(err) }));
  }
  revalidatePath("/", "layout");
  redirect(back(path, { saved: msg }));
}

export async function settingsAction(fd: FormData) {
  const user = await requireAdmin();
  const section = str(fd, "section");
  const path = "/admin/settings";
  if (section === "contact") {
    const v = { email: str(fd, "email"), phone: str(fd, "phone"), whatsapp: str(fd, "whatsapp"), hours: str(fd, "hours"), address: str(fd, "address") };
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) redirect(back(path, { error: "The contact email does not look like an email address." }));
    await saveSettings("contact", settingsSchema.shape.contact.parse(v), user.email);
  } else if (section === "company") {
    const v = Object.fromEntries(["legalName", "street", "postcode", "town", "country", "registerNumber", "vatId", "managingDirector"].map((k) => [k, str(fd, k)]));
    await saveSettings("company", settingsSchema.shape.company.parse(v), user.email);
  } else if (section === "bank") {
    const iban = str(fd, "iban").replace(/\s+/g, "").toUpperCase();
    if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) redirect(back(path, { error: "The IBAN does not look right (country code, two digits, then the account)." }));
    await saveSettings("bank", settingsSchema.shape.bank.parse({ holder: str(fd, "holder"), iban, bic: str(fd, "bic").toUpperCase(), bankName: str(fd, "bankName") }), user.email);
  } else if (section === "ordering") {
    const { rates, errors } = parseRates(str(fd, "rates"));
    if (errors.length) redirect(back(path, { error: `These delivery price lines are not "CC = amount": ${errors.join(" · ")}` }));
    const unknown = Object.keys(rates).filter((c) => !site.countries.includes(c as (typeof site.countries)[number]));
    if (unknown.length) redirect(back(path, { error: `Not a country we ship to: ${unknown.join(", ")}` }));
    const vat = Number(str(fd, "shippingVatRate").replace(",", "."));
    const hold = Number(str(fd, "holdHours"));
    const parsed = settingsSchema.shape.ordering.safeParse({
      enabled: fd.get("enabled") === "on",
      confirmBeforePayment: fd.get("confirmBeforePayment") === "on",
      holdHours: hold,
      shippingVatRate: vat > 1 ? vat / 100 : vat,
      rates,
    });
    if (!parsed.success) redirect(back(path, { error: "Hold time must be 1–336 hours and the VAT rate between 0 and 99 %." }));
    await saveSettings("ordering", parsed.data, user.email);
  } else {
    redirect(back(path, { error: "Unknown section." }));
  }
  await audit(user.email, `settings.${section}`, "settings", section);
  revalidatePath("/", "layout");
  redirect(back(path, { saved: section }));
}
