// Environment, secrets and the production configuration check.
//
// APP_ENV names the deployment: production, staging, test or development. Unset, it follows NODE_ENV, so
// `next start` without APP_ENV is treated as production and gets every production rule.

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

/** Checks the environment against the rules for its deployment. Errors stop a production or staging server. */
export function checkConfig(env: Env = process.env): ConfigReport {
  const kind = appEnv(env);
  const errors: string[] = [];
  const warnings: string[] = [];
  const deployed = kind === "production" || kind === "staging";

  const secret = env.SESSION_SECRET ?? "";
  if (deployed && (secret.length < MIN_SECRET || secret === DEV_SECRET))
    errors.push(`SESSION_SECRET must be set to a random string of at least ${MIN_SECRET} characters (openssl rand -hex 32).`);

  const site = env.NEXT_PUBLIC_SITE_URL ?? "";
  if (kind === "production") {
    if (!site) errors.push("NEXT_PUBLIC_SITE_URL must be set to the public https address.");
    else if (!/^https:\/\//.test(site) || /localhost|127\.0\.0\.1/.test(site)) errors.push("NEXT_PUBLIC_SITE_URL must be an https address that customers can reach.");
  }

  if (kind === "production" && env.PAYMENTS_SANDBOX === "true")
    errors.push("PAYMENTS_SANDBOX=true is not allowed in production: the sandbox marks orders paid without taking money.");

  if (!env.DATABASE_URL && deployed) {
    if (env.ALLOW_PGLITE === "true") warnings.push("Running on the embedded PGlite database: one server only, no concurrent writers.");
    else errors.push("DATABASE_URL must point at PostgreSQL (or set ALLOW_PGLITE=true for a single-server trial).");
  }

  if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET)
    errors.push("STRIPE_SECRET_KEY is set without STRIPE_WEBHOOK_SECRET: payments could be taken but never recorded.");
  if (isLiveStripeKey(env.STRIPE_SECRET_KEY) && env.PAYMENTS_LIVE !== "true")
    errors.push("A live Stripe key is configured but PAYMENTS_LIVE is not \"true\". Live card payments stay off until it is set deliberately.");
  if (isLiveStripeKey(env.STRIPE_SECRET_KEY) && !deployed) errors.push("A live Stripe key must not be used outside production or staging.");
  if (kind === "production" && env.STRIPE_SECRET_KEY && !isLiveStripeKey(env.STRIPE_SECRET_KEY))
    warnings.push("Stripe is in test mode: card payments will not take real money.");

  const hops = env.TRUSTED_PROXY_HOPS;
  if (hops != null && hops.trim() !== "" && !(Number.isInteger(Number(hops)) && Number(hops) >= 0 && Number(hops) <= 5))
    errors.push("TRUSTED_PROXY_HOPS must be a whole number from 0 to 5.");

  if (deployed) {
    if (env.ADMIN_BOOTSTRAP_PASSWORD) warnings.push("ADMIN_BOOTSTRAP_PASSWORD is still set. Remove it once the first owner account exists.");
    if (!env.RESEND_API_KEY && !env.SMTP_HOST) warnings.push("No mail provider: order and enquiry emails are only written to the log.");
    if (!env.JOBS_SECRET || env.JOBS_SECRET.length < 24) warnings.push("JOBS_SECRET is not set (24+ characters): scheduled payment reconciliation and clean-up cannot run.");
    if (env.ADMIN_MFA_REQUIRED === "false") warnings.push("ADMIN_MFA_REQUIRED=false: admins can sign in with a password alone.");
  }

  return { env: kind, errors, warnings };
}

/** Two-factor sign-in is required for every admin in production unless switched off explicitly. */
export const mfaRequired = (env: Env = process.env) => (env.ADMIN_MFA_REQUIRED ? env.ADMIN_MFA_REQUIRED === "true" : isProductionEnv(env));
