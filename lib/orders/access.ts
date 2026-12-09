import "server-only";
import { cookies } from "next/headers";
import { localePath, locales } from "@/i18n/config";
import { secureCookies } from "@/lib/env";
import { orderPagePath } from "@/lib/orders/service";

/**
 * How a buyer's browser proves it may see an order. The secret from the mailed link is kept in a cookie that
 * scripts cannot read (HttpOnly), that the browser sends only to that one order's addresses (Path), and never
 * with a request another site started (SameSite=Lax). The same name is used for every order; the path keeps
 * them apart.
 */
export const ORDER_COOKIE = "em_order";
const ORDER_COOKIE_DAYS = 30;

/**
 * Gives a response the order's cookies: one per language, because the order page lives at /orders/<ref>,
 * /sk/orders/<ref>, … and a cookie's path names one of them. With all of them set, a buyer can switch
 * language on their order page and still be let in.
 *
 * Written as separate Set-Cookie headers: the cookie helper of the response keeps one cookie per name, and
 * these share theirs.
 */
export function setOrderCookies(res: Response, ref: string, token: string) {
  for (const locale of locales) {
    const parts = [
      `${ORDER_COOKIE}=${encodeURIComponent(token)}`,
      `Path=${localePath(locale, orderPagePath(ref))}`,
      `Max-Age=${ORDER_COOKIE_DAYS * 86400}`,
      "HttpOnly",
      "SameSite=Lax",
    ];
    if (secureCookies()) parts.push("Secure");
    res.headers.append("Set-Cookie", parts.join("; "));
  }
}

/** The secret the browser sent for the order whose page or action is being requested. */
export const orderToken = async () => (await cookies()).get(ORDER_COOKIE)?.value ?? "";
