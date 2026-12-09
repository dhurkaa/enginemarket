import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE = `http://localhost:${PORT}`;

/** A statistics endpoint that does not exist: tests/analytics.spec.ts answers for it. */
export const E2E_STATS_HOST = "https://stats.enginemarket.test";
export const E2E_JOBS_SECRET = "e2e-jobs-secret-0123456789abcdef";
export const E2E_ADMIN = { email: "e2e-admin@enginemarket.test", password: "e2e-Admin-2026-pass" };

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: BASE,
    // Every test starts as a visitor who has declined usage statistics, so the question is not on the page.
    // tests/analytics.spec.ts starts without an answer.
    storageState: { cookies: [], origins: [{ origin: BASE, localStorage: [{ name: "em_consent", value: `denied:${Date.now()}` }] }] },
    trace: "retain-on-failure",
    channel: process.env.PW_CHANNEL === "" ? undefined : (process.env.PW_CHANNEL ?? "chrome"),
    reducedMotion: "no-preference",
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: BASE,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: {
      // `next start` runs with NODE_ENV=production; APP_ENV=test applies the test rules (sandbox allowed,
      // PGlite allowed, two-factor sign-in optional) instead of the production ones.
      APP_ENV: "test",
      PGLITE_DIR: "memory://",
      NEXT_TELEMETRY_DISABLED: "1",
      PAYMENTS_SANDBOX: "true",
      SESSION_SECRET: "e2e-session-secret-not-for-production",
      // Lets the tests read the detailed health report (database statement count) and run the scheduled jobs.
      JOBS_SECRET: E2E_JOBS_SECRET,
      ANALYTICS_PROVIDER: "plausible",
      ANALYTICS_HOST: E2E_STATS_HOST,
      ANALYTICS_SITE: "enginemarket.test",
      ADMIN_BOOTSTRAP_EMAIL: E2E_ADMIN.email,
      ADMIN_BOOTSTRAP_PASSWORD: E2E_ADMIN.password,
      MAIL_TO: "sales@enginemarket.test",
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      RESEND_API_KEY: "",
      SMTP_HOST: "",
    },
  },
});
