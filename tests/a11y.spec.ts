import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

async function violations(page: Page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async (tags) => {
    const r = await (
      window as unknown as { axe: { run: (d: Document, o: unknown) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }
    ).axe.run(document, {
      runOnly: { type: "tag", values: tags },
    });
    return r.violations.map((v) => `${v.id} [${v.impact}]: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
  }, TAGS);
}

const PAGES = [
  "/",
  "/engines",
  "/engines?view=list",
  "/engines/b58b30b-bmw-em-0001",
  "/saved",
  "/compare?ids=em-0001,em-0003,em-0024",
  "/sourcing",
  "/workshops",
  "/standards",
  "/delivery",
  "/about",
  "/reviews",
  "/contact",
  "/cart",
  "/legal/terms",
  "/engines?q=ZZZ999",
  "/no-such-page",
  // Other languages: the same pages, plus the two places where English text sits inside a translated page.
  "/sk",
  "/de/engines",
  "/cs/contact",
  "/sk/legal/terms",
  "/de/engines/b58b30b-bmw-em-0001",
];

for (const vp of [
  { name: "phone", width: 390, height: 844, mobile: true },
  { name: "desktop", width: 1440, height: 900, mobile: false },
]) {
  test.describe(`Accessibility, ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, reducedMotion: "reduce" });

    test("every public page passes axe", async ({ page }) => {
      const all: string[] = [];
      for (const path of PAGES) {
        await page.goto(path, { waitUntil: "networkidle" });
        all.push(...(await violations(page)).map((v) => `${path}: ${v}`));
      }
      expect(all).toEqual([]);
    });

    test("the usage statistics question passes axe, alone and next to the compare tray", async ({ browser }) => {
      // A visitor who has not answered yet (every other test starts from "no").
      const context = await browser.newContext({
        storageState: { cookies: [], origins: [] },
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.mobile,
        hasTouch: vp.mobile,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const all: string[] = [];
      for (const path of ["/", "/engines", "/legal/cookies"]) {
        await page.goto(path, { waitUntil: "networkidle" });
        await expect(page.getByRole("region", { name: "Usage statistics" })).toBeVisible();
        all.push(...(await violations(page)).map((v) => `${path}: ${v}`));
      }
      // The question never covers the page's own controls: the main navigation and search stay reachable.
      await page.goto("/engines", { waitUntil: "networkidle" });
      const box = (await page.getByRole("region", { name: "Usage statistics" }).boundingBox())!;
      expect(box.y).toBeGreaterThan(vp.height / 2);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      expect(all).toEqual([]);
      await context.close();
    });

    test("dialogs, the finder and the drawers pass axe while open", async ({ page }) => {
      const all: string[] = [];
      await page.goto("/engines/b58b30b-bmw-em-0001", { waitUntil: "networkidle" });
      await page.locator(".pdp__actions").getByRole("link", { name: "Request a quote" }).click();
      const quote = page.getByRole("dialog", { name: "Request a quote" });
      await quote.getByRole("button", { name: "Request a quote" }).click();
      await expect(quote.getByText("Enter your name.")).toBeVisible();
      all.push(...(await violations(page)).map((v) => `quote dialog: ${v}`));
      await page.keyboard.press("Escape");
      await expect(quote).toBeHidden();
      await page.getByRole("button", { name: "Open photos full screen" }).click();
      all.push(...(await violations(page)).map((v) => `lightbox: ${v}`));
      await page.goto("/", { waitUntil: "networkidle" });
      await page.getByRole("combobox", { name: "Search by engine code" }).fill("b58");
      await expect(page.getByRole("option").first()).toBeVisible();
      all.push(...(await violations(page)).map((v) => `finder: ${v}`));
      if (vp.mobile) {
        await page.goto("/engines", { waitUntil: "networkidle" });
        await page.getByRole("button", { name: "Filters" }).click();
        await expect(page.getByRole("dialog", { name: "Filter inventory" })).toBeVisible();
        all.push(...(await violations(page)).map((v) => `filter drawer: ${v}`));
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: "Open menu" }).click();
        await expect(page.getByRole("dialog", { name: "Main" })).toBeVisible();
        all.push(...(await violations(page)).map((v) => `menu: ${v}`));
      }
      expect(all).toEqual([]);
    });
  });
}
