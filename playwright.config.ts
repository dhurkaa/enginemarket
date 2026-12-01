import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE = `http://localhost:${PORT}`;

/** Test-only values for the e2e server. They exist nowhere else and open nothing outside this test run. */
export const E2E_ADMIN = { email: "e2e-admin@enginemarket.test", password: "e2e-Admin-2026-pass" };

export default defineConfig({
  testDir: "./tests",
  // Vitest owns tests/unit/*.test.ts
  testMatch: "**/*.spec.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: BASE,
    trace: "retain-on-failure",
    // Uses the installed Google Chrome; set PW_CHANNEL="" to use Playwright's own Chromium instead.
    channel: process.env.PW_CHANNEL === "" ? undefined : (process.env.PW_CHANNEL ?? "chrome"),
    reducedMotion: "no-preference",
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: BASE,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    // An in-memory database, migrated and seeded at start: every run begins from the seed inventory with no
    // leads or orders, and nothing the tests send reaches the development database in .data/pglite.
    // Payments go through the sandbox (signed webhooks, no money); the admin is created from E2E_ADMIN.
    env: {
      PGLITE_DIR: "memory://",
      NEXT_TELEMETRY_DISABLED: "1",
      PAYMENTS_SANDBOX: "true",
      SESSION_SECRET: "e2e-session-secret-not-for-production",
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
