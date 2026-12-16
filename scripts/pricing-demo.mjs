// Walks the pricing workflow once on the local development server, as the administrator would, and saves
// screenshots: review the seeded supplier offers, adopt the "bare" ones as public starting prices, and
// show the pricing table before and after. Signs in with the local development admin from .env.local
// (never printed). Adopted amounts are exactly the supplier's documented figures — nothing is invented.
//   node scripts/pricing-demo.mjs <outDir> [--adopt]
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const [outDir = "shots-pricing", ...flags] = process.argv.slice(2);
const adopt = flags.includes("--adopt");
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(process.cwd(), ".env.local"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [
      l.slice(0, l.indexOf("=")).trim(),
      l
        .slice(l.indexOf("=") + 1)
        .trim()
        .replace(/^"|"$/g, ""),
    ]),
);
const base = process.env.SHOT_BASE ?? "http://localhost:3000";
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shot = (name) => page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true });

await page.goto(`${base}/admin/login`);
await page.getByLabel("Email").fill(env.ADMIN_BOOTSTRAP_EMAIL);
await page.getByLabel("Password").fill(env.ADMIN_BOOTSTRAP_PASSWORD);
await page.getByRole("button", { name: /sign in/i }).click();
await page.waitForURL((u) => u.pathname === "/admin" || u.pathname.startsWith("/admin/login/"), { timeout: 30000 });
if (page.url().includes("/admin/login")) {
  await shot("login-problem");
  throw new Error(`sign-in did not reach /admin: ${page.url()}`);
}
console.log("signed in:", page.url());

await page.goto(`${base}/admin/pricing`);
await page.waitForSelector("h1");
await shot("admin-pricing-before");

await page.goto(`${base}/admin/pricing/offers?status=pending_review`);
await page.waitForSelector("h1");
await shot("admin-offers-pending");

if (adopt) {
  // Adopt the three "bare" offers: the lowest documented configuration per engine, amount unchanged.
  const rows = page.locator("tbody tr", { hasText: "bare" });
  const n = await rows.count();
  for (let i = 0; i < n; i++) await rows.nth(i).getByRole("checkbox").check();
  await page.getByLabel("With the ticked offers").selectOption("adopt");
  await page.getByRole("button", { name: "Apply" }).click();
  await page.waitForSelector('[data-testid="offers-done"]', { timeout: 20000 });
  await shot("admin-offers-adopted");

  await page.goto(`${base}/admin/pricing`);
  await page.waitForSelector("h1");
  await shot("admin-pricing-after");

  // A bulk preview, deliberately not applied: the preview-then-confirm step is the point of the picture.
  await page.locator('input[name="ids"][value="em-0001"]').check();
  await page.locator('input[name="ids"][value="em-0022"]').check();
  await page.getByLabel("With the ticked listings").selectOption("increase_pct");
  await page.getByLabel("Number (% or €)").fill("10");
  await page.getByRole("button", { name: "Preview the change" }).click();
  await page.waitForSelector('[data-testid="bulk-price-preview"]', { timeout: 20000 });
  await shot("admin-bulk-preview-not-applied");

  await page.goto(`${base}/admin/inventory/em-0001`);
  await page.waitForSelector("#pricing");
  await page
    .locator("#pricing details summary")
    .click()
    .catch(() => {});
  await shot("admin-editor-pricing");
}

await browser.close();
console.log("done:", fs.readdirSync(outDir).join(", "));
