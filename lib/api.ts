import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { fieldErrors } from "@/lib/validation";
import { BodyTooLarge, MAX_JSON_BODY, readFields } from "@/lib/net";
import { log } from "@/lib/log";

export async function readBody<S extends z.ZodTypeAny>(
  req: Request,
  schema: S,
): Promise<{ ok: true; data: z.output<S> } | { ok: false; res: NextResponse }> {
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
 * Cross-site request check for state-changing endpoints. Browsers send Origin on every cross-site POST; a
 * missing Origin with Sec-Fetch-Site "cross-site" is refused too.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (!origin) return site !== "cross-site";
  // "null" is sent under strict referrer policies; the browser-set Sec-Fetch-Site still tells us where it came from.
  if (origin === "null") return site === "same-origin";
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
