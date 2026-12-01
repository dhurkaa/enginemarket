/**
 * Card payments through a hosted checkout: the card is typed on the provider's page, never on ours, and
 * nothing about it is stored here. The amount always comes from the order in the database.
 *
 * Providers
 *   stripe   STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET. Stripe accepts Slovak merchants; the account, its
 *            activation and the webhook endpoint (/api/payments/webhook/stripe) are set up by the business.
 *   sandbox  PAYMENTS_SANDBOX=true. A local stand-in for development and the automated tests: a test page
 *            in place of the provider, and webhooks signed and verified exactly like real ones. No money moves,
 *            and every page that uses it says so. Never enable it on the live site.
 *
 * Bank transfer needs no provider: it is offered when the IBAN is filled in under /admin/settings, and
 * the team marks the payment received by hand.
 */
import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export type CardProvider = "stripe" | "sandbox";

export interface CheckoutRequest {
  paymentId: string;
  ref: string;
  amountCents: number;
  currency: "EUR";
  email: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
}

export interface PaymentEvent {
  eventId: string;
  outcome: "succeeded" | "failed" | "expired" | "refunded";
  providerRef: string | null;
  intentRef: string | null;
  amountCents: number | null;
  currency: string | null;
}

export interface Provider {
  name: CardProvider;
  createCheckout(r: CheckoutRequest): Promise<{ providerRef: string; url: string }>;
  /** The event from a webhook body, `null` for an event we do not act on, "invalid" for a bad signature. */
  verify(headers: Headers, raw: string): PaymentEvent | null | "invalid";
  refund(intentRef: string, amountCents: number): Promise<{ id: string }>;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/* --------------------------------------------------------------------------------------- stripe */

const STRIPE = "https://api.stripe.com/v1";

function form(data: Record<string, string | number>) {
  return new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])).toString();
}

async function stripeCall<T>(path: string, data: Record<string, string | number>, idempotencyKey?: string): Promise<T> {
  const res = await fetch(`${STRIPE}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: form(data),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe ${path} answered ${res.status}: ${body.error?.message ?? "no message"}`);
  return body;
}

/** Stripe-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "t.body">; five minutes of tolerance. */
export function verifyStripeSignature(header: string | null, raw: string, secret: string, now = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return header
    .split(",")
    .filter((p) => p.startsWith("v1="))
    .some((p) => safeEqual(p.slice(3), expected));
}

const stripe: Provider = {
  name: "stripe",
  async createCheckout(r) {
    const s = await stripeCall<{ id: string; url: string }>(
      "/checkout/sessions",
      {
        mode: "payment",
        "line_items[0][price_data][currency]": "eur",
        "line_items[0][price_data][unit_amount]": r.amountCents,
        "line_items[0][price_data][product_data][name]": r.description,
        "line_items[0][quantity]": 1,
        customer_email: r.email,
        client_reference_id: r.ref,
        "metadata[order_ref]": r.ref,
        "metadata[payment_id]": r.paymentId,
        "payment_intent_data[metadata][order_ref]": r.ref,
        success_url: r.successUrl,
        cancel_url: r.cancelUrl,
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
      },
      r.paymentId,
    );
    return { providerRef: s.id, url: s.url };
  },
  verify(headers, raw) {
    if (!verifyStripeSignature(headers.get("stripe-signature"), raw, process.env.STRIPE_WEBHOOK_SECRET ?? "")) return "invalid";
    const ev = JSON.parse(raw) as {
      id: string;
      type: string;
      data: { object: { id: string; payment_status?: string; payment_intent?: string | null; amount_total?: number; currency?: string; amount_refunded?: number; amount?: number } };
    };
    const o = ev.data.object;
    const base = { eventId: ev.id, providerRef: o.id, intentRef: o.payment_intent ?? null, amountCents: o.amount_total ?? null, currency: o.currency?.toUpperCase() ?? null };
    switch (ev.type) {
      case "checkout.session.completed":
        // card payments are paid on completion; delayed methods report later through async events
        return o.payment_status === "paid" ? { ...base, outcome: "succeeded" } : null;
      case "checkout.session.async_payment_succeeded":
        return { ...base, outcome: "succeeded" };
      case "checkout.session.async_payment_failed":
        return { ...base, outcome: "failed" };
      case "checkout.session.expired":
        return { ...base, outcome: "expired" };
      case "charge.refunded":
        return { ...base, providerRef: null, intentRef: o.payment_intent ?? null, amountCents: o.amount_refunded ?? null, outcome: "refunded" };
      default:
        return null;
    }
  },
  async refund(intentRef, amountCents) {
    const r = await stripeCall<{ id: string }>("/refunds", { payment_intent: intentRef, amount: amountCents });
    return { id: r.id };
  },
};

/* -------------------------------------------------------------------------------------- sandbox */

export const sandboxSecret = () => process.env.PAYMENTS_SANDBOX_SECRET ?? process.env.SESSION_SECRET ?? "engine-market-sandbox";
export const signSandbox = (raw: string) => createHmac("sha256", sandboxSecret()).update(raw).digest("hex");

const sandbox: Provider = {
  name: "sandbox",
  async createCheckout() {
    const providerRef = `sbx_${randomBytes(9).toString("hex")}`;
    return { providerRef, url: `/pay/sandbox/${providerRef}` };
  },
  verify(headers, raw) {
    const sig = headers.get("x-sandbox-signature") ?? "";
    if (!safeEqual(sig, signSandbox(raw))) return "invalid";
    const ev = JSON.parse(raw) as { id: string; outcome: PaymentEvent["outcome"]; ref: string; intent: string; amount: number; currency: string };
    return { eventId: ev.id, outcome: ev.outcome, providerRef: ev.ref, intentRef: ev.intent, amountCents: ev.amount, currency: ev.currency };
  },
  async refund() {
    return { id: `sbx_re_${randomBytes(6).toString("hex")}` };
  },
};

/** The card provider in use: Stripe when its keys are set, otherwise the sandbox when enabled, otherwise none. */
export function cardProvider(): Provider | null {
  if (process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET) return stripe;
  if (process.env.PAYMENTS_SANDBOX === "true") return sandbox;
  return null;
}

export function providerByName(name: string): Provider | null {
  if (name === "stripe" && process.env.STRIPE_SECRET_KEY) return stripe;
  if (name === "sandbox" && process.env.PAYMENTS_SANDBOX === "true") return sandbox;
  return null;
}

export const isSandbox = () => cardProvider()?.name === "sandbox";
