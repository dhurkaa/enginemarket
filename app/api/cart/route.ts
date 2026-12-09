import { localePath, toLocale } from "@/i18n/config";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { sameOrigin } from "@/lib/api";
import { readFields } from "@/lib/net";
import { getPublicEngineById } from "@/lib/inventory/repo";
import { getSettings } from "@/lib/settings";
import { CART_COOKIE, CART_MAX, orderableNow, parseCart } from "@/lib/orders/eligibility";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "origin" }, { status: 403 });
  const isJson = (req.headers.get("content-type") ?? "").includes("application/json");
  const body = await readFields(req, 4 * 1024).catch(() => null);
  if (!body) return NextResponse.json({ error: "bad request" }, { status: 400 });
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
    : NextResponse.redirect(new URL(localePath(toLocale(body.locale), error ? `/cart?error=${error}` : "/cart"), req.url), 303);
  res.cookies.set(CART_COOKIE, ids.join(","), { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 30, httpOnly: false, secure: req.url.startsWith("https:") });
  return res;
}
