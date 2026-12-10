// Environment, secrets and the production configuration check.
//
// APP_ENV names the deployment: production, staging, test or development. Unset, it follows NODE_ENV, so
// `next start` without APP_ENV is treated as production and gets every production rule.

import { z } from "zod";
import { demoProblems } from "@/lib/demo";

export type AppEnv = "production" | "staging" | "test" | "development";

type Env = Record<string, string | undefined>;

export function appEnv(env: Env = process.env): AppEnv {
  const v = (env.APP_ENV ?? "").trim().toLowerCase();
  if (v === "production" || v === "staging" || v === "test" || v === "development") return v;
  return env.NODE_ENV === "production" ? "production" : "development";
}

export const isProductionEnv = (env: Env = process.env) => appEnv(env) === "production";
/** Production and staging hold real customer data and must never fall back to built-in secrets. */
export const isDeployedEnv = (env: Env = process.env) => ["production", "staging"].includes(appEnv(env));
/** Cookies are https-only wherever the site is deployed, and in any production build unless explicitly allowed otherwise. */
export const secureCookies = (env: Env = process.env) => isDeployedEnv(env) || (env.NODE_ENV === "production" && !env.ALLOW_INSECURE_COOKIES);

export class ConfigError extends Error {}

/** Used only on development machines and in tests. Never accepted where real data lives. */
export const DEV_SECRET = "engine-market-dev-secret";
const MIN_SECRET = 32;

export function sessionSecret(env: Env = process.env): string {
  const s = env.SESSION_SECRET ?? "";
  if (s.length >= MIN_SECRET && s !== DEV_SECRET) return s;
  if (isDeployedEnv(env)) throw new ConfigError(`SESSION_SECRET must be a random string of at least ${MIN_SECRET} characters.`);
  return s || DEV_SECRET;
}

export const isLiveStripeKey = (k: string | undefined) => /^(sk|rk)_live_/.test(k ?? "");

/** The sandbox payment page takes no money; it must never be reachable where real customers are. */
export const sandboxAllowed = (env: Env = process.env) => env.PAYMENTS_SANDBOX === "true" && !isProductionEnv(env);

/** A live Stripe key is used only once someone has deliberately switched live payments on. */
export const stripeAllowed = (env: Env = process.env) =>
  Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET) && (!isLiveStripeKey(env.STRIPE_SECRET_KEY) || env.PAYMENTS_LIVE === "true");

/** How many reverse proxies (load balancer, CDN) stand in front of the app and append to X-Forwarded-For. */
export function trustedProxyHops(env: Env = process.env): number {
  const raw = env.TRUSTED_PROXY_HOPS;
  if (raw == null || raw.trim() === "") return 1;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 1;
}

export interface ConfigReport {
  env: AppEnv;
  errors: string[];
  warnings: string[];
}

const flag = z.enum(["true", "false"], { message: 'must be "true" or "false"' });
const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/, { message: `must be a whole number from ${min} to ${max}` })
    .refine((v) => Number(v) >= min && Number(v) <= max, { message: `must be a whole number from ${min} to ${max}` });
const url = (protocols: string[]) =>
  z.string().refine(
    (v) => {
      try {
        return protocols.includes(new URL(v).protocol);
      } catch {
        return false;
      }
    },
    { message: `must be a full address starting with ${protocols.map((p) => `${p}//`).join(" or ")}` },
  );

/**
 * The shape of every variable the application reads. Values are strings as the host supplies them; a blank
 * value counts as not set. Rules that span several variables, or depend on the deployment, follow in
 * `superRefine`.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).optional(),
    APP_ENV: z.enum(["production", "staging", "test", "development"], { message: "must be production, staging, test or development" }).optional(),
    NEXT_PUBLIC_SITE_URL: url(["http:", "https:"]).optional(),
    NEXT_PUBLIC_NOINDEX: flag.optional(),
    DEMO_MODE: flag.optional(),
    SESSION_SECRET: z.string().optional(),
    DATABASE_URL: url(["postgres:", "postgresql:"]).optional(),
    DATABASE_POOL_MAX: wholeNumber(1, 100).optional(),
    DATABASE_CA_CERT: z.string().optional(),
    DATABASE_CA_FILE: z.string().optional(),
    DATABASE_TLS_INSECURE: flag.optional(),
    DB_AUTO_MIGRATE: flag.optional(),
    ALLOW_PGLITE: flag.optional(),
    TRUSTED_PROXY_HOPS: wholeNumber(0, 5).optional(),
    PAYMENTS_SANDBOX: flag.optional(),
    PAYMENTS_LIVE: flag.optional(),
    STRIPE_SECRET_KEY: z
      .string()
      .regex(/^(sk|rk)_(test|live)_\S+$/, { message: "must be a Stripe secret key (sk_test_…, sk_live_…)" })
      .optional(),
    STRIPE_WEBHOOK_SECRET: z
      .string()
      .regex(/^whsec_\S+$/, { message: "must be a Stripe webhook signing secret (whsec_…)" })
      .optional(),
    MAIL_TO: z
      .string()
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: "must be an email address" })
      .optional(),
    // Declared so that the rules below see them (a mail provider is one of the things demo mode refuses).
    RESEND_API_KEY: z.string().optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: wholeNumber(1, 65535).optional(),
    SMTP_SECURE: flag.optional(),
    ERROR_WEBHOOK_URL: url(["https:", "http:"]).optional(),
    SECURITY_CONTACT: url(["mailto:", "https:"]).optional(),
    JOBS_SECRET: z.string().min(24, { message: "must be at least 24 characters" }).optional(),
    DATA_CACHE: z.enum(["on", "off"], { message: 'must be "on" or "off"' }).optional(),
    ANALYTICS_PROVIDER: z.enum(["plausible", "umami"], { message: 'must be "plausible" or "umami"' }).optional(),
    ANALYTICS_HOST: url(["https:", "http:"]).optional(),
    ANALYTICS_SITE: z.string().optional(),
    MEDIA_STORE: z.enum(["database", "s3"], { message: 'must be "database" or "s3"' }).optional(),
    S3_ENDPOINT: url(["https:", "http:"]).optional(),
    S3_REGION: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_PREFIX: z.string().optional(),
    ADMIN_MFA_REQUIRED: flag.optional(),
    RESERVATIONS_ENABLED: flag.optional(),
    GRADES_CONFIRMED: flag.optional(),
    BACKUP_KEEP: wholeNumber(1, 3650).optional(),
    RETENTION_IP_DAYS: wholeNumber(1, 3650).optional(),
    RETENTION_LEAD_MONTHS: wholeNumber(0, 600).optional(),
  })
  .superRefine((env, ctx) => {
    const kind = appEnv(env);
    const deployed = kind === "production" || kind === "staging";
    const fail = (name: string, message: string) => ctx.addIssue({ code: "custom", path: [name], message });

    for (const problem of demoProblems(env)) fail("DEMO_MODE", problem.replace(/^DEMO_MODE=true /, "=true "));

    const secret = env.SESSION_SECRET ?? "";
    if (deployed && (secret.length < MIN_SECRET || secret === DEV_SECRET))
      fail("SESSION_SECRET", `must be set to a random string of at least ${MIN_SECRET} characters (openssl rand -hex 32).`);

    if (kind === "production") {
      const site = env.NEXT_PUBLIC_SITE_URL ?? "";
      if (!site) fail("NEXT_PUBLIC_SITE_URL", "must be set to the public https address.");
      else if (!/^https:\/\//.test(site) || /localhost|127\.0\.0\.1/.test(site)) fail("NEXT_PUBLIC_SITE_URL", "must be an https address that customers can reach.");
      if (env.PAYMENTS_SANDBOX === "true") fail("PAYMENTS_SANDBOX", "=true is not allowed in production: the sandbox marks orders paid without taking money.");
    }

    if (deployed && !env.DATABASE_URL && env.ALLOW_PGLITE !== "true") fail("DATABASE_URL", "must point at PostgreSQL (or set ALLOW_PGLITE=true for a single-server trial).");
    if (env.ANALYTICS_PROVIDER) {
      if (!env.ANALYTICS_HOST) fail("ANALYTICS_HOST", "is missing although ANALYTICS_PROVIDER is set: no statistics would be collected.");
      if (!env.ANALYTICS_SITE) fail("ANALYTICS_SITE", "is missing although ANALYTICS_PROVIDER is set: no statistics would be collected.");
      if (deployed && /^http:\/\//.test(env.ANALYTICS_HOST ?? "")) fail("ANALYTICS_HOST", "must be an https address in production and staging.");
    }
    if (env.MEDIA_STORE === "s3") {
      for (const k of ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const)
        if (!env[k]) fail(k, "is missing although MEDIA_STORE=s3: photo uploads would fail.");
      if (deployed && /^http:\/\//.test(env.S3_ENDPOINT ?? "")) fail("S3_ENDPOINT", "must be an https address in production and staging.");
    }
    if (deployed && env.DATABASE_TLS_INSECURE === "true")
      fail("DATABASE_TLS_INSECURE", "=true is not allowed in production or staging: the database certificate must be verified.");
    if (deployed && /[?&]sslmode=no-verify\b/i.test(env.DATABASE_URL ?? ""))
      fail("DATABASE_URL", "uses sslmode=no-verify, which is not allowed in production or staging. Use sslmode=verify-full, with DATABASE_CA_CERT if the provider has its own CA.");

    if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET)
      fail("STRIPE_WEBHOOK_SECRET", "is missing although STRIPE_SECRET_KEY is set: payments could be taken but never recorded.");
    if (isLiveStripeKey(env.STRIPE_SECRET_KEY)) {
      if (env.PAYMENTS_LIVE !== "true") fail("PAYMENTS_LIVE", 'is not "true" although a live Stripe key is configured. Live card payments stay off until it is set deliberately.');
      if (!deployed) fail("STRIPE_SECRET_KEY", "is a live key: it must not be used outside production or staging.");
    }
  });

/** Mirrors the decision in db/runtime.mjs: is the PostgreSQL connection encrypted? */
function databaseEncrypted(env: Env): boolean {
  try {
    const u = new URL(env.DATABASE_URL ?? "");
    const mode = (u.searchParams.get("sslmode") ?? "").toLowerCase();
    if (mode === "disable") return false;
    if (mode || env.DATABASE_CA_CERT || env.DATABASE_CA_FILE || u.searchParams.get("sslrootcert")) return true;
    return /(^|\.)(neon\.tech|supabase\.co|supabase\.com)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/** Where security researchers should write: a mailto: or https: address, for /.well-known/security.txt. */
export function securityContact(env: Env = process.env): string | null {
  const v = (env.SECURITY_CONTACT ?? "").trim();
  return /^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/\S+)$/.test(v) ? v : null;
}

/** Blank values are how a host or an .env file says "not set". */
function present(env: Env): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].trim() !== ""));
}

/**
 * Checks the environment against the schema and the rules for its deployment. Run once when a server
 * starts (instrumentation.ts); errors stop a production or staging server.
 */
export function checkConfig(env: Env = process.env): ConfigReport {
  const vars = present(env);
  const kind = appEnv(vars);
  const deployed = kind === "production" || kind === "staging";
  const parsed = envSchema.safeParse(vars);
  const errors = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".") || "environment"} ${i.message}`);

  const warnings: string[] = [];
  if (deployed && !vars.DATABASE_URL && vars.ALLOW_PGLITE === "true") warnings.push("Running on the embedded PGlite database: one server only, no concurrent writers.");
  if (kind === "production" && vars.STRIPE_SECRET_KEY && !isLiveStripeKey(vars.STRIPE_SECRET_KEY)) warnings.push("Stripe is in test mode: card payments will not take real money.");
  if (deployed && vars.DATABASE_URL && parsed.success && !databaseEncrypted(vars))
    warnings.push("The database connection is not encrypted. Fine on a private network; over the internet add sslmode=verify-full to DATABASE_URL.");
  if (deployed) {
    if (vars.ADMIN_BOOTSTRAP_PASSWORD) warnings.push("ADMIN_BOOTSTRAP_PASSWORD is still set. Remove it once the first owner account exists.");
    if (!vars.RESEND_API_KEY && !vars.SMTP_HOST) warnings.push("No mail provider: order and enquiry emails are only written to the log.");
    if (!vars.JOBS_SECRET) warnings.push("JOBS_SECRET is not set (24+ characters): scheduled payment reconciliation and clean-up cannot run.");
    if (vars.ADMIN_MFA_REQUIRED === "false") warnings.push("ADMIN_MFA_REQUIRED=false: admins can sign in with a password alone.");
  }

  return { env: kind, errors, warnings };
}

/** Two-factor sign-in is required for every admin in production unless switched off explicitly. */
export const mfaRequired = (env: Env = process.env) => (env.ADMIN_MFA_REQUIRED ? env.ADMIN_MFA_REQUIRED === "true" : isProductionEnv(env));
