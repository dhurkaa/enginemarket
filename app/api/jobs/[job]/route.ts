import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { JOBS, runJob, type JobName } from "@/lib/jobs";
import { serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

function authorised(req: Request): boolean {
  const secret = process.env.JOBS_SECRET ?? "";
  if (secret.length < 24) return false;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Scheduled jobs: POST /api/jobs/reconcile | expire | retention | all, with "Authorization: Bearer $JOBS_SECRET". */
export async function POST(req: Request, ctx: RouteContext<"/api/jobs/[job]">) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { job } = await ctx.params;
  if (!(JOBS as readonly string[]).includes(job)) return NextResponse.json({ error: "unknown job" }, { status: 404 });
  try {
    return NextResponse.json({ ok: true, result: await runJob(job as JobName) });
  } catch (err) {
    return serverError(err);
  }
}
