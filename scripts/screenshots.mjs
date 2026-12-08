// Captures the public pages at phone and desktop width: `node scripts/screenshots.mjs <label> [baseUrl]`.
// Writes docs/screenshots/<label>/<page>-<width>.png. Uses the installed Chrome (PW_CHANNEL="" for Chromium).
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const label = process.argv[2] ?? "current";
const base = (process.argv[3] ?? "http://localhost:3000").replace(/\/$/, "");
const out = path.join(process.cwd(), "docs", "screenshots", label);
fs.mkdirSync(out, { recursive: true });

const PAGES = [
  ["home", "/"],
  ["engines", "/engines"],
  ["engine", "/engines/b58b30b-bmw-em-0001"],
  ["sourcing", "/sourcing"],
  ["workshops", "/workshops"],
  ["standards", "/standards"],
  ["delivery", "/delivery"],
  ["about", "/about"],
  ["contact", "/contact"],
  ["cart", "/cart"],
  ["engines-list", "/engines?view=list"],
  ["compare", "/compare?ids=em-0001,em-0003,em-0024"],
  ["saved", "/saved"],
];
const WIDTHS = [
  [390, 844],
  [1440, 900],
];

const channel = process.env.PW_CHANNEL === "" ? undefined : (process.env.PW_CHANNEL ?? "chrome");
const browser = await chromium.launch({ channel });
for (const [w, h] of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const [name, p] of PAGES) {
    await page.goto(base + p, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    // Walk down the page so lazily loaded photographs are in before the full-page capture.
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(out, `${name}-${w}.png`), fullPage: true });
    console.log(`${label}/${name}-${w}.png`);
  }
  await ctx.close();
}
await browser.close();
