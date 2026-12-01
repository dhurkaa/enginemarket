import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/api";
import { cancelOrder, customerPath, getOrderForCustomer, OrderError, startPayment } from "@/lib/orders/service";

export const dynamic = "force-dynamic";

/**
 * POST /api/orders/EM-XXXXXXXX — the buyer's actions from their private order page (plain form posts):
 *   action=pay     open the hosted card checkout for the order's current total
 *   action=cancel  cancel an order that is not paid yet, releasing the engine
 * The private token from the order link authorises both.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[ref]">) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "origin" }, { status: 403 });
  const { ref } = await ctx.params;
  const fd = await req.formData();
  const token = String(fd.get("t") ?? "");
  const action = String(fd.get("action") ?? "");
  const o = await getOrderForCustomer(ref, token);
  if (!o) return NextResponse.json({ error: "not found" }, { status: 404 });
  const page = new URL(customerPath(o), req.url);
  try {
    if (action === "pay") {
      const url = await startPayment(o, new URL(req.url).origin);
      return NextResponse.redirect(new URL(url, req.url), 303);
    }
    if (action === "cancel") {
      await cancelOrder(o.id, "customer", String(fd.get("reason") ?? "").slice(0, 300));
      page.searchParams.set("done", "cancelled");
      return NextResponse.redirect(page, 303);
    }
    return NextResponse.json({ error: "action" }, { status: 400 });
  } catch (err) {
    if (err instanceof OrderError) {
      page.searchParams.set("error", err.code);
      return NextResponse.redirect(page, 303);
    }
    throw err;
  }
}
