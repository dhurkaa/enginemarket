import { expect, test } from "@playwright/test";
import { B58, expectNoSidewaysScroll } from "./helpers";

// Journeys for the storefront tools: list view, saving, comparing, recently viewed, the car finder, the
// engine page's offer panel and the printed specification sheet.

const results = (page: import("@playwright/test").Page) => page.locator("#results ul.cards");

test.describe("Catalogue tools", () => {
  test("list view lives in the address, shows the same listings and survives a filter", async ({ page, request }) => {
    const api = await (await request.get("/api/stock")).json();
    await page.goto("/engines");
    await page.getByRole("group", { name: "View" }).getByRole("link", { name: "List" }).click();
    await expect(page).toHaveURL(/view=list/);
    await expect(results(page)).toHaveClass(/cards--list/);
    await expect(results(page).locator("> li")).toHaveCount(api.total);
    await page.getByRole("checkbox", { name: "Mercedes-Benz" }).check();
    await expect(page).toHaveURL(/brand=mercedes-benz/);
    await expect(page).toHaveURL(/view=list/);
    await page.reload();
    await expect(results(page)).toHaveClass(/cards--list/);
  });

  test("every card states its key facts and how to get a price", async ({ page }) => {
    await page.goto(`/engines?q=${B58.code}`);
    const card = results(page).locator("> li").first();
    await expect(card.locator(".card__facts")).toContainText("2,998 cm³");
    await expect(card.locator(".card__facts")).toContainText("New");
    await expect(card.locator(".card__facts")).toContainText("0 km");
    await expect(card.locator(".card__foot")).toContainText("Price and stock on request");
  });

  test("the engine family filter narrows the list, lives in the address and comes off again", async ({ page, request }) => {
    const api = await (await request.get("/api/stock")).json();
    await page.goto("/engines");
    const families = page.getByRole("group", { name: "Engine family" });
    // Each family with its number of listings; together they account for every listing.
    const rows = await families
      .locator("label")
      .evaluateAll((labels) => labels.map((l) => ({ name: (l.querySelector("input") as HTMLInputElement).value, count: Number(l.querySelector("small")!.textContent) })));
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.reduce((sum, r) => sum + r.count, 0)).toBe(api.total);
    // Whatever is in stock when this runs: the family with the most listings, and one other.
    const [first, second] = rows;
    expect(first.count).toBeGreaterThanOrEqual(second.count);
    const box = (name: string) => families.locator(`input[value="${name}"]`);

    await box(first.name).check();
    await expect(page).toHaveURL(new RegExp(`family=${first.name}`));
    await expect(results(page).locator("> li")).toHaveCount(first.count);
    for (const family of await results(page).locator(".card__family").allTextContents()) expect(family.startsWith(`${first.name} family`)).toBe(true);
    // Two families add up; the choice survives a reload.
    await box(second.name).check();
    await expect(page).toHaveURL(new RegExp(`family=${first.name}&family=${second.name}`));
    await expect(results(page).locator("> li")).toHaveCount(first.count + second.count);
    await page.reload();
    await expect(box(first.name)).toBeChecked();
    await expect(box(second.name)).toBeChecked();
    await page.getByRole("link", { name: `Remove filter: ${second.name} family` }).click();
    await expect(page).toHaveURL(new RegExp(`family=${first.name}$`));
    await expect(results(page).locator("> li")).toHaveCount(first.count);
    // A filtered list is not for search engines; a family that does not exist finds nothing, and says so.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.goto("/engines?family=NOPE");
    await expect(page.getByRole("heading", { name: "No matching engines found." })).toBeVisible();
  });

  test("a photograph without a cut-out stands whole on the same stage as the cut-outs", async ({ page }) => {
    await page.goto("/engines");
    const stages = new Set<string>();
    const fits = new Set<string>();
    for (const media of await page.locator(".card__media").all()) {
      stages.add(await media.evaluate((el) => getComputedStyle(el).backgroundImage));
      fits.add(await media.locator("img").evaluate((el) => getComputedStyle(el).objectFit));
    }
    // One stage for every card, and no photograph cropped to fill it.
    expect(stages.size).toBe(1);
    expect([...fits]).toEqual(["contain"]);
    expect(await page.locator(".card__media--photo").count()).toBeGreaterThan(0);
  });

  test("filters show how many listings each choice holds, and only choices that split the stock", async ({ page, request }) => {
    const api = await (await request.get("/api/stock")).json();
    await page.goto("/engines");
    const bmw = page.locator("form.filters label", { hasText: "BMW / BMW Group" }).locator("small");
    expect(Number(await bmw.textContent())).toBeGreaterThan(0);
    expect(Number(await bmw.textContent())).toBeLessThan(api.total);
    await expect(page.getByRole("group", { name: "Fuel" })).toBeVisible();
    // "In stock now" is offered only while some, but not all, listings are in stock.
    const inStock = page.locator("form.filters label", { hasText: "In stock now" });
    if (await inStock.count()) {
      const n = Number(await inStock.locator("small").textContent());
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThan(api.total);
    }
  });
});

test.describe("Saving and comparing", () => {
  test("a saved engine is kept in the browser, counted in the header and listed on the Saved page", async ({ page }) => {
    await page.goto(`/engines?q=${B58.code}`);
    const card = results(page).locator("> li").first();
    await card.hover();
    await card.getByRole("button", { name: `Save ${B58.label}` }).click();
    await expect(card.getByRole("button", { name: `Remove ${B58.label} from saved` })).toHaveAttribute("aria-pressed", "true");
    const link = page.getByRole("banner").getByRole("link", { name: "Saved engines, 1 listing" });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/saved$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Saved engines");
    await expect(page.getByRole("status").filter({ hasText: "1 saved listing" })).toBeVisible();
    await expect(page.locator("ul.cards .card__code").first()).toHaveText(B58.code);
    await page.reload();
    await expect(page.locator("ul.cards .card__code").first()).toHaveText(B58.code);
    await page.getByRole("button", { name: "Remove all" }).click();
    await expect(page.getByRole("heading", { name: "Nothing saved yet." })).toBeVisible();
  });

  test("two listings go into the tray and open side by side, with differences marked; a fourth is refused", async ({ page }) => {
    await page.goto("/engines?view=list");
    const rows = results(page).locator("> li");
    const tray = page.getByRole("complementary", { name: "Comparison" });
    await expect(tray).toBeHidden();
    await rows
      .nth(0)
      .getByRole("button", { name: /^Add .* to the comparison$/ })
      .click();
    await expect(tray).toBeVisible();
    await expect(tray.getByText("Add one more")).toBeVisible();
    await rows
      .nth(1)
      .getByRole("button", { name: /^Add .* to the comparison$/ })
      .click();
    await rows
      .nth(2)
      .getByRole("button", { name: /^Add .* to the comparison$/ })
      .click();
    await expect(tray.getByText("Compare 3 of 3")).toBeVisible();
    await expect(rows.nth(3).getByRole("button", { name: /The comparison holds 3 listings/ })).toHaveAttribute("aria-disabled", "true");

    await tray.getByRole("link", { name: "Compare" }).click();
    await expect(page).toHaveURL(/\/compare\?ids=em-\d+,em-\d+,em-\d+$/);
    const table = page.locator(".compare table");
    await expect(table.locator("thead th")).toHaveCount(3);
    await expect(table.getByRole("rowheader", { name: /^Displacement/ }).first()).toBeVisible();
    await expect(table.locator("tr[data-differs]").first()).toBeVisible();
    await expect(table.getByText("Engine family, published figures")).toBeVisible();

    // Removing one updates the address and the browser's list.
    await table
      .getByRole("link", { name: /^Remove .* from the comparison$/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/compare\?ids=em-\d+,em-\d+$/);
    await expect(page.getByRole("complementary", { name: "Comparison" }).getByText("Compare 2 of 3")).toBeVisible();
  });

  test("the compare page with fewer than two listings explains what to do", async ({ page }) => {
    await page.goto("/compare?ids=em-0001");
    await expect(page.getByRole("heading", { name: "Choose two or three listings to compare." })).toBeVisible();
    await page.goto("/compare?ids=nonsense,%27%3B--");
    await expect(page.getByRole("heading", { name: "Choose two or three listings to compare." })).toBeVisible();
  });

  test("an opened listing appears under Recently viewed in the inventory, not on its own page", async ({ page }) => {
    await page.goto(B58.path);
    await expect(page.getByRole("heading", { name: "Recently viewed" })).toHaveCount(0);
    await page.goto("/engines");
    const recent = page.locator("section.strip", { has: page.getByRole("heading", { name: "Recently viewed" }) });
    await expect(recent.locator(".card__code")).toHaveText([B58.code]);
  });
});

test.describe("Engine page offer", () => {
  test("availability, price and the actions lead the page; SKU and sources sit with the unit's data", async ({ page }) => {
    await page.goto(B58.path);
    const offer = page.locator(".offer");
    await expect(offer.locator(".status")).toHaveText("Enquire for current stock");
    await expect(offer.locator(".offer__price")).toHaveText("Price on request");
    await expect(offer.getByRole("link", { name: "Request a quote" })).toBeVisible();
    await expect(offer.getByRole("button", { name: "Save" })).toBeVisible();
    await expect(offer.getByRole("button", { name: "Print spec sheet" })).toBeVisible();
    await expect(page.locator(".spec-head")).toContainText("EM-0001-B58B30B");
    await expect(page.locator(".spec__legend")).toContainText("verified on this unit");
    await expect(page.getByRole("heading", { name: "Related listings" })).toBeVisible();
  });

  test("printed, the page is a specification sheet: data and photo, no navigation or buttons", async ({ page }) => {
    await page.goto(B58.path);
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("banner")).toBeHidden();
    await expect(page.locator(".offer")).toBeHidden();
    await expect(page.locator(".site-footer")).toBeHidden();
    const spec = page.locator(".pdp dl.spec");
    await expect(spec.locator("div.print-only", { hasText: "Availability" })).toBeVisible();
    await expect(spec.locator("div.print-only", { hasText: "Price" })).toContainText("Price on request");
    await expect(page.locator(".stage").first()).toBeVisible();
  });
});

test.describe("Find by car", () => {
  test("make, series and model lead to the engine the car was built with", async ({ page }) => {
    await page.goto("/");
    const finder = page.locator(".car-finder");
    await finder.scrollIntoViewIfNeeded();
    await finder.getByRole("group", { name: "Make" }).getByRole("button", { name: "BMW", exact: true }).click();
    await finder.getByRole("group", { name: "Series" }).getByRole("button", { name: "3 Series" }).click();
    const model = finder.getByRole("link", { name: /M340i/ });
    await expect(model).toContainText("built with the BMW B58");
    await expect(model).toContainText(/\d+ listings?/);
    await model.click();
    await expect(page).toHaveURL(/\/engines\?q=B58&car=/);
    await expect(page.getByRole("heading", { name: /BMW 3 Series M340i/ })).toBeVisible();
  });

  test("a car whose engine we do not hold leads to a sourcing request, never to a claim", async ({ page }) => {
    await page.goto("/");
    const finder = page.locator(".car-finder");
    const source = finder.getByRole("link").filter({ hasText: "Ask us to source it" });
    const makes = finder.getByRole("group", { name: "Make" }).getByRole("button");
    let found = false;
    for (let m = 0; m < (await makes.count()) && !found; m++) {
      await makes.nth(m).click();
      const series = finder.getByRole("group", { name: "Series" }).getByRole("button");
      for (let s = 0; s < (await series.count()) && !found; s++) {
        await series.nth(s).click();
        found = (await source.count()) > 0;
      }
    }
    test.skip(!found, "every car in the data has stock in this seed");
    await source.first().click();
    await expect(page).toHaveURL(/\/sourcing\?code=/);
  });
});

test.describe("New screens fit a phone", () => {
  test.use({ viewport: { width: 360, height: 760 } });
  for (const path of ["/", "/engines?view=list", "/saved", "/compare?ids=em-0001,em-0003,em-0024", B58.path]) {
    test(`${path} has no sideways scroll at 360 px`, async ({ page }) => {
      await page.goto(path);
      await expectNoSidewaysScroll(page);
    });
  }
});

test.describe("Engine page layout", () => {
  test("on a short laptop screen the photographs stay beside the data instead of leaving the column empty", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 650 });
    await page.goto(B58.path);
    const media = page.locator(".pdp__media");
    // The stage gives way to the window: the whole gallery fits under the header.
    const fits = async () => {
      const box = (await media.boundingBox())!;
      const header = (await page.locator(".site-header").boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(650);
    };
    await fits();
    // Scrolled into the data, the gallery is still there beside it.
    await page.evaluate(() => window.scrollTo(0, 420));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(420);
    // (Further down the two columns end together and the gallery leaves with them.)
    await expect(media).toBeInViewport({ ratio: 0.99 });
    await fits();
  });

  test("what a buyer needs to hear stands in the offer panel, under the buttons", async ({ page }) => {
    await page.goto(B58.path);
    const offer = page.locator(".offer");
    await expect(offer.locator(".assure li")).toHaveCount(3);
    await expect(offer.locator(".assure")).toContainText("confirmed against the VIN before dispatch");
    const buttons = (await offer.locator(".pdp__actions").boundingBox())!;
    const lines = (await offer.locator(".assure").boundingBox())!;
    expect(lines.y).toBeGreaterThanOrEqual(buttons.y + buttons.height);
    expect(lines.y - (buttons.y + buttons.height)).toBeLessThan(40);
  });

  test("on a wide screen the actions follow once the offer panel has scrolled away, naming the engine", async ({ page }) => {
    await page.goto(B58.path);
    const bar = page.locator(".buy-bar");
    await expect(bar).toHaveAttribute("data-show", "false");
    await page.locator(".about-engine").scrollIntoViewIfNeeded();
    await expect(bar).toHaveAttribute("data-show", "true");
    await expect(bar).toBeInViewport();
    await expect(bar.locator(".buy-bar__what")).toContainText("BMW B58B30B");
    // In line with the page's content column.
    const wrap = (await page
      .locator(".about-engine .wrap")
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight) };
      }))!;
    const inner = await bar.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight) };
    });
    expect(Math.abs(inner.left - wrap.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(inner.right - wrap.right)).toBeLessThanOrEqual(1);
    await bar.getByRole("link", { name: "Request a quote" }).click();
    await expect(page.locator("#quote-dialog")).toBeVisible();
  });

  test("on a phone the gallery controls are finger-sized and stand at the foot of the stage, off the engine", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 780 });
    await page.goto(B58.path);
    const stage = (await page.locator(".gallery__main .stage").boundingBox())!;
    for (const name of ["stage__prev", "stage__next", "stage__expand"]) {
      const b = (await page.locator(`.gallery__main .${name}`).boundingBox())!;
      expect(b.width, name).toBeGreaterThanOrEqual(44);
      expect(b.height, name).toBeGreaterThanOrEqual(44);
      // In the bottom quarter of the stage.
      expect(b.y, name).toBeGreaterThan(stage.y + stage.height * 0.7);
    }
  });
});

test.describe("With a finger", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const path of ["/", "/engines", "/engines?view=list", B58.path, "/saved", "/cart", "/de/engines"]) {
    test(`${path}: every link and control that stands on its own is at least 44 px, and nothing scrolls sideways`, async ({ page }) => {
      await page.goto(path);
      await page.locator("html[data-ready]").waitFor();
      const small = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("a[href], button, select, summary")) {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || el.closest("[inert], [aria-hidden=true], dialog:not([open]), nextjs-portal")) continue;
          // A link inside a sentence or a list of sources is text, not a target of its own.
          if (el.tagName === "A" && cs.display === "inline" && el.closest("p, li, dd, td, label")) continue;
          if (r.height < 43.5 || r.width < 43.5)
            out.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.width)}x${Math.round(r.height)} "${(el.textContent ?? "").trim().slice(0, 20)}"`);
        }
        return out;
      });
      expect(small).toEqual([]);
      await expectNoSidewaysScroll(page);
    });
  }
});
