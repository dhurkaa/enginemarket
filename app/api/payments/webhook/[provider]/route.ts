import { NextResponse } from "next/server";
import { processWebhook } from "@/lib/payments/webhook";
import { serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * POST /api/payments/webhook/stripe — payment notifications. The body is read raw so the signature can be
 * checked over the exact bytes; anything unsigned or wrongly signed is refused with 400.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/payments/webhook/[provider]">) {
  const { provider } = await ctx.params;
  try {
    const raw = await req.text();
    const r = await processWebhook(provider, req.headers, raw);
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    // a 500 makes the provider retry later, which is what we want for a transient failure
    return serverError(err);
  }
}
