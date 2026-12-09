import { localePath, toLocale } from "@/i18n/config";
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getDb } from "@/lib/db";
import { isSandbox, signSandbox } from "@/lib/payments";
import { processWebhook } from "@/lib/payments/webhook";
import { orderPagePath } from "@/lib/orders/service";
import { sameOrigin } from "@/lib/api";
import { readFields } from "@/lib/net";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isSandbox()) return NextResponse.json({ error: "sandbox disabled" }, { status: 404 });
  if (!sameOrigin(req)) return NextResponse.json({ error: "origin" }, { status: 403 });
  const fd = await readFields(req, 4 * 1024).catch(() => ({}) as Record<string, unknown>);
  const ref = String(fd.ref ?? "");
  const outcome = String(fd.outcome ?? "");
  if (!/^sbx_[0-9a-f]+$/.test(ref) || !["succeeded", "failed", "cancel"].includes(outcome)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  const db = await getDb();
  const p = (
    await db.query<{ amount_cents: number; order_id: string; ref: string; locale: string }>(
      "select p.amount_cents, p.order_id, o.ref, o.locale from payments p join orders o on o.id = p.order_id where p.provider = 'sandbox' and p.provider_ref = $1",
      [ref],
    )
  ).rows[0];
  if (!p) return NextResponse.json({ error: "unknown session" }, { status: 404 });

  const back = new URL(localePath(toLocale(p.locale), orderPagePath(p.ref)), req.url);
  if (outcome === "cancel") {
    back.searchParams.set("cancelled", "1");
    return NextResponse.redirect(back, 303);
  }
  const raw = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    outcome: outcome === "succeeded" ? "succeeded" : "failed",
    ref,
    intent: `sbx_pi_${ref.slice(4)}`,
    amount: p.amount_cents,
    currency: "EUR",
  });
  const headers = new Headers({ "x-sandbox-signature": signSandbox(raw) });
  const r = await processWebhook("sandbox", headers, raw);
  if (r.status !== 200) return NextResponse.json(r.body, { status: r.status });
  back.searchParams.set(outcome === "succeeded" ? "paid" : "failed", "1");
  return NextResponse.redirect(back, 303);
}
