import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { fieldErrors } from "@/lib/validation";

const MAX_BODY = 64 * 1024;

/** Read a JSON (or form-encoded) body and check it; a 422 lists the fields to fix. */
export async function readBody<S extends z.ZodTypeAny>(
  req: Request,
  schema: S,
): Promise<{ ok: true; data: z.output<S> } | { ok: false; res: NextResponse }> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return { ok: false, res: NextResponse.json({ error: "too large" }, { status: 413 }) };
  let raw: unknown;
  try {
    const type = req.headers.get("content-type") ?? "";
    raw = type.includes("application/json") ? await req.json() : Object.fromEntries((await req.formData()).entries());
  } catch {
    return { ok: false, res: NextResponse.json({ error: "bad request" }, { status: 400 }) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, res: NextResponse.json({ errors: fieldErrors(parsed.error) }, { status: 422 }) };
  }
  return { ok: true, data: parsed.data };
}

/** Same-origin check for browser POSTs (defence in depth next to SameSite cookies). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser clients (curl, tests) send none; they carry no cookies either
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export const serverError = (err: unknown) => {
  console.error(err);
  return NextResponse.json({ error: "server" }, { status: 500 });
};
