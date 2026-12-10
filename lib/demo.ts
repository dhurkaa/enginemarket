// Demo mode: the whole shop, running on invented listings, for showing it to someone.
//
// The rule it exists to keep: a fictional listing must never be mistaken for a real one, and must never end up
// next to real data. Three things keep it, each on its own:
//
//   1. Demo mode only runs in a sealed setting: a development or test server, on the embedded database, with
//      no payment provider and no mail provider. Anything else and the server refuses to start (below).
//   2. The demo database is its own: it is filled from data/demo.seed.json and from nothing else, and demo
//      mode refuses a database that holds a single real listing (lib/db.ts, db/runtime.mjs).
//   3. In the database a demo listing is marked `is_demo`, and the schema itself requires every demo listing
//      to be an example record (migration 0011). Example records are never public and cannot be ordered
//      outside demo mode, so even a demo row copied into a real database by hand stays invisible there.
//
// Pure: reads only the environment it is given.

type Env = Record<string, string | undefined>;

export const demoMode = (env: Env = process.env): boolean => env.DEMO_MODE === "true";

/** Mirrors lib/env.ts `appEnv`, kept here so this file depends on nothing. */
function kindOf(env: Env): string {
  const v = (env.APP_ENV ?? "").trim().toLowerCase();
  if (["production", "staging", "test", "development"].includes(v)) return v;
  return env.NODE_ENV === "production" ? "production" : "development";
}

/**
 * Why demo mode may not run with this environment; empty when it may. Checked when the server starts and
 * again when the database is opened, so no path reaches the data without it.
 */
export function demoProblems(env: Env = process.env): string[] {
  if (!demoMode(env)) return [];
  const set = (k: string) => (env[k] ?? "").trim() !== "";
  const out: string[] = [];
  const kind = kindOf(env);
  if (kind === "production" || kind === "staging") out.push(`DEMO_MODE=true is not allowed in ${kind}: demo listings are fictional and must never be shown as stock.`);
  if (set("DATABASE_URL")) out.push("DEMO_MODE=true with DATABASE_URL set: the demo runs on its own embedded database, never on a PostgreSQL database that could hold real data.");
  if (set("STRIPE_SECRET_KEY") || set("STRIPE_WEBHOOK_SECRET")) out.push("DEMO_MODE=true with Stripe keys set: a demo order must never reach a payment provider.");
  if (env.PAYMENTS_LIVE === "true") out.push("DEMO_MODE=true with PAYMENTS_LIVE=true: a demo never takes money.");
  if (set("RESEND_API_KEY") || set("SMTP_HOST")) out.push("DEMO_MODE=true with a mail provider set: a demo must never send mail to a real address.");
  if (env.MEDIA_STORE === "s3") out.push("DEMO_MODE=true with MEDIA_STORE=s3: a demo must not write to a storage bucket.");
  return out;
}

export class DemoError extends Error {}

/** Throws when demo mode is on in a setting it may not run in. */
export function assertDemoSafe(env: Env = process.env): void {
  const problems = demoProblems(env);
  if (problems.length) throw new DemoError(`Refusing to run the demo: ${problems.join(" ")}`);
}
