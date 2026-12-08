import { NextResponse } from "next/server";
import { processWebhook } from "@/lib/payments/webhook";
import { serverError } from "@/lib/api";
import { readLimited } from "@/lib/net";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: RouteContext<"/api/payments/webhook/[provider]">) {
  const { provider } = await ctx.params;
  try {
    const buf = await readLimited(req, 512 * 1024);
    if (buf == null) return NextResponse.json({ error: "too large" }, { status: 413 });
    const raw = buf.toString("utf8");
    const r = await processWebhook(provider, req.headers, raw);
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    return serverError(err);
  }
}
