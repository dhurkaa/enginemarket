import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { readBody, sameOrigin, serverError } from "@/lib/api";
import { intakeLead } from "@/lib/leads/service";
import { leadSchemas, LEAD_KINDS } from "@/lib/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const kindOnly = z.object({ kind: z.enum(LEAD_KINDS) }).passthrough();

/**
 * POST /api/leads — every enquiry form. Body: { kind, …fields } (see lib/validation.ts).
 * 201 { ref, reservation } · 200 { ref, duplicate: true } · 422 { errors } · 429 rate limited · 400 refused
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "origin" }, { status: 403 });
  const probe = await readBody(req.clone(), kindOnly);
  if (!probe.ok) return NextResponse.json({ errors: { kind: "kind" } }, { status: 422 });
  const body = await readBody(req, leadSchemas[probe.data.kind]);
  if (!body.ok) return body.res;
  try {
    const h = await headers();
    const result = await intakeLead(body.data, {
      ip: (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim(),
      userAgent: h.get("user-agent") ?? "",
    });
    if (!result.ok) {
      if (result.reason === "rate_limited") return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "600" } });
      if (result.reason === "engine_missing") return NextResponse.json({ errors: { engineId: "engine" } }, { status: 422 });
      // the hidden field was filled or the form came back too fast: nothing is stored; a person sees "try again"
      return NextResponse.json({ error: "refused" }, { status: 400 });
    }
    return NextResponse.json(
      { ref: result.ref, duplicate: result.duplicate, reservation: result.reservation, reservationRefused: result.reservationRefused },
      { status: result.duplicate ? 200 : 201 },
    );
  } catch (err) {
    return serverError(err);
  }
}
