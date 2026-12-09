import "server-only";
import { cookies } from "next/headers";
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

export const orderCookie = (ref: string, token: string) => ({
  name: ORDER_COOKIE,
  value: token,
  httpOnly: true,
  secure: secureCookies(),
  sameSite: "lax" as const,
  path: orderPagePath(ref),
  maxAge: ORDER_COOKIE_DAYS * 86400,
});

/** The secret the browser sent for the order whose page or action is being requested. */
export const orderToken = async () => (await cookies()).get(ORDER_COOKIE)?.value ?? "";
