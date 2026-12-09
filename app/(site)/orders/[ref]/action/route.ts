import { LOCALE_HEADER, localePath, toLocale } from "@/i18n/config";
import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/api";
import { readFields } from "@/lib/net";
import { cancelOrder, getOrderForCustomer, OrderError, orderPagePath, startPayment } from "@/lib/orders/service";
import { orderToken } from "@/lib/orders/access";
import { ReviewError, submitReview, withdrawReview } from "@/lib/reviews/service";
import { reviewSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * What a buyer can do from their order page: pay, cancel, review. The order's secret comes from its cookie,
 * which the browser sends only to this order's addresses and never with a request started by another site.
 */
export async function POST(req: Request, ctx: RouteContext<"/orders/[ref]/action">) {
  if (!sameOrigin(req, { cookieBound: true })) return NextResponse.json({ error: "origin" }, { status: 403 });
  const { ref } = await ctx.params;
  const fields = await readFields(req, 16 * 1024).catch(() => null);
  if (!fields) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const fd = { get: (k: string) => (typeof fields[k] === "string" ? (fields[k] as string) : null), entries: () => Object.entries(fields) };
  const action = String(fd.get("action") ?? "");
  const o = await getOrderForCustomer(ref, await orderToken());
  if (!o) return NextResponse.json({ error: "not found" }, { status: 404 });
  // Back to the order page in the language the buyer is reading it in.
  const page = new URL(localePath(toLocale(req.headers.get(LOCALE_HEADER)), orderPagePath(o.ref)), req.url);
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
    if (action === "review") {
      page.hash = "review";
      const parsed = reviewSchema.safeParse(Object.fromEntries(fd.entries()));
      if (!parsed.success) {
        page.searchParams.set("review", "invalid");
        return NextResponse.redirect(page, 303);
      }
      await submitReview(o, parsed.data);
      page.searchParams.set("review", "sent");
      return NextResponse.redirect(page, 303);
    }
    if (action === "withdraw-review") {
      page.hash = "review";
      await withdrawReview(o);
      page.searchParams.set("review", "withdrawn");
      return NextResponse.redirect(page, 303);
    }
    return NextResponse.json({ error: "action" }, { status: 400 });
  } catch (err) {
    if (err instanceof ReviewError) {
      page.searchParams.set("review", err.code);
      return NextResponse.redirect(page, 303);
    }
    if (err instanceof OrderError) {
      page.searchParams.set("error", err.code);
      return NextResponse.redirect(page, 303);
    }
    throw err;
  }
}
