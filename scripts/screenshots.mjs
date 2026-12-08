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
  ["contact", "/contact"],
  ["cart", "/cart"],
];
const WIDTHS = [
  [390, 844],
  [1440, 900],
];

const channel = process.env.PW_CHANNEL === "" ? undefined : (process.env.PW_CHANNEL ?? "chrome");
const browser = await chromium.launch({ channel });
for (const [w, h] of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce", deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const [name, p] of PAGES) {
    await page.goto(base + p, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(out, `${name}-${w}.png`), fullPage: true });
    console.log(`${label}/${name}-${w}.png`);
  }
  await ctx.close();
}
await browser.close();
