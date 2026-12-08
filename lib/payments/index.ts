import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sandboxAllowed, sessionSecret, stripeAllowed } from "@/lib/env";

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
  /** When the provider's page must stop taking money (Stripe accepts 30 minutes to 24 hours ahead). */
  expiresAt: Date;
}

/** What the provider says about a checkout page now: used to reconcile payments whose webhook never came. */
export interface CheckoutState {
  state: "open" | "paid" | "expired" | "unpaid_complete";
  intentRef: string | null;
  amountCents: number | null;
  currency: string | null;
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
  verify(headers: Headers, raw: string): PaymentEvent | null | "invalid";
  /** Idempotent on `key`: asking twice with the same key refunds once. */
  refund(intentRef: string, amountCents: number, key: string): Promise<{ id: string }>;
  /** Closes a checkout page so it can no longer take a payment. Resolves false if it was already completed. */
  expireCheckout(providerRef: string): Promise<boolean>;
  checkoutState(providerRef: string): Promise<CheckoutState | null>;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const STRIPE = "https://api.stripe.com/v1";

function form(data: Record<string, string | number>) {
  return new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])).toString();
}

async function stripeCall<T>(path: string, data: Record<string, string | number> | null, idempotencyKey?: string): Promise<T> {
  const res = await fetch(`${STRIPE}${path}`, {
    method: data ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: data ? form(data) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new StripeError(res.status, `Stripe ${path.split("/").slice(0, 3).join("/")} answered ${res.status}: ${body.error?.message ?? "no message"}`);
  return body;
}

class StripeError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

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
        expires_at: Math.floor(r.expiresAt.getTime() / 1000),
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
      data: {
        object: { id: string; payment_status?: string; payment_intent?: string | null; amount_total?: number; currency?: string; amount_refunded?: number; amount?: number };
      };
    };
    const o = ev.data.object;
    const base = { eventId: ev.id, providerRef: o.id, intentRef: o.payment_intent ?? null, amountCents: o.amount_total ?? null, currency: o.currency?.toUpperCase() ?? null };
    switch (ev.type) {
      case "checkout.session.completed":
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
  async refund(intentRef, amountCents, key) {
    const r = await stripeCall<{ id: string }>("/refunds", { payment_intent: intentRef, amount: amountCents }, `refund-${key}`);
    return { id: r.id };
  },
  async expireCheckout(providerRef) {
    try {
      await stripeCall(`/checkout/sessions/${encodeURIComponent(providerRef)}/expire`, {});
      return true;
    } catch (err) {
      // Stripe refuses to expire a session that is already complete or expired.
      if (err instanceof StripeError && err.status === 400) return false;
      throw err;
    }
  },
  async checkoutState(providerRef) {
    const s = await stripeCall<{ status: string; payment_status: string; payment_intent: string | null; amount_total: number | null; currency: string | null }>(
      `/checkout/sessions/${encodeURIComponent(providerRef)}`,
      null,
    );
    const base = { intentRef: s.payment_intent ?? null, amountCents: s.amount_total ?? null, currency: s.currency?.toUpperCase() ?? null };
    if (s.status === "complete") return { ...base, state: s.payment_status === "paid" ? "paid" : "unpaid_complete" };
    if (s.status === "expired") return { ...base, state: "expired" };
    return { ...base, state: "open" };
  },
};

export const sandboxSecret = () => process.env.PAYMENTS_SANDBOX_SECRET || sessionSecret();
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
  async refund(_intent, _amount, key) {
    if (process.env.PAYMENTS_SANDBOX_FAIL_REFUNDS === "true") throw new Error("sandbox: refund declined");
    return { id: `sbx_re_${key.replace(/-/g, "").slice(0, 12)}` };
  },
  async expireCheckout() {
    return true;
  },
  async checkoutState() {
    return null;
  },
};

/** The provider new card payments go to. The sandbox is never offered in production. */
export function cardProvider(): Provider | null {
  if (stripeAllowed()) return stripe;
  if (sandboxAllowed()) return sandbox;
  return null;
}

/** The provider an existing payment belongs to (webhooks, refunds, reconciliation). */
export function providerByName(name: string): Provider | null {
  if (name === "stripe" && process.env.STRIPE_SECRET_KEY && stripeAllowed()) return stripe;
  if (name === "sandbox" && sandboxAllowed()) return sandbox;
  return null;
}

export const isSandbox = () => cardProvider()?.name === "sandbox";
