import { expect, test } from "@playwright/test";
import {
  ALL_PATHS,
  B58,
  PAGES,
  REF,
  actLikeAPerson,
  cards,
  expectNoSidewaysScroll,
  fillEnquiry,
  formAlert,
  freshIp,
  leadBody,
  nextLeadPost,
  ownAddress,
  person,
  resultCount,
  sendButton,
  SAME_ORIGIN,
  whenInteractive,
} from "./helpers";

test.describe("Pages and navigation", () => {
  for (const p of PAGES) {
    test(`${p.path} shows its headline and marks ${p.nav} in the navigation`, async ({ page }) => {
      await page.goto(p.path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(p.h1);
      await expect(page.locator("h1")).toHaveCount(1);
      const nav = page.getByRole("navigation", { name: "Main" });
      await expect(nav.getByRole("link", { name: p.nav, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    });
  }

  test("the header search and Request a quote lead to the inventory search and the quote form", async ({ page }) => {
    await page.goto("/about");
    const header = page.getByRole("banner");
    await header.getByRole("link", { name: "Search engines" }).click();
    await expect(page).toHaveURL(/\/engines#search$/);
    await expect(page.getByLabel("Search by engine code")).toBeVisible();
    await page.getByRole("banner").getByRole("link", { name: "Request a quote" }).click();
    await expect(page).toHaveURL(/\/contact\?type=quote$/);
    await expect(page.getByLabel("Request type")).toHaveValue("quote");
  });

  test("the footer leads on: navigation, the contact address, and nothing about the company or payment that is not set", async ({ page }) => {
    await page.goto("/about");
    const footer = page.getByRole("contentinfo");
    const nav = footer.getByRole("navigation", { name: "Footer" });
    for (const [name, href] of [
      ["Engines", "/engines"],
      ["Find by car", "/#finder-h"],
      ["Sourcing", "/sourcing"],
      ["Saved engines", "/saved"],
      ["Delivery", "/delivery"],
      ["Standards", "/standards"],
      ["Workshops", "/workshops"],
      ["About", "/about"],
    ] as const) {
      await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
    }
    await expect(nav.getByRole("heading", { level: 2 })).toHaveText(["Buy", "Service", "Company"]);
    // The published contact address is a mail link; nothing else is known, so nothing else is shown.
    const contact = footer.getByTestId("footer-contact");
    await expect(contact.getByRole("link")).toHaveCount(1);
    await expect(contact.getByRole("link")).toHaveAttribute("href", /^mailto:[^@]+@[^@]+$/);
    await expect(footer).toContainText("Stock location: Slovakia");
    // No registered company details and no online ordering yet: neither line exists.
    await expect(footer.getByTestId("footer-company")).toHaveCount(0);
    await expect(footer.getByTestId("footer-payment")).toHaveCount(0);
    // No review has been published, so the footer does not send anyone to an empty page.
    await expect(footer.getByRole("link", { name: "Reviews" })).toHaveCount(0);
    // In another language the links stay in that language.
    await page.goto("/de/about");
    const de = page.getByRole("contentinfo");
    await expect(de.getByRole("navigation", { name: "Fußzeile" }).getByRole("link", { name: "Lieferung", exact: true })).toHaveAttribute("href", "/de/delivery");
    await expect(de).toContainText("Lagerstandort: Slowakei");
  });

  test("the footer links to contact and every legal document", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByRole("link", { name: "Contact EngineMarket" })).toHaveAttribute("href", "/contact");
    for (const [name, href] of [
      ["Terms of sale", "/legal/terms"],
      ["Privacy", "/legal/privacy"],
      ["Cookies", "/legal/cookies"],
      ["Imprint", "/legal/imprint"],
    ]) {
      await expect(footer.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
    }
  });

  test("the skip link moves the focus past the header", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
  });

  test("old addresses redirect to the renamed pages", async ({ request }) => {
    for (const [from, to] of [
      ["/trade-account", "/workshops"],
      ["/grades", "/standards"],
    ]) {
      const res = await request.get(from, { maxRedirects: 0 });
      expect(res.status(), from).toBe(308);
      expect(res.headers().location).toBe(to);
    }
  });

  test("an unknown address shows the 404 in the site's style, with the code search", async ({ page }) => {
    const res = await page.goto("/no-such-page");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page isn’t in the catalogue.");
    await expect(page.getByRole("banner")).toBeVisible();
    await page.getByRole("search").getByLabel("Search by engine code").fill("N63B44D");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/engines\?q=N63B44D/);
    await expect(resultCount(page)).toHaveText("1 result");
  });

  test("no console errors and no image without alt text on the main pages", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(`${page.url()}: ${m.text()}`));
    page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
    for (const path of ALL_PATHS) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await page.locator("img:not([alt])").count(), path).toBe(0);
    }
    expect(errors).toEqual([]);
  });
});

test.describe("Search by car", () => {
  test("a car instead of a code lands on its engine's listings, with the car named", async ({ page }) => {
    await page.goto("/engines?q=340i");
    await expect(page).toHaveURL((u) => u.pathname === "/engines" && u.searchParams.get("q") === "B58" && !!u.searchParams.get("car"));
    const fit = page.getByRole("region", { name: /BMW 3 Series 340i/ });
    await expect(fit).toContainText("Fitted at the factory with the BMW B58");
    await expect(fit.getByRole("link", { name: "Check my car by VIN" })).toHaveAttribute("href", new RegExp("^/contact[?]type=fitment&vehicle="));
    expect((await cards(page)).every((c) => c.code.startsWith("B58"))).toBe(true);
    await expect(page.getByLabel("Search by engine code or car")).toHaveValue("BMW 3 Series 340i");
  });

  test("a model range lists every engine it was built with, each opening its listings", async ({ page }) => {
    await page.goto("/engines?q=X5");
    const fit = page.getByRole("region", { name: /Engines built into/ });
    const cars = fit.getByRole("listitem");
    await expect(cars).toHaveCount(4);
    await expect(fit).toContainText("built with the BMW N63");
    await fit.getByRole("link", { name: /xDrive35i/ }).click();
    await expect(page).toHaveURL(/q=N55&car=/);
  });

  test("the finder suggests the car's engine as you type", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("search").getByLabel("Search by engine code or car").fill("g30");
    const list = page.getByRole("listbox");
    await expect(list.getByRole("option", { name: /BMW 5 Series 540i/ })).toContainText("built with the BMW B58");
    await expect(list.getByRole("option", { name: /BMW 5 Series M550i/ })).toContainText("built with the BMW N63");
  });

  test("a brand or an engine code is not a car", async ({ page }) => {
    await page.goto("/engines?q=B58B30B");
    await expect(page.getByRole("region", { name: /Engines built into/ })).toHaveCount(0);
    await expect(resultCount(page)).toHaveText("1 result");
  });
});

test.describe("Home", () => {
  test("the headline, the cut-out engine and the featured listing", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("BMW and Mercedes engines");
    await expect(page.locator(".home-hero__stage img")).toHaveAttribute("src", /cutouts/);
    const featured = page.getByRole("link", { name: /Featured engine/ });
    const code = (await featured.locator("strong").textContent())!.replace(/^\S+\s/, "");
    await featured.click();
    await expect(page).toHaveURL(/\/engines\/[a-z0-9-]+-em-\d{4,}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(code);
  });

  test("the code search finds a listing typed in any case", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("search").getByLabel("Search by engine code").fill("b58b30b");
    await page.getByRole("search").getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/\/engines\?q=b58b30b/);
    await expect(resultCount(page)).toHaveText("1 result");
    expect((await cards(page)).map((c) => c.code)).toEqual(["B58B30B"]);
    await expect(page.getByLabel("Search by engine code")).toHaveValue("b58b30b");
  });

  test("a popular code opens the inventory on it, Mercedes numbers written with their dot", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "139.580", exact: true }).click();
    await expect(resultCount(page)).toHaveText("1 result");
    expect(await cards(page)).toEqual([{ maker: "Mercedes-AMG", code: "139.580", kind: "Engine assembly" }]);
  });

  test("the hero buttons go to the inventory and to sourcing", async ({ page }) => {
    await page.goto("/");
    const hero = page.locator(".home-hero");
    await hero.getByRole("link", { name: "Explore inventory" }).click();
    await expect(page).toHaveURL(/\/engines$/);
    await page.goBack();
    await hero.getByRole("link", { name: "Request sourcing" }).click();
    await expect(page).toHaveURL(/\/sourcing$/);
  });
});

test.describe("Inventory", () => {
  test("lists every published listing the API lists, each with a photo and a link", async ({ page, request }) => {
    const api = await (await request.get("/api/stock")).json();
    await page.goto("/engines");
    await expect(resultCount(page)).toHaveText(`${api.total} results`);
    const list = await cards(page);
    expect(list.length).toBe(api.total);
    expect(list.every((c) => c.code && c.maker && c.kind)).toBe(true);
    await expect(page.locator("#results ul.cards img")).toHaveCount(api.total);
  });

  test("a manufacturer filter applies on tick, lives in the URL and comes off with its chip", async ({ page, request }) => {
    const api = await (await request.get("/api/stock")).json();
    await page.goto("/engines");
    await page.getByRole("checkbox", { name: "Mercedes-Benz" }).check();
    await expect(page).toHaveURL(/brand=mercedes-benz/);
    const list = await cards(page);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((c) => c.maker.startsWith("Mercedes"))).toBe(true);
    expect(list.some((c) => c.maker === "Mercedes-AMG")).toBe(true);

    await page.reload();
    await expect(page.getByRole("checkbox", { name: "Mercedes-Benz" })).toBeChecked();
    await expect(resultCount(page)).toHaveText(`${list.length} results`);

    await page.getByRole("link", { name: "Remove filter: Mercedes-Benz" }).click();
    await expect(page).toHaveURL(/\/engines$/);
    await expect(resultCount(page)).toHaveText(`${api.total} results`);
  });

  test("product types split engine assemblies from components, and both together show everything", async ({ page, request }) => {
    const api = await (await request.get("/api/stock")).json();
    await page.goto("/engines");
    await page.getByRole("checkbox", { name: "Components" }).check();
    await expect(page).toHaveURL(/type=components/);
    const parts = await cards(page);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((c) => c.kind !== "Engine assembly")).toBe(true);

    await page.getByRole("checkbox", { name: "Engine assemblies" }).check();
    await expect(page).toHaveURL(/type=components&type=assembly|type=assembly&type=components/);
    await expect(resultCount(page)).toHaveText(`${api.total} results`);

    await page.getByRole("link", { name: "Reset filters" }).click();
    await expect(page).toHaveURL(/\/engines$/);
    await expect(page.getByRole("checkbox", { name: "Components" })).not.toBeChecked();
  });

  test("filters combine, and a search keeps them", async ({ page }) => {
    await page.goto("/engines?brand=bmw&type=assembly");
    const list = await cards(page);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((c) => c.maker === "BMW" && c.kind === "Engine assembly")).toBe(true);

    await page.getByLabel("Search by engine code").fill("N63");
    await page.getByLabel("Search by engine code").press("Enter");
    await expect(page).toHaveURL(/q=N63/);
    await expect(page).toHaveURL(/brand=bmw/);
    await expect(page).toHaveURL(/type=assembly/);
    expect((await cards(page)).map((c) => c.code)).toEqual(["N63B44D"]);
  });

  test("sorting by engine code orders the cards and stays in the URL", async ({ page }) => {
    await page.goto("/engines");
    await page.getByLabel("Sort", { exact: true }).selectOption("code");
    await expect(page).toHaveURL(/sort=code/);
    const codes = (await cards(page)).map((c) => c.code.replace(/\./g, ""));
    expect(codes).toEqual([...codes].sort());
    await page.reload();
    await expect(page.getByLabel("Sort", { exact: true })).toHaveValue("code");
  });

  test("no match shows the empty state, and its sourcing link carries the code", async ({ page }) => {
    await page.goto("/engines?q=ZZZ999");
    await expect(resultCount(page)).toHaveText("0 results");
    await expect(page.getByRole("heading", { name: "No matching engines found." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Clear filters" })).toHaveAttribute("href", "/engines");
    await page.getByRole("link", { name: "Request engine sourcing" }).click();
    await expect(page).toHaveURL(/\/sourcing\?code=ZZZ999$/);
    await expect(page.getByLabel("Engine code or part")).toHaveValue("ZZZ999");
  });

  test("the whole card opens the listing", async ({ page }) => {
    await page.goto(`/engines?q=${B58.code}`);
    const photo = await page.locator("#results ul.cards > li").first().locator(".card__media").boundingBox();
    await page.mouse.click(photo!.x + photo!.width / 2, photo!.y + photo!.height / 2);
    await expect(page).toHaveURL(new RegExp(`${B58.path}$`));
  });

  test("with JavaScript, ticking is enough: the Apply filters button stays out of the way", async ({ page }) => {
    await page.goto("/engines");
    await expect(page.getByRole("button", { name: "Apply filters" })).toBeHidden();
  });
});

test.describe("Inventory without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("filters, sort and search still work as plain forms", async ({ page }) => {
    await page.goto("/engines");
    await expect(page.locator("#results ul.cards > li").first()).toBeVisible();
    const apply = page.getByRole("button", { name: "Apply filters" });
    await expect(apply).toBeVisible();
    await page.getByRole("checkbox", { name: "BMW / BMW Group" }).check();
    await apply.click();
    await expect(page).toHaveURL(/brand=bmw/);
    const list = await cards(page);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((c) => c.maker === "BMW")).toBe(true);

    await page.getByLabel("Sort", { exact: true }).selectOption("code");
    await page.getByRole("button", { name: "Apply sort" }).click();
    await expect(page).toHaveURL(/sort=code/);
    await expect(page).toHaveURL(/brand=bmw/);
    const codes = (await cards(page)).map((c) => c.code);
    expect(codes).toEqual([...codes].sort());

    await page.getByLabel("Search by engine code").fill("S58");
    await page.getByLabel("Search by engine code").press("Enter");
    await expect(page).toHaveURL(/q=S58/);
    expect((await cards(page)).map((c) => c.code)).toEqual(["S58B30A"]);
  });
});

test.describe("Engine page", () => {
  test("states maker, code, type and availability, with a breadcrumb back", async ({ page }) => {
    await page.goto(B58.path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(B58.code);
    await expect(page.locator(".pdp__maker")).toHaveText("BMW");
    await expect(page.locator(".pill")).toHaveText("Engine assembly");
    const rows = page.locator(".pdp dl.spec > div");
    const spec: Record<string, string> = {};
    for (let i = 0; i < (await rows.count()); i++) {
      spec[(await rows.nth(i).locator("dt").textContent())!] = await rows
        .nth(i)
        .locator("dd")
        .evaluate((el) => el.firstChild?.textContent ?? "");
    }
    expect(spec).toMatchObject({
      Manufacturer: "BMW",
      "Engine code": B58.code,
      "Product type": "Engine assembly",
      Mileage: "0 km",
      Condition: "New",
    });
    await expect(page.locator(".offer .status")).toHaveText("Enquire for current stock");
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: "Engines" })).toHaveAttribute("href", "/engines");
    await crumbs.getByRole("link", { name: "BMW" }).click();
    await expect(page).toHaveURL(/\/engines\?brand=bmw$/);
    await expect(page.getByRole("checkbox", { name: "BMW / BMW Group" })).toBeChecked();
  });

  test("explains the engine family with published figures, labelled as such, and their sources", async ({ page }) => {
    await page.goto(B58.path);
    const about = page.getByRole("region", { name: "About the BMW B58" });
    await expect(about).toContainText("not measurements of this unit");
    await expect(about.getByRole("heading", { name: `About the code ${B58.code}` })).toBeVisible();
    const facts = about.locator("dl.spec").first();
    await expect(facts).toContainText("82.0 × 94.6 mm");
    await expect(about.getByRole("heading", { name: "Fitted at the factory to" })).toBeVisible();
    await about.getByText(/^Sources \(\d+\)$/).click();
    const link = about.getByRole("link", { name: /Wikipedia: BMW B58/ });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
  });

  test("the gallery moves by thumbnail, arrow button and arrow key, and wraps round", async ({ page }) => {
    await page.goto(B58.path);
    const thumbs = page.getByRole("button", { name: /^Show photo \d+ of \d+$/ });
    const n = await thumbs.count();
    expect(n).toBeGreaterThan(3);
    const counter = page.locator(".gallery__caption .tnum");
    await expect(counter).toHaveText(`1 / ${n}`);
    await expect(page.getByText("Photos from the EngineMarket archive")).toBeVisible();
    await expect(page.locator(".stage .photo-layer img").first()).toHaveAttribute("src", /cutouts/);

    await thumbs.nth(2).click();
    await expect(counter).toHaveText(`3 / ${n}`);
    await expect(thumbs.nth(2)).toHaveAttribute("aria-current", "true");

    const next = page.getByRole("button", { name: "Next photo" });
    await next.click();
    await expect(counter).toHaveText(`4 / ${n}`);
    await next.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(counter).toHaveText(`3 / ${n}`);

    await thumbs.first().click();
    await page.getByRole("button", { name: "Previous photo" }).click();
    await expect(counter).toHaveText(`${n} / ${n}`);
  });

  test("full screen shows the original photograph, takes arrow keys and closes on Escape", async ({ page }) => {
    await page.goto(B58.path);
    await page.getByRole("button", { name: "Open photos full screen" }).click();
    const box = page.getByRole("dialog", { name: `Photos of ${B58.label}` });
    await expect(box).toBeVisible();
    await expect(box.locator("img")).toHaveAttribute("src", /%2Fengines%2Fem-0001%2F01\.jpg/);
    await expect(box.getByRole("button", { name: "Zoom in" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(box).toContainText(`${B58.label} · 2 /`);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const frame = box.locator(".lightbox__frame");
    await frame.click({ position: { x: 420, y: 260 } });
    await expect(frame).toHaveAttribute("data-zoom", "true");
    await expect(box.getByRole("button", { name: "Zoom out" })).toHaveAttribute("aria-pressed", "true");
    await frame.click({ position: { x: 420, y: 260 } });
    await expect(frame).toHaveAttribute("data-zoom", "false");
    expect(errors).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();
    await expect(page.locator(".gallery__caption .tnum")).toHaveText(/^2 \//);
  });

  test("Request a quote and Check compatibility open their forms here, with the listing attached", async ({ page }) => {
    await page.goto(B58.path);
    const actions = page.locator(".pdp__actions");
    await expect(actions.getByRole("link", { name: "Request a quote" })).toHaveAttribute("href", `/contact?type=quote&engine=${B58.id}`);
    await actions.getByRole("link", { name: "Request a quote" }).click();
    const quote = page.getByRole("dialog", { name: "Request a quote" });
    await expect(quote).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${B58.path}$`));
    await expect(quote.locator(".about-listing")).toContainText(`About ${B58.label}`);
    await expect(quote.getByRole("radio", { name: "Private customer" })).toBeFocused();
    await quote.getByLabel("Your name").fill("Jana Novak");
    await page.keyboard.press("Escape");
    await expect(quote).toBeHidden();
    await expect(actions.getByRole("link", { name: "Request a quote" })).toBeFocused();
    await actions.getByRole("link", { name: "Request a quote" }).click();
    await expect(quote.getByLabel("Your name")).toHaveValue("Jana Novak");
    await quote.getByRole("button", { name: "Close" }).click();
    await expect(quote).toBeHidden();

    await actions.getByRole("link", { name: "Check compatibility" }).click();
    const fit = page.getByRole("dialog", { name: "Check compatibility" });
    await expect(fit).toBeVisible();
    await expect(fit.getByLabel("VIN")).toBeFocused();
    await expect(fit.getByText("Nothing here is an automatic compatibility result.", { exact: false })).toBeVisible();
  });

  test("carries Product JSON-LD, a canonical slug and Open Graph; an old slug redirects", async ({ page }) => {
    await page.goto(B58.path);
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const product = blocks.map((b) => JSON.parse(b)).find((d) => d["@type"] === "Product");
    expect(product).toMatchObject({ mpn: B58.code, brand: { name: "BMW" }, category: "Engine assembly" });
    expect(product.image.length).toBeGreaterThan(0);
    expect(product.offers).toBeUndefined();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${B58.path}$`));
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /B58B30B/);

    await page.goto("/engines/old-name-em-0001");
    await expect(page).toHaveURL(new RegExp(`${B58.path}$`));
  });

  test("a listing that is not published shows the 404 and is kept out of search engines", async ({ page }) => {
    for (const path of ["/engines/nothing-em-9999", "/engines/cffb-volkswagen-em-0006"]) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(404);
      await expect(page.getByRole("heading", { level: 1 }), path).toHaveText("This page isn’t in the catalogue.");
      await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    }
  });
});

test.describe("Enquiry form", () => {
  test.beforeEach(async ({ page }) => ownAddress(page));

  test("errors show under their fields, the first takes the focus, and nothing is sent", async ({ page }) => {
    let posts = 0;
    page.on("request", (r) => r.url().endsWith("/api/leads") && r.method() === "POST" && posts++);
    await page.goto("/contact");
    await sendButton(page).click();
    for (const msg of [
      "Enter your name.",
      "Enter an email address like name@example.com.",
      "Write a few words about what you need.",
      "Please agree so we can store and answer your request.",
    ]) {
      await expect(page.getByText(msg)).toBeVisible();
    }
    const name = page.getByLabel("Your name");
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toHaveAttribute("aria-describedby", /enq-name-err/);
    await expect(page.getByRole("status").filter({ hasText: "4 fields need attention." })).toBeAttached();

    await name.fill("Jana Novak");
    await expect(page.getByText("Enter your name.")).toHaveCount(0);
    await page.getByLabel("Email address").fill("jana@");
    await sendButton(page).click();
    await expect(page.getByText("Enter an email address like name@example.com.")).toBeVisible();
    expect(posts).toBe(0);
  });

  test("a quote from a listing sends once, shows progress, and returns a reference", async ({ page }) => {
    let posts = 0;
    await page.route("**/api/leads", async (route) => {
      posts++;
      await new Promise((r) => setTimeout(r, 900));
      await route.continue();
    });
    await page.goto(`/contact?type=quote&engine=${B58.id}`);
    const opened = await whenInteractive(page);
    await page.getByLabel("Vehicle details").fill("BMW 540i G30 2019");
    await fillEnquiry(page, person("quote"));
    await actLikeAPerson(opened);

    const body = await nextLeadPost(page, async () => {
      await sendButton(page).click();
      await expect(sendButton(page)).toHaveAttribute("aria-disabled", "true");
      await expect(sendButton(page)).toContainText("Sending");
      await sendButton(page).click({ force: true });
      await sendButton(page).click({ force: true });
    });
    expect(body).toMatchObject({ kind: "contact", topic: "quote", engineId: B58.id, vehicle: "BMW 540i G30 2019", consent: "true" });

    const done = page.getByTestId("lead-sent");
    await expect(done).toContainText("Your enquiry is with us.");
    await expect(done.locator(".ref")).toHaveText(REF);
    await expect(done).toBeFocused();
    expect(posts).toBe(1);
  });

  test("a failed send keeps every value and sends on the next try", async ({ page }) => {
    let fail = true;
    await page.route("**/api/leads", (route) => (fail ? route.fulfill({ status: 500, body: "{}" }) : route.continue()));
    await page.goto("/contact?type=delivery");
    const opened = await whenInteractive(page);
    const p = person("retry");
    await fillEnquiry(page, p, "Delivery to Vienna, tail lift needed.");
    await actLikeAPerson(opened);
    await sendButton(page).click();

    await expect(formAlert(page)).toContainText("Your enquiry could not be sent. Nothing you typed is lost");
    await expect(formAlert(page)).toContainText("sales@enginemarket.eu");
    await expect(page.getByLabel("Your name")).toHaveValue(p.name);
    await expect(page.getByLabel("Email address")).toHaveValue(p.email);
    await expect(page.getByLabel("Your message")).toHaveValue("Delivery to Vienna, tail lift needed.");
    await expect(page.getByLabel("Request type")).toHaveValue("delivery");

    fail = false;
    await sendButton(page).click();
    await expect(page.getByTestId("lead-sent").locator(".ref")).toHaveText(REF);
  });

  test("too many sends from one connection say to wait", async ({ page }) => {
    await page.route("**/api/leads", (route) => route.fulfill({ status: 429, contentType: "application/json", body: '{"error":"rate_limited"}' }));
    await page.goto("/contact");
    const opened = await whenInteractive(page);
    await fillEnquiry(page, person("limited"));
    await actLikeAPerson(opened);
    await sendButton(page).click();
    await expect(formAlert(page)).toHaveText("Several enquiries have just come from this connection. Please wait ten minutes and try again.");
  });

  test("a send faster than a person can type is refused once, then goes through", async ({ page }) => {
    await page.goto("/contact");
    await fillEnquiry(page, person("fast"));
    await sendButton(page).click();
    // The message says what happened and what to do; the typed values are still there.
    await expect(formAlert(page)).toHaveText("That was sent too quickly for our spam check, so it was not stored. Nothing you typed is lost: press send again.");
    await sendButton(page).click();
    await expect(page.getByTestId("lead-sent").locator(".ref")).toHaveText(REF);
  });

  test("the listing can be taken off the enquiry before sending", async ({ page }) => {
    await page.goto(`/contact?type=quote&engine=${B58.id}`);
    const opened = await whenInteractive(page);
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.locator(".about-listing")).toHaveCount(0);
    await expect(page.getByLabel("Engine code or part")).toBeVisible();
    await page.getByLabel("Engine code or part").fill("S58B30A");
    await fillEnquiry(page, person("detached"));
    await actLikeAPerson(opened);
    const body = await nextLeadPost(page, () => sendButton(page).click());
    expect(body).toMatchObject({ engineId: "", engineCode: "S58B30A", topic: "quote" });
    await expect(page.getByTestId("lead-sent")).toBeVisible();
  });

  test("the engine and vehicle fields appear only for requests about a part", async ({ page }) => {
    await page.goto("/contact");
    const type = page.getByLabel("Request type");
    await expect(type).toHaveValue("general");
    await expect(page.getByLabel("Engine code or part")).toHaveCount(0);
    await type.selectOption({ label: "Engine sourcing" });
    await expect(page.getByLabel("Engine code or part")).toBeVisible();
    await expect(page.getByLabel("Vehicle details")).toBeVisible();
    await type.selectOption({ label: "Trade account" });
    await expect(page.getByLabel("Engine code or part")).toHaveCount(0);
  });

  test("the sourcing panel opens the full request in place, with code and vehicle carried over", async ({ page }) => {
    await page.goto("/sourcing");
    await page.getByLabel("Engine code or part").fill("N63B44D");
    await page.getByLabel("Vehicle details").fill("BMW X5 2019");
    await page.getByRole("button", { name: "Continue enquiry" }).click();
    await expect(page).toHaveURL(/\/sourcing$/);
    const form = page.getByTestId("lead-form-sourcing");
    await expect(form.getByLabel("Engine code or part")).toHaveValue("N63B44D");
    await expect(form.getByLabel("Vehicle", { exact: true })).toHaveValue("BMW X5 2019");
    await expect(form.getByLabel("Your name")).toBeFocused();
    const opened = await whenInteractive(page);

    await form.getByLabel("Your name").fill("Jana Novak");
    await form.getByLabel("Email address").fill(person("sourcing").email);
    await form.getByLabel("Message").fill("Need one with low mileage.");
    await form.getByRole("checkbox", { name: /I agree that EngineMarket stores/ }).check();
    await actLikeAPerson(opened);
    const body = await nextLeadPost(page, () => form.getByRole("button", { name: "Send sourcing request" }).click());
    expect(body).toMatchObject({ kind: "sourcing", engineCode: "N63B44D", vehicle: "BMW X5 2019" });
    await expect(page.getByTestId("lead-sent-sourcing").locator(".ref")).toHaveText(REF);
  });

  test("each page's call to action leads to its own form", async ({ page }) => {
    await page.goto("/workshops");
    await page.getByRole("main").getByRole("link", { name: "Enquire about a trade account" }).click();
    await expect(page).toHaveURL(/#apply$/);
    await expect(page.getByTestId("lead-form-trade")).toBeInViewport();
    await page.goto("/delivery");
    await page.getByRole("main").getByRole("link", { name: "Ask about delivery" }).click();
    await expect(page.getByTestId("lead-form-delivery")).toBeInViewport();
    for (const [from, link, type] of [
      ["/standards", "Ask about condition", "condition"],
      ["/about", "Talk to us", "general"],
    ]) {
      await page.goto(from);
      await page.getByRole("main").getByRole("link", { name: link }).click();
      await expect(page.getByLabel("Request type"), from).toHaveValue(type);
    }
  });
});

test.describe("Leads API", () => {
  const post = (request: import("@playwright/test").APIRequestContext, data: unknown, ip = freshIp(), headers: Record<string, string> = {}) =>
    request.post("/api/leads", { data, headers: { ...SAME_ORIGIN, "x-forwarded-for": ip, ...headers } });

  test("a fitment check about a listing is stored with a reference; a repeat returns the same one", async ({ request }) => {
    const ip = freshIp();
    const body = leadBody("api", { topic: "fitment", engineId: B58.id, vehicle: "WBAJA51070B123456" });
    const first = await post(request, body, ip);
    expect(first.status()).toBe(201);
    const a = await first.json();
    expect(a.ref).toMatch(REF);
    expect(a.duplicate).toBe(false);

    const again = await post(request, body, ip);
    expect(again.status()).toBe(200);
    expect(await again.json()).toMatchObject({ ref: a.ref, duplicate: true });
  });

  test("bad fields come back as 422 with the field named", async ({ request }) => {
    const res = await post(request, leadBody("bad", { topic: "lottery", email: "nope", message: "hi" }));
    expect(res.status()).toBe(422);
    const { errors } = await res.json();
    expect(errors).toMatchObject({ topic: expect.any(String), email: "email", message: "message" });
  });

  test("an enquiry about an unpublished or unknown listing is refused", async ({ request }) => {
    for (const engineId of ["em-9999", "em-0006"]) {
      const res = await post(request, leadBody(`missing-${engineId}`, { engineId }));
      expect(res.status(), engineId).toBe(422);
      expect(await res.json()).toEqual({ errors: { engineId: "engine" } });
    }
  });

  test("a post from another site, a send that is too fast, and a filled trap field are refused", async ({ request }) => {
    expect((await post(request, leadBody("origin"), freshIp(), { origin: "https://elsewhere.example" })).status()).toBe(403);
    // A request that does not say where it comes from is refused; the browser's own word for it is enough.
    const bare = (headers: Record<string, string>) => request.post("/api/leads", { data: leadBody("bare"), headers: { "x-forwarded-for": freshIp(), ...headers } });
    expect((await bare({})).status()).toBe(403);
    expect((await bare({ origin: "null" })).status()).toBe(403);
    expect((await bare({ "sec-fetch-site": "cross-site" })).status()).toBe(403);
    expect((await bare({ ...SAME_ORIGIN, "sec-fetch-site": "same-site" })).status()).toBe(403);
    expect((await bare({ "sec-fetch-site": "same-origin" })).status()).toBe(201);
    const fast = await post(request, leadBody("fast", { startedAt: Date.now() }));
    expect(fast.status()).toBe(400);
    expect(await fast.json()).toEqual({ error: "refused" });
    expect((await post(request, leadBody("trap", { website: "http://spam.example" }))).status()).toBe(422);
  });

  test("the seventh enquiry from one address in ten minutes is held back", async ({ request }) => {
    const ip = freshIp();
    for (let i = 1; i <= 6; i++) expect((await post(request, leadBody(`burst${i}`), ip)).status(), `send ${i}`).toBe(201);
    const seventh = await post(request, leadBody("burst7"), ip);
    expect(seventh.status()).toBe(429);
    expect(seventh.headers()["retry-after"]).toBe("600");
  });
});

test.describe("Phone, 375 px", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("no sideways scroll on any main page", async ({ page }) => {
    for (const path of ALL_PATHS) {
      await page.goto(path);
      await expectNoSidewaysScroll(page);
    }
  });

  test("the menu opens as a sheet, marks the page, and closes back to its button", async ({ page }) => {
    await page.goto("/delivery");
    await expect(page.locator("header .nav")).toBeHidden();
    const open = page.getByRole("button", { name: "Open menu" });
    await open.click();
    const sheet = page.getByRole("dialog", { name: "Main" });
    await expect(sheet).toBeVisible();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    // logo, the pages, Saved engines, and the quote button
    await expect(sheet.getByRole("link")).toHaveCount(1 + PAGES.length + 2);
    await expect(sheet.getByRole("link", { name: /^Delivery/ })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();

    await open.click();
    await page
      .getByRole("dialog", { name: "Main" })
      .getByRole("link", { name: /^Engines/ })
      .click();
    await expect(page).toHaveURL(/\/engines$/);
    await expect(page.getByRole("dialog", { name: "Main" })).toBeHidden();
  });

  test("the photo arrows show without hover and the thumbnails sit under the photo", async ({ page }) => {
    await page.goto(B58.path);
    await expect(page.getByRole("button", { name: "Next photo" })).toHaveCSS("opacity", "1");
    const stage = await page.locator(".stage").boundingBox();
    const thumb = await page.getByRole("button", { name: /^Show photo 1 of/ }).boundingBox();
    expect(thumb!.y).toBeGreaterThan(stage!.y + stage!.height);
  });
});

test.describe("Search engines", () => {
  test("the sitemap lists the pages and listings, not the old addresses", async ({ request }) => {
    // The index points to one sitemap per language; the English one lists the plain addresses.
    expect(await (await request.get("/sitemap.xml")).text()).toContain("/sitemaps/en.xml</loc>");
    const xml = await (await request.get("/sitemaps/en.xml")).text();
    for (const p of ["/engines", "/sourcing", "/workshops", "/standards", "/delivery", "/about", "/contact", B58.path]) {
      expect(xml, p).toContain(`${p}</loc>`);
    }
    expect(xml).not.toContain("/trade-account");
    expect(xml).not.toContain("/grades");
  });

  test("every main page has its own title and description", async ({ page }) => {
    const seen = new Set<string>();
    for (const path of ALL_PATHS) {
      await page.goto(path);
      const title = await page.title();
      expect(title.length, path).toBeGreaterThan(10);
      expect(seen.has(title), `${path} repeats "${title}"`).toBe(false);
      seen.add(title);
      await expect(page.locator('meta[name="description"]'), path).toHaveAttribute("content", /.{40,}/);
    }
  });

  test("the share image renders", async ({ request }) => {
    const res = await request.get("/opengraph-image");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    expect((await res.body()).length).toBeGreaterThan(20_000);
  });
});
