/**
 * Which listings can be bought directly. Only a unit that is published, in stock, not held by another
 * order, with a verified price and verified VAT treatment — and only while the business has switched
 * ordering on and at least one way to pay is configured. Everything else is quoted by hand.
 */
import "server-only";
import { cookies } from "next/headers";
import { getSettings, type Settings } from "@/lib/settings";
import { cardProvider } from "@/lib/payments";
import { verifiedPrice, isPublic } from "@/lib/inventory/rules";
import type { Engine, PublicEngine } from "@/lib/inventory/types";

export const CART_COOKIE = "em_cart";
export const CART_MAX = 10;

export type PaymentMethod = "card" | "bank_transfer";

export function paymentMethods(s: Settings): PaymentMethod[] {
  const out: PaymentMethod[] = [];
  if (cardProvider()) out.push("card");
  if (s.bank.iban.trim()) out.push("bank_transfer");
  return out;
}

export type Unorderable = "ordering_off" | "no_payment" | "not_available" | "no_price" | "not_public";

/** The public view of a listing (what pages have). */
export function orderableNow(e: PublicEngine, s: Settings): Unorderable | null {
  if (!s.ordering.enabled) return "ordering_off";
  if (paymentMethods(s).length === 0) return "no_payment";
  if (e.stockStatus !== "available" || e.reservedUntil) return "not_available";
  if (!e.price || !e.price.vatShown || e.price.vatIncluded == null || e.price.vatRate == null) return "no_price";
  return null;
}

/** The full record (what the order service has). The same rule, checked again at the moment of ordering. */
export function orderableRecord(e: Engine, s: Settings): Unorderable | null {
  if (!s.ordering.enabled) return "ordering_off";
  if (paymentMethods(s).length === 0) return "no_payment";
  if (!isPublic(e)) return "not_public";
  if (e.stockStatus !== "available") return "not_available";
  const p = verifiedPrice(e);
  if (!p || !p.vatShown || p.vatIncluded == null || p.vatRate == null) return "no_price";
  return null;
}

export async function readCartIds(): Promise<string[]> {
  const raw = (await cookies()).get(CART_COOKIE)?.value ?? "";
  return parseCart(raw);
}

export const parseCart = (raw: string) =>
  [...new Set(decodeURIComponent(raw).split(",").map((s) => s.trim()))].filter((id) => /^em-\d{4,}$/.test(id)).slice(0, CART_MAX);

export async function orderability(e: PublicEngine): Promise<{ ok: boolean; reason: Unorderable | null; inCart: boolean }> {
  const s = await getSettings();
  const reason = orderableNow(e, s);
  const inCart = (await readCartIds()).includes(e.id);
  return { ok: reason === null, reason, inCart };
}
