import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { readBody, sameOrigin, serverError } from "@/lib/api";
import { checkoutSchema } from "@/lib/validation";
import { getDb } from "@/lib/db";
import { CART_COOKIE, parseCart } from "@/lib/orders/eligibility";
import { OrderError, placeOrder } from "@/lib/orders/service";

export const dynamic = "force-dynamic";

const MIN_FILL_MS = 2500;
const MAX_PER_10_MIN = 5;

/**
 * POST /api/orders — place an order for the units in the cart. The browser sends who and where; what is
 * bought comes from the cart cookie, and every price from the database.
 * 201 { ref, next } · 409 { unavailable: [ids] } · 422 { errors } · 429 · 503 ordering off
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "origin" }, { status: 403 });
  const body = await readBody(req, checkoutSchema);
  if (!body.ok) return body.res;
  const input = body.data;
  if (input.website || (input.startedAt && Date.now() - input.startedAt < MIN_FILL_MS)) return NextResponse.json({ error: "refused" }, { status: 400 });

  try {
    const h = await headers();
    const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
    const ipHash = createHash("sha256").update(`${process.env.SESSION_SECRET ?? "em"}:${ip}`).digest("hex").slice(0, 32);
    const db = await getDb();
    const recent = await db.query<{ n: number }>("select count(*)::int as n from orders where ip_hash = $1 and created_at > now() - interval '10 minutes'", [ipHash]);
    if (recent.rows[0].n >= MAX_PER_10_MIN) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "600" } });

    const jar = await cookies();
    const ids = parseCart(jar.get(CART_COOKIE)?.value ?? "");
    const placed = await placeOrder(input, ids, { ipHash, origin: new URL(req.url).origin });
    const res = NextResponse.json({ ref: placed.ref, next: placed.next }, { status: 201 });
    res.cookies.set(CART_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (err) {
    if (err instanceof OrderError) {
      if (err.code === "unavailable") return NextResponse.json({ unavailable: err.detail }, { status: 409 });
      if (err.code === "invalid") return NextResponse.json({ errors: err.detail }, { status: 422 });
      if (err.code === "off") return NextResponse.json({ error: "ordering_off" }, { status: 503 });
    }
    return serverError(err);
  }
}
