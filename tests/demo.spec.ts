import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { actLikeAPerson, whenInteractive } from "./helpers";

// Demo mode (lib/demo.ts) on a server of its own: the same build as the shop under test, started a second
// time with DEMO_MODE=true on another port and an in-memory database. What a visitor of the demo sees, that
// nothing real is in it, and that an order can be walked through without money or mail.

const PORT = Number(process.env.E2E_DEMO_PORT ?? 3101);
const DEMO = `http://localhost:${PORT}`;
const ADMIN = { email: "demo@enginemarket.example", password: "demo-Playwright-2026-pass" };

let server: ChildProcess;

const sealedEnv = (extra: Record<string, string> = {}) => ({
  ...process.env,
  DEMO_MODE: "true",
  APP_ENV: "test",
  DATABASE_URL: "",
  PGLITE_DIR: "memory://",
  DB_AUTO_MIGRATE: "true",
  STRIPE_SECRET_KEY: "",
  STRIPE_WEBHOOK_SECRET: "",
  PAYMENTS_LIVE: "",
  PAYMENTS_SANDBOX: "true",
  RESEND_API_KEY: "",
  SMTP_HOST: "",
  MAIL_TO: "",
  MEDIA_STORE: "",
  ANALYTICS_PROVIDER: "",
  NEXT_PUBLIC_SITE_URL: DEMO,
  SESSION_SECRET: "demo-e2e-session-secret-not-for-production",
  ADMIN_BOOTSTRAP_EMAIL: ADMIN.email,
  ADMIN_BOOTSTRAP_PASSWORD: ADMIN.password,
  NEXT_TELEMETRY_DISABLED: "1",
  ...extra,
});
const windows = process.platform === "win32";
const npx = windows ? "npx.cmd" : "npx";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Starts a server from the build. Outside Windows it leads a process group of its own, so that all of it can be stopped. */
const start = (port: number, env: NodeJS.ProcessEnv, stdio: "ignore" | ["ignore", "pipe", "pipe"]) =>
  spawn(npx, ["next", "start", "-p", String(port)], { env, shell: windows, stdio, detached: !windows });
const listening = (port: number) =>
  fetch(`http://localhost:${port}/api/health`).then(
    () => true,
    () => false,
  );
/**
 * Stops a server and everything it started, and returns only when its port is free again. Sending a signal
 * and going on is not enough: the next server on that port then finds it taken, and a retry of these tests
 * would be answered by the server of the first attempt, with that attempt's orders in it.
 */
const stop = async (child: ChildProcess | undefined, port: number) => {
  if (!child?.pid) return;
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  else {
    const group = (signal: NodeJS.Signals) => {
      try {
        process.kill(-child.pid!, signal);
      } catch {
        // the group is already gone
      }
    };
    const exited = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise<void>((r) => child.once("exit", () => r()));
    group("SIGTERM");
    await Promise.race([exited, sleep(10_000)]);
    group("SIGKILL");
  }
  for (let i = 0; i < 40 && (await listening(port)); i++) await sleep(250);
  if (await listening(port)) throw new Error(`port ${port} is still in use after its server was stopped`);
};

test.describe.serial("Demo mode", () => {
  test.use({ baseURL: DEMO, storageState: { cookies: [], origins: [{ origin: DEMO, localStorage: [{ name: "em_consent", value: `denied:${Date.now()}` }] }] } });

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    // Nothing may be answering on the demo's port before the demo starts: it would be mistaken for the demo.
    if (await listening(PORT)) throw new Error(`port ${PORT} is already in use: the demo server cannot start there`);
    server = start(PORT, sealedEnv(), "ignore");
    for (let i = 0; ; i++) {
      const up = await fetch(`${DEMO}/api/health`)
        .then((r) => r.ok)
        .catch(() => false);
      if (up) break;
      if (server.exitCode !== null) throw new Error(`the demo server stopped while starting (exit ${server.exitCode})`);
      if (i > 80) throw new Error("the demo server did not start");
      await sleep(1000);
    }
  });
  test.afterAll(async () => {
    await stop(server, PORT);
  });

  test("every page says it is a demonstration, in the visitor's language, and keeps saying it while scrolling", async ({ page }) => {
    for (const path of ["/", "/engines", "/contact", "/cart", "/legal/terms"]) {
      await page.goto(path);
      await expect(page.getByTestId("demo-banner"), path).toHaveText("Demo Every listing, price and order on this site is invented. Nothing here can be bought.");
    }
    await page.goto("/sk/engines");
    await expect(page.getByTestId("demo-banner")).toContainText("Ukážka");
    await expect(page.getByTestId("demo-banner")).toContainText("sú vymyslené");
    await page.goto("/de");
    await expect(page.getByTestId("demo-banner")).toContainText("Vorführung");

    // The tab at the edge of the window stays in view at the foot of a long page.
    await page.goto("/");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator(".demo-tab")).toBeInViewport();
    await expect(page.locator(".demo-tab")).toHaveCSS("position", "fixed");
  });

  test("it shows only invented listings, each marked as such, and nothing from the shop's stock", async ({ page, request }) => {
    const stock = await (await request.get("/api/stock")).json();
    expect(stock.total).toBe(6);
    for (const e of stock.items) {
      expect(e.id).toMatch(/^em-9\d{3}$/);
      expect(e.code).toMatch(/^DEMO-/);
      expect(e.family).toContain("(fictional)");
      expect(["Demo Motors", "Sample Werke"]).toContain(e.manufacturer);
    }
    await page.goto("/engines");
    const codes = await page.locator(".card__code").allTextContents();
    expect(codes).toHaveLength(6);
    for (const c of codes) expect(c).toMatch(/^DEMO-/);
    await expect(page.locator(".card__family").first()).toContainText("(fictional)");
    // A real listing's address answers "not found" here.
    expect((await request.get("/engines/b58b30b-bmw-em-0001")).status()).toBe(404);
    await page.goto("/engines?q=B58");
    await expect(page.getByRole("heading", { name: "No matching engines found." })).toBeVisible();
    // The picture of a demo listing is a card that says so, not a photograph of an engine.
    await page.goto("/engines/demo-i6-30t-demo-motors-em-9001");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("DEMO-I6-30T");
    await expect(page.locator(".stage img").first()).toHaveAttribute("alt", /fictional demo listing/);
  });

  test("search engines are told to stay out", async ({ page, request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/User-Agent: \*\s+Disallow: \/\s*$/i);
    await page.goto("/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.goto("/engines/demo-i6-30t-demo-motors-em-9001");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("an order can be walked through to paid: in the sandbox, with no money and no mail", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.77" });
    await page.goto("/engines/demo-i4-20t-demo-motors-em-9002");
    await expect(page.locator(".offer__price")).toContainText("€3,690");
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page).toHaveURL(/\/cart$/);
    await page.getByRole("link", { name: "Go to checkout" }).click();
    const opened = await whenInteractive(page);
    const f = page.getByTestId("checkout-form");
    await f.getByLabel("Your name").fill("Demo Visitor");
    await f.getByLabel("Email address").fill("visitor@demo.example");
    await f.getByLabel("Phone number").fill("+421 900 000 000");
    await f.getByLabel("Street and number").fill("Ukážková 1");
    await f.getByLabel("Postcode").fill("811 01");
    await f.getByLabel("Town").fill("Bratislava");
    await f.getByLabel("Country").selectOption("SK");
    await f.locator("#co-vin").fill("WBA5R1C50KA123456");
    // Card is the only way to pay in the demo, and "card" means the sandbox.
    await expect(f.getByRole("radio", { name: "Bank transfer" })).toHaveCount(0);
    await f.getByRole("radio", { name: "Card" }).check();
    await f.getByRole("checkbox", { name: /I accept the terms of sale/ }).check();
    await expect(page.locator(".summary__total")).toContainText("€3,810");
    await actLikeAPerson(opened);
    await page.getByRole("button", { name: "Place order and pay" }).click();
    await expect(page).toHaveURL(/\/pay\/sandbox\/sbx_/);
    await expect(page.getByText("TEST PAYMENT")).toBeVisible();
    await page.getByRole("button", { name: /^Pay .* \(test\)$/ }).click();
    await expect(page).toHaveURL(/\/orders\/EM-[0-9A-F]{8}\?paid=1$/);
    await expect(page.locator(".status-pill")).toHaveText("Paid");
    // The order page is a demo page too.
    await expect(page.getByTestId("demo-banner")).toBeVisible();
    // No company details in the demo, so no invoice pretends to exist.
    await expect(page.getByTestId("order-documents")).toHaveCount(0);
  });

  test("the admin says it is a demo, shows the order's mails as not sent, and cannot make a demo listing real", async ({ browser }) => {
    const admin: Page = await (await browser.newContext({ baseURL: DEMO })).newPage();
    await admin.goto("/admin/login");
    await admin.getByLabel("Email").fill(ADMIN.email);
    await admin.getByLabel("Password").fill(ADMIN.password);
    await admin.getByRole("button", { name: /sign in/i }).click();
    await admin.waitForURL((u) => !u.pathname.endsWith("/admin/login"));
    await expect(admin.getByTestId("demo-banner")).toContainText("This server runs on invented listings");

    await admin.goto("/admin/orders");
    await admin.locator("table.data-table a").first().click();
    const story = admin.locator("#timeline .timeline__item");
    await expect(story.filter({ hasText: "Mail to the customer: order received" })).toContainText("not sent: no mail provider is configured");
    await expect(story.filter({ hasText: "Paid" }).first()).toBeVisible();

    // Every listing in the inventory is a demo listing and an example record.
    await admin.goto("/admin/inventory");
    const rows = admin.locator("table.data-table tbody tr");
    await expect(rows).toHaveCount(6);
    for (const chips of await rows.locator('td[data-label="Publication"]').allTextContents()) expect(chips).toContain("example");
    // The editor explains why it can never be published as stock.
    await admin.goto("/admin/inventory/em-9003");
    await expect(admin.getByTestId("demo-listing")).toContainText("This is a demo listing, invented for showing the shop. It can never be published as stock");
    await admin.context().close();
  });

  test("a demo server refuses to start next to a real database or a mail provider", async () => {
    test.setTimeout(90_000);
    for (const [extra, reason] of [
      [{ DATABASE_URL: "postgres://shop:secret@127.0.0.1:9/shop" }, "DEMO_MODE=true with DATABASE_URL set"],
      [{ SMTP_HOST: "smtp.example.com" }, "DEMO_MODE=true with a mail provider set"],
      [{ APP_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://shop.example" }, "DEMO_MODE=true is not allowed in production"],
    ] as const) {
      const child = start(PORT + 1, sealedEnv(extra), ["ignore", "pipe", "pipe"]);
      let log = "";
      child.stdout?.on("data", (d) => (log += d));
      child.stderr?.on("data", (d) => (log += d));
      // Either it has stopped by itself, or it is up and must answer nothing useful: wait for the refusal line.
      const said = await new Promise<boolean>((resolve) => {
        const t = setInterval(() => {
          if (log.includes("Refusing to start") || log.includes("Refusing to run the demo")) {
            clearInterval(t);
            resolve(true);
          }
        }, 250);
        setTimeout(() => {
          clearInterval(t);
          resolve(false);
        }, 60_000);
      });
      const page = await fetch(`http://localhost:${PORT + 1}/engines`)
        .then((r) => r.status)
        .catch(() => 0);
      await stop(child, PORT + 1);
      expect(said, `${reason}\n${log.slice(-600)}`).toBe(true);
      expect(log).toContain(reason.replace("DEMO_MODE=true ", ""));
      // And no page of listings was served from it.
      expect(page, reason).not.toBe(200);
    }
  });
});
