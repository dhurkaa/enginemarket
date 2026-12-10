// Lighthouse budgets for the pages a buyer passes through, on a phone: home, catalogue, an engine page and
// checkout. Runs in CI after the build (`npm run lighthouse`) and fails when a page falls below its budget
// (lighthouse-budgets.json).
//
//   npm run build && npm run lighthouse            all pages, three runs each, median compared with the budget
//   node scripts/lighthouse.mjs --runs 1           quicker, noisier
//   node scripts/lighthouse.mjs --only home        one page
//
// What it does: starts the built site on its own port with an in-memory database and the payment sandbox;
// signs in as the bootstrap admin, gives one engine a verified price and switches ordering on, so that
// checkout is a real page and not a redirect; then lets Lighthouse measure each page in a browser of its own,
// with its default mobile emulation (slow 4G, a mid-range phone's CPU) and a cold cache. The checkout page is
// asked for with a cart cookie naming that engine (the cart is nothing more than a list of listing ids).
//
// Lighthouse is not a dependency of the project: it is fetched by npx at the pinned version below, so that
// the application's install stays small and the audit of what ships is not widened by a measuring tool.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { limitsFor, median, overBudget } from "./lighthouse-budget.mjs";

const LIGHTHOUSE = "lighthouse@13.7.0";
const PORT = Number(process.env.LH_PORT ?? 3210);
const BASE = `http://localhost:${PORT}`;
const ADMIN = { email: "lighthouse-admin@enginemarket.test", password: "lighthouse-Admin-2026-pass" };
const ENGINE = { id: "em-0017", path: "/engines/b58b30c-bmw-em-0017" };

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const RUNS = Number(flag("runs", "3"));
const ONLY = flag("only", "");
const root = process.cwd();
const budgets = JSON.parse(fs.readFileSync(path.join(root, "lighthouse-budgets.json"), "utf8"));
const pages = Object.entries(budgets.pages).filter(([name]) => !ONLY || name === ONLY);
if (!pages.length) throw new Error(`no page named "${ONLY}" in lighthouse-budgets.json`);
if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) throw new Error("No production build found: run `npm run build` first.");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

// --- the site -------------------------------------------------------------------------------------------------
const server = spawn(npx, ["next", "start", "-p", String(PORT)], {
  cwd: root,
  shell: process.platform === "win32",
  stdio: ["ignore", "ignore", "inherit"],
  env: {
    ...process.env,
    APP_ENV: "test",
    PGLITE_DIR: "memory://",
    DATABASE_URL: "",
    NEXT_TELEMETRY_DISABLED: "1",
    PAYMENTS_SANDBOX: "true",
    SESSION_SECRET: "lighthouse-session-secret-not-for-production",
    ADMIN_BOOTSTRAP_EMAIL: ADMIN.email,
    ADMIN_BOOTSTRAP_PASSWORD: ADMIN.password,
    // Usage statistics off: the question would be measured as part of every page.
    ANALYTICS_PROVIDER: "",
    STRIPE_SECRET_KEY: "",
    STRIPE_WEBHOOK_SECRET: "",
    RESEND_API_KEY: "",
    SMTP_HOST: "",
  },
});
const stopServer = () => {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"], { stdio: "ignore" });
  else server.kill("SIGTERM");
};

const work = fs.mkdtempSync(path.join(os.tmpdir(), "em-lighthouse-"));
const outDir = path.join(root, "test-results", "lighthouse");
fs.mkdirSync(outDir, { recursive: true });

async function main() {
  for (let i = 0; ; i++) {
    const up = await fetch(`${BASE}/api/health`)
      .then((r) => r.ok)
      .catch(() => false);
    if (up) break;
    if (i > 90) throw new Error("the site did not start");
    await sleep(1000);
  }

  // --- the shop in a state where checkout exists -----------------------------------------------------------------
  const channel = process.env.PW_CHANNEL === "" ? undefined : (process.env.PW_CHANNEL ?? "chrome");
  const browser = await chromium.launch({ channel });
  try {
    const page = await browser.newPage();
    await page.goto(`${BASE}/admin/login`);
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill(ADMIN.password);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL((u) => u.pathname === "/admin");

    await page.goto(`${BASE}/admin/inventory/${ENGINE.id}`);
    await page.locator("#price_mode").selectOption("fixed");
    await page.locator("#price_eur").fill("9840");
    await page.getByLabel("Verification of price").selectOption("verified");
    await page.locator("#vat_included").selectOption("yes");
    await page.getByLabel("VAT rate in percent").fill("23");
    await page.getByLabel("Verification of vat").selectOption("verified");
    await page.locator("#stock_status").selectOption("available");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForURL(/saved=1/);

    await page.goto(`${BASE}/admin/settings`);
    const ordering = page.locator("form#ordering");
    await ordering.getByRole("checkbox", { name: "Allow direct ordering of eligible listings" }).check();
    await ordering.getByRole("checkbox", { name: /Confirm fitment and delivery by hand/ }).uncheck();
    await ordering.getByLabel(/Confirmed delivery prices/).fill("SK = 120");
    await ordering.getByRole("button", { name: "Save ordering" }).click();
    await page.waitForURL(/saved=ordering/);
  } finally {
    await browser.close();
  }
  // Lighthouse starts its own browser: the one Playwright installed where no channel is named (CI), else Chrome.
  const lighthouseEnv = { ...process.env, ...(channel ? {} : { CHROME_PATH: chromium.executablePath() }) };
  // On CI's Linux machines that browser cannot start with Chrome's sandbox (unprivileged user namespaces are
  // restricted there) and exits before Lighthouse can reach it. Playwright starts it without the sandbox for
  // the same reason. The only pages loaded are this build's own, on a machine that is thrown away afterwards.
  const chromeFlags = ["--headless=new", ...(process.env.CI && process.platform === "linux" ? ["--no-sandbox"] : [])].join(" ");
  const cartHeader = path.join(work, "cart.json");
  fs.writeFileSync(cartHeader, JSON.stringify({ Cookie: `em_cart=${ENGINE.id}` }));

  // --- measure -------------------------------------------------------------------------------------------------
  const rows = [];
  const failures = [];
  for (const [name, budget] of pages) {
    const runs = [];
    for (let r = 1; r <= RUNS; r++) {
      const out = path.join(outDir, `${name}-${r}.json`);
      // A measurement can fail for reasons that have nothing to do with the page (Chrome did not record a
      // trace on a busy machine). It is tried up to three times; a page that cannot be measured at all still
      // fails the run. A measurement that succeeded is never repeated to get a better number.
      let lhr = null;
      let problem = "";
      for (let attempt = 1; attempt <= 3 && !lhr; attempt++) {
        fs.rmSync(out, { force: true });
        const res = spawnSync(
          npx,
          [
            "--yes",
            LIGHTHOUSE,
            `${BASE}${budget.path}`,
            "--output=json",
            `--output-path=${out}`,
            "--quiet",
            "--only-categories=performance,accessibility,best-practices,seo",
            `--chrome-flags=${chromeFlags}`,
            ...(budget.cart ? [`--extra-headers=${cartHeader}`] : []),
          ],
          { cwd: root, env: lighthouseEnv, shell: process.platform === "win32", stdio: ["ignore", "ignore", "inherit"], timeout: 180_000 },
        );
        if (res.status !== 0 || !fs.existsSync(out)) {
          problem = `Lighthouse did not finish for ${name} (run ${r})`;
        } else {
          const report = JSON.parse(fs.readFileSync(out, "utf8"));
          if (report.runtimeError) problem = `Lighthouse could not measure ${budget.path}: ${report.runtimeError.message}`;
          else lhr = report;
        }
        if (!lhr && attempt < 3) console.error(`${problem}; trying again (${attempt + 1} of 3)`);
      }
      if (!lhr) throw new Error(problem);
      // The page measured must be the page asked for: a redirect to the cart would make "checkout" meaningless.
      const final = new URL(lhr.finalDisplayedUrl ?? lhr.finalUrl).pathname;
      if (final !== budget.path) throw new Error(`${name}: asked for ${budget.path}, measured ${final}`);
      runs.push({
        performance: lhr.categories.performance.score,
        accessibility: lhr.categories.accessibility.score,
        "best-practices": lhr.categories["best-practices"].score,
        seo: lhr.categories.seo.score,
        lcp: lhr.audits["largest-contentful-paint"].numericValue,
        cls: lhr.audits["cumulative-layout-shift"].numericValue,
        tbt: lhr.audits["total-blocking-time"].numericValue,
        bytes: lhr.audits["total-byte-weight"].numericValue,
      });
    }
    const got = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((x) => x[k]))]));
    rows.push({ name, ...got });
    // checkout is kept out of search engines on purpose, so its search score has no budget (null in the file).
    // On CI the three measures that depend on the machine's speed have their own, looser budgets ("ci" in the file).
    failures.push(...overBudget(name, got, limitsFor(budgets, name, { ci: Boolean(process.env.CI) })));
  }

  const pct = (v) => String(Math.round(v * 100)).padStart(4);
  console.log(`\nLighthouse ${LIGHTHOUSE.split("@")[1]}, mobile, median of ${RUNS} run${RUNS === 1 ? "" : "s"}\n`);
  console.log("page       perf  a11y  best   seo    LCP ms    TBT ms    CLS   transfer KB");
  for (const r of rows) {
    console.log(
      `${r.name.padEnd(9)} ${pct(r.performance)}  ${pct(r.accessibility)}  ${pct(r["best-practices"])}  ${pct(r.seo)}  ${String(Math.round(r.lcp)).padStart(8)}  ${String(Math.round(r.tbt)).padStart(8)}  ${r.cls.toFixed(3)}  ${String(Math.round(r.bytes / 1024)).padStart(10)}`,
    );
  }
  fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify({ lighthouse: LIGHTHOUSE, runs: RUNS, rows }, null, 2));
  if (failures.length) {
    console.error(`\nOver budget:\n  ${failures.join("\n  ")}`);
    process.exitCode = 1;
  } else {
    console.log("\nEvery page is within its budget.");
  }
}

try {
  await main();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  stopServer();
  fs.rmSync(work, { recursive: true, force: true });
}
