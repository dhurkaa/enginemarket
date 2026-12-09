import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { fieldErrors } from "@/lib/validation";
import { BodyTooLarge, MAX_JSON_BODY, readFields } from "@/lib/net";
import { log } from "@/lib/log";

export async function readBody<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<{ ok: true; data: z.output<S> } | { ok: false; res: NextResponse }> {
  let raw: unknown;
  try {
    raw = await readFields(req, MAX_JSON_BODY);
  } catch (err) {
    if (err instanceof BodyTooLarge) return { ok: false, res: NextResponse.json({ error: "too large" }, { status: 413 }) };
    return { ok: false, res: NextResponse.json({ error: "bad request" }, { status: 400 }) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, res: NextResponse.json({ errors: fieldErrors(parsed.error) }, { status: 422 }) };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Cross-site request check for every endpoint that changes something. A request must say where it comes from:
 * an Origin that is this site, or the browser's own Sec-Fetch-Site saying "same-origin". One that says neither
 * is refused — browsers always send at least one on a POST, so only scripts and tools arrive without.
 *
 * `cookieBound` is for the order page's actions alone. That page sends no referrer, so its forms post with
 * "Origin: null"; browsers from before 2023 add no Sec-Fetch-Site to tell us more. Those requests are let
 * through there because the order's cookie is SameSite=Lax: a form on another site cannot make the browser
 * send it, and without it the request reaches no order.
 */
export function sameOrigin(req: Request, opts: { cookieBound?: boolean } = {}): boolean {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (!origin || origin === "null") {
    if (site) return site === "same-origin";
    return origin === "null" && opts.cookieBound === true;
  }
  if (site && site !== "same-origin") return false;
  try {
    const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() ?? req.headers.get("host");
    const allowed = new Set([host, process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).host : null].filter(Boolean));
    return allowed.has(new URL(origin).host);
  } catch {
    return false;
  }
}

export const serverError = (err: unknown) => {
  log.error("request failed", err);
  return NextResponse.json({ error: "server" }, { status: 500 });
};
