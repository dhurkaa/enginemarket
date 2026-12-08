// Screenshots of the admin for design review: node scripts/shot-admin.mjs <outDir> [width] [height] [path ...]
// Signs in with the local development admin from .env.local (never printed). Not part of the test suite.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const [outDir = "shots-admin", w = "1440", h = "900", ...only] = process.argv.slice(2);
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
const PAGES = only.length
  ? only.map((p) => [p.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "overview", p.startsWith("/") ? p : `/${p}`])
  : [
      ["overview", "/admin"],
      ["orders", "/admin/orders"],
      ["leads", "/admin/leads"],
      ["inventory", "/admin/inventory"],
      ["editor", "/admin/inventory/em-0001"],
      ["reviews", "/admin/reviews"],
      ["settings", "/admin/settings"],
      ["team", "/admin/team"],
      ["security", "/admin/security"],
    ];

fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL === "" ? undefined : (process.env.PW_CHANNEL ?? "chrome") });
const ctx = await browser.newContext({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(`${base}/admin/login`, { waitUntil: "networkidle" });
await page.getByLabel("Email").fill(env.ADMIN_BOOTSTRAP_EMAIL ?? "");
await page.getByLabel("Password").fill(env.ADMIN_BOOTSTRAP_PASSWORD ?? "");
await page.getByRole("button", { name: /sign in/i }).click();
await page.waitForURL((u) => !u.pathname.endsWith("/admin/login"), { timeout: 15000 });
if (only.length === 0) {
  await page.goto(`${base}/admin/login`, { waitUntil: "networkidle" });
}
for (const [name, p] of PAGES) {
  await page.goto(base + p, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  if (process.env.SHOT_PALETTE) {
    await page.keyboard.press("Control+K");
    await page.getByRole("combobox").fill(process.env.SHOT_PALETTE);
    await page.waitForTimeout(700);
  }
  await page.screenshot({ path: path.join(outDir, `${name}-${w}.png`), fullPage: !process.env.SHOT_PALETTE });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log(`${name}-${w}.png overflow=${overflow} url=${new URL(page.url()).pathname}`);
  if (overflow > 0) {
    const wide = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      return [...document.querySelectorAll("main *")]
        .filter((el) => el.getBoundingClientRect().right > vw + 1)
        .slice(0, 8)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(el.getBoundingClientRect().right)}`);
    });
    console.log(wide.join(" | "));
  }
}
await browser.close();
