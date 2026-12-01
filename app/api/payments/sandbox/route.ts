import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getDb } from "@/lib/db";
import { isSandbox, signSandbox } from "@/lib/payments";
import { processWebhook } from "@/lib/payments/webhook";
import { customerPath } from "@/lib/orders/service";
import { toCents } from "@/lib/orders/pricing";

export const dynamic = "force-dynamic";

/**
 * POST /api/payments/sandbox — the test checkout page's buttons (PAYMENTS_SANDBOX=true only). It builds the
 * notification a real provider would send, signs it, and passes it through the same verification and
 * handling as /api/payments/webhook/*, then returns the buyer to their order page.
 */
export async function POST(req: Request) {
  if (!isSandbox()) return NextResponse.json({ error: "sandbox disabled" }, { status: 404 });
  const fd = await req.formData();
  const ref = String(fd.get("ref") ?? "");
  const outcome = String(fd.get("outcome") ?? "");
  if (!/^sbx_[0-9a-f]+$/.test(ref) || !["succeeded", "failed", "cancel"].includes(outcome)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  const db = await getDb();
  const p = (
    await db.query<{ amount: number; order_id: string; ref: string; token_enc: string }>(
      "select p.amount::float8 as amount, p.order_id, o.ref, o.token_enc from payments p join orders o on o.id = p.order_id where p.provider = 'sandbox' and p.provider_ref = $1",
      [ref],
    )
  ).rows[0];
  if (!p) return NextResponse.json({ error: "unknown session" }, { status: 404 });

  const back = new URL(customerPath({ ref: p.ref, token_enc: p.token_enc }), req.url);
  if (outcome === "cancel") {
    back.searchParams.set("cancelled", "1");
    return NextResponse.redirect(back, 303);
  }
  const raw = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    outcome: outcome === "succeeded" ? "succeeded" : "failed",
    ref,
    intent: `sbx_pi_${ref.slice(4)}`,
    amount: toCents(p.amount),
    currency: "EUR",
  });
  const headers = new Headers({ "x-sandbox-signature": signSandbox(raw) });
  const r = await processWebhook("sandbox", headers, raw);
  if (r.status !== 200) return NextResponse.json(r.body, { status: r.status });
  back.searchParams.set(outcome === "succeeded" ? "paid" : "failed", "1");
  return NextResponse.redirect(back, 303);
}
