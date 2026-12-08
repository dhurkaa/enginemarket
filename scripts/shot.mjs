// One screenshot for design review: node scripts/shot.mjs <path> <out.png> [width] [height] [full|fold] [scrollY] [js]
// `js` is evaluated in the page before the shot (e.g. to fill the saved list). Not part of the test suite.
import { chromium } from "@playwright/test";

const [path = "/", out = "shot.png", w = "1440", h = "900", mode = "fold", scroll = "0", js = ""] = process.argv.slice(2);
const base = process.env.SHOT_BASE ?? "http://localhost:3000";
const channel = process.env.PW_CHANNEL === "" ? undefined : (process.env.PW_CHANNEL ?? "chrome");
const browser = await chromium.launch({ channel });
const ctx = await browser.newContext({ viewport: { width: Number(w), height: Number(h) }, reducedMotion: "reduce", deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(base + (path.startsWith("/") ? path : `/${path}`), { waitUntil: "networkidle" });
if (js) {
  await page.evaluate(js);
  await page.reload({ waitUntil: "networkidle" });
}
await page.evaluate(() => document.fonts.ready);
if (Number(scroll)) await page.evaluate((y) => window.scrollTo(0, y), Number(scroll));
await page.waitForTimeout(400);
await page.screenshot({ path: out, fullPage: mode === "full" });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
console.log(JSON.stringify({ out, overflow, errors: errors.slice(0, 5) }));
await browser.close();
