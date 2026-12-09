import { NextResponse } from "next/server";
import { dbQueryCount, getDb } from "@/lib/db";
import { appEnv, checkConfig } from "@/lib/env";
import { cardProvider } from "@/lib/payments";
import { mailerMode } from "@/lib/mailer";
import { outboxCounts } from "@/lib/outbox";

export const dynamic = "force-dynamic";

/**
 * Liveness and readiness for the host and uptime monitors. Public callers get up/down only; with the
 * JOBS_SECRET they also get configuration warnings and the last job runs (never a secret value).
 */
export async function GET(req: Request) {
  let db = "up";
  let jobs: unknown = undefined;
  let mailQueue: unknown = undefined;
  const secret = process.env.JOBS_SECRET ?? "";
  const detailed = secret.length >= 24 && req.headers.get("authorization") === `Bearer ${secret}`;
  try {
    const d = await getDb();
    await d.query("select 1");
    if (detailed) {
      jobs = (await d.query("select distinct on (job) job, started_at, finished_at, ok from job_runs order by job, started_at desc")).rows;
      mailQueue = await outboxCounts();
    }
  } catch {
    db = "down";
  }
  const body: Record<string, unknown> = { ok: db === "up", db };
  if (detailed) {
    const cfg = checkConfig();
    Object.assign(body, {
      env: appEnv(),
      payments: cardProvider()?.name ?? "none",
      mail: mailerMode(),
      config: { errors: cfg.errors, warnings: cfg.warnings },
      dbQueries: dbQueryCount(),
      media: process.env.MEDIA_STORE === "s3" ? "s3" : "database",
      jobs,
      mailQueue,
    });
  }
  return NextResponse.json(body, { status: db === "up" ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
