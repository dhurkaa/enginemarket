import { NextResponse } from "next/server";
import { processWebhook } from "@/lib/payments/webhook";
import { serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: RouteContext<"/api/payments/webhook/[provider]">) {
  const { provider } = await ctx.params;
  try {
    const raw = await req.text();
    const r = await processWebhook(provider, req.headers, raw);
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    return serverError(err);
  }
}
