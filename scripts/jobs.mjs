// Runs the scheduled jobs on a running server: `npm run jobs -- [reconcile|expire|retention|all]`.
// Needs JOBS_SECRET and NEXT_PUBLIC_SITE_URL (or JOBS_URL). Schedule it every 10 minutes (cron, a host
// scheduler, or GitHub Actions); every job is safe to run twice at once.
const job = process.argv[2] ?? "all";
const base = (process.env.JOBS_URL || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
const secret = process.env.JOBS_SECRET;
if (!secret) {
  console.error("[jobs] JOBS_SECRET is not set");
  process.exit(1);
}
const res = await fetch(`${base}/api/jobs/${job}`, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(120_000) });
const body = await res.text();
console.log(`[jobs] ${job}: ${res.status} ${body}`);
process.exit(res.ok ? 0 : 1);
