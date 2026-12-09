import { NextResponse } from "next/server";
import { getOrderForCustomer, orderPagePath } from "@/lib/orders/service";
import { setOrderCookies } from "@/lib/orders/access";
import { LOCALE_HEADER, localePath, toLocale } from "@/i18n/config";

export const dynamic = "force-dynamic";

/** What the order page shows a notice for; nothing else from the link survives the redirect. */
const KEEP = ["paid", "failed", "cancelled", "done", "error", "review"];

/**
 * First visit from the mailed link. proxy.ts sends `/orders/EM-…?t=secret` here. A secret that opens the
 * order is stored in the order's cookie; either way the browser is sent on to the address without it, so a
 * wrong link can neither see an order nor replace a cookie that works.
 */
export async function GET(req: Request, ctx: RouteContext<"/orders/[ref]/open">) {
  const { ref } = await ctx.params;
  const url = new URL(req.url);
  const token = url.searchParams.get("t") ?? "";
  const rest = new URLSearchParams();
  for (const k of KEEP) {
    const v = url.searchParams.get(k);
    if (v) rest.set(k, v.slice(0, 40));
  }
  // A relative Location: correct behind any proxy, whatever host name this server knows itself by.
  // In the language of the link that was followed (proxy.ts read it from the address).
  const locale = toLocale(req.headers.get(LOCALE_HEADER));
  const location = `${localePath(locale, orderPagePath(ref))}${rest.size ? `?${rest}` : ""}`;
  const res = new NextResponse(null, { status: 303, headers: { location } });
  if (await getOrderForCustomer(ref, token)) setOrderCookies(res, ref, token);
  return res;
}
