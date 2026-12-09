import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { B58 } from "./helpers";

// What search engines and link previews are told: never more than the page shows.

const structured = async (page: Page) => (await page.locator('script[type="application/ld+json"]').allTextContents()).map((b) => JSON.parse(b) as Record<string, unknown>);

async function adminLogin(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.describe("Structured data and share images", () => {
  test("the catalogue lists the engines it shows, in the order it shows them", async ({ page }) => {
    await page.goto("/engines?sort=code");
    const shown = await page.locator("article.card .card__code a").evaluateAll((links) => [...new Set(links.map((a) => (a as HTMLAnchorElement).pathname))]);
    const list = (await structured(page)).find((d) => d["@type"] === "ItemList") as { numberOfItems: number; itemListElement: { position: number; url: string; name: string }[] };
    expect(list).toBeTruthy();
    expect(list.itemListElement.length).toBeGreaterThan(5);
    expect(list.numberOfItems).toBe(list.itemListElement.length);
    expect(list.itemListElement.map((i) => i.position)).toEqual(list.itemListElement.map((_, i) => i + 1));
    expect(list.itemListElement.map((i) => new URL(i.url).pathname)).toEqual(shown);
    for (const i of list.itemListElement) expect(i.name).toMatch(/\S+ \S+/);

    // A filtered view lists the filtered engines, not the whole stock.
    await page.goto("/engines?brand=mercedes");
    const filtered = (await structured(page)).find((d) => d["@type"] === "ItemList") as { numberOfItems: number; itemListElement: { name: string }[] };
    expect(filtered.numberOfItems).toBeLessThan(list.numberOfItems);
    for (const i of filtered.itemListElement) expect(i.name).toMatch(/^Mercedes/);
  });

  test("a price reaches search engines only once it is verified", async ({ page, browser }) => {
    const id = "em-0022";
    const path = "/engines/n63b44d-bmw-em-0022";
    const admin = await (await browser.newContext()).newPage();
    await adminLogin(admin);
    const save = async (fill: () => Promise<void>) => {
      await admin.goto(`/admin/inventory/${id}`);
      await fill();
      await admin.getByRole("button", { name: "Save", exact: true }).click();
      await expect(admin).toHaveURL(/saved=1/);
    };
    const product = async () => {
      await page.goto(path);
      return (await structured(page)).find((d) => d["@type"] === "Product")!;
    };

    // As seeded the listing is "price on request": no offer, no figure anywhere.
    const before = await product();
    expect(before.offers).toBeUndefined();
    expect(JSON.stringify(before)).not.toMatch(/price/i);

    // A fixed price that is not verified cannot be on a public page at all: saving it takes the listing down.
    await admin.goto(`/admin/inventory/${id}`);
    await admin.locator("#price_mode").selectOption("fixed");
    await admin.locator("#price_eur").fill("6150");
    await admin.getByLabel("Verification of price").selectOption("pending");
    await admin.getByRole("button", { name: "Save", exact: true }).click();
    await expect(admin.getByRole("alert").filter({ hasText: "Saved, but not published: A fixed price must be marked verified" })).toBeVisible();
    expect((await page.goto(path))!.status()).toBe(404);

    // Verified, and published again: now the offer carries it.
    await save(async () => {
      await admin.getByLabel("Verification of price").selectOption("verified");
    });
    await admin.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(admin.getByRole("button", { name: "Unpublish" })).toBeVisible();
    const verified = await product();
    expect(verified.offers).toMatchObject({ "@type": "Offer", price: "6150.00", priceCurrency: "EUR" });
    await expect(page.locator(".offer__price")).toContainText("€6,150");

    // Back to how the listing was, for the tests that follow.
    await save(async () => {
      await admin.locator("#price_mode").selectOption("on_request");
    });
    expect((await product()).offers).toBeUndefined();
    await admin.context().close();
  });

  test("every engine has its own share image, drawn from the listing", async ({ page, request }) => {
    const images: Buffer[] = [];
    for (const path of [B58.path, "/engines/n63b44d-bmw-em-0022"]) {
      await page.goto(path);
      const url = await page.locator('meta[property="og:image"]').getAttribute("content");
      expect(url, path).toContain(`${path}/opengraph-image`);
      await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
      await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute("content", "630");
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
      const res = await request.get(new URL(url!).pathname + new URL(url!).search);
      expect(res.status(), path).toBe(200);
      expect(res.headers()["content-type"]).toBe("image/png");
      expect(res.headers()["cache-control"]).toBe("public, max-age=86400");
      const body = await res.body();
      // PNG signature, then the size in the header chunk: 1200 x 630.
      expect(body.subarray(1, 4).toString()).toBe("PNG");
      expect([body.readUInt32BE(16), body.readUInt32BE(20)]).toEqual([1200, 630]);
      images.push(body);
    }
    expect(images[0].equals(images[1])).toBe(false);
    expect((await request.get("/engines/nothing-em-9999/opengraph-image")).status()).toBe(404);
  });
});
