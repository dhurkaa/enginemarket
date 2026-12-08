import { expect, test } from "@playwright/test";

// Engineering hygiene that is visible in a browser: fonts come from this site, never from a font service.

test.describe("Fonts", () => {
  test("the storefront loads its typefaces from this site and nothing from Google", async ({ page }) => {
    const outside: string[] = [];
    const fonts: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) outside.push(r.url());
      if (r.resourceType() === "font") fonts.push(u.origin + u.pathname);
    });
    await page.goto("/engines", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    expect(outside).toEqual([]);
    expect(fonts.length).toBeGreaterThan(0);
    for (const f of fonts) expect(f.startsWith(new URL(page.url()).origin), f).toBe(true);
    const used = await page.evaluate(() => ({
      text: document.fonts.check('16px "manrope"'),
      data: document.fonts.check('16px "geistMono"'),
      heading: getComputedStyle(document.querySelector("h1")!).fontFamily,
      code: getComputedStyle(document.querySelector(".card__code")!).fontFamily,
    }));
    expect(used.text).toBe(true);
    expect(used.data).toBe(true);
    expect(used.heading.toLowerCase()).toContain("manrope");
    expect(used.code.toLowerCase()).toContain("geistmono");
  });

  test("the extended-Latin file is fetched only when a page shows such a character", async ({ page }) => {
    const fonts: string[] = [];
    page.on("request", (r) => r.resourceType() === "font" && fonts.push(new URL(r.url()).pathname));
    await page.goto("/about", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    expect(fonts.some((f) => /latin_ext/.test(f))).toBe(false);
    await page.evaluate(async () => {
      const p = document.createElement("p");
      p.textContent = "Žilina, Košice, Łódź";
      document.querySelector("main")!.append(p);
      await document.fonts.load('16px "manrope"', "Žš");
    });
    await expect.poll(() => fonts.some((f) => /manrope_latin_ext/.test(f))).toBe(true);
  });
});
