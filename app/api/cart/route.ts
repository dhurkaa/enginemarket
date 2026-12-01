import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { sameOrigin } from "@/lib/api";
import { getPublicEngineById } from "@/lib/inventory/repo";
import { getSettings } from "@/lib/settings";
import { CART_COOKIE, CART_MAX, orderableNow, parseCart } from "@/lib/orders/eligibility";

export const dynamic = "force-dynamic";

/**
 * POST /api/cart — add or remove one unit. Works as a plain form post (redirects to /cart) and as JSON.
 * Only a listing that can be ordered right now goes in. The cookie holds engine ids only, nothing personal.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "origin" }, { status: 403 });
  const isJson = (req.headers.get("content-type") ?? "").includes("application/json");
  const body = isJson ? ((await req.json().catch(() => ({}))) as Record<string, string>) : Object.fromEntries((await req.formData()).entries());
  const action = String(body.action ?? "");
  const id = String(body.engineId ?? "");
  const jar = await cookies();
  let ids = parseCart(jar.get(CART_COOKIE)?.value ?? "");
  let error: string | null = null;

  if (action === "add") {
    const e = /^em-\d{4,}$/.test(id) ? await getPublicEngineById(id) : null;
    const reason = e ? orderableNow(e, await getSettings()) : "not_available";
    if (reason) error = reason;
    else if (!ids.includes(id)) {
      if (ids.length >= CART_MAX) error = "full";
      else ids = [...ids, id];
    }
  } else if (action === "remove") {
    ids = ids.filter((x) => x !== id);
  } else if (action === "clear") {
    ids = [];
  } else {
    return NextResponse.json({ error: "action" }, { status: 400 });
  }

  const res = isJson
    ? NextResponse.json({ ids, count: ids.length, error }, { status: error ? 409 : 200 })
    : NextResponse.redirect(new URL(error ? `/cart?error=${error}` : "/cart", req.url), 303);
  res.cookies.set(CART_COOKIE, ids.join(","), { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 30, httpOnly: false, secure: process.env.NODE_ENV === "production" && req.url.startsWith("https:") });
  return res;
}
