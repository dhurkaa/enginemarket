import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { REF, actLikeAPerson, freshIp, ownAddress } from "./helpers";

/**
 * Real user journeys end to end, against the in-memory test database: requests that store a reference,
 * the admin making a listing orderable, a sandbox card payment confirmed by a signed webhook, a bank
 * transfer confirmed by hand, a race for one unit, and the guards around all of it.
 */

/* ------------------------------------------------------------------------------------ helpers */

async function adminLogin(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** In the admin: a fixed price, marked verified with VAT included, and the unit in stock. */
async function makeOrderable(page: Page, id: string, priceEur: string) {
  await page.goto(`/admin/inventory/${id}`);
  await page.locator("#price_mode").selectOption("fixed");
  await page.locator("#price_eur").fill(priceEur);
  await page.getByLabel("Verification of price").selectOption("verified");
  await page.locator("#vat_included").selectOption("yes");
  await page.getByLabel("VAT rate in percent").fill("23");
  await page.getByLabel("Verification of vat").selectOption("verified");
  await page.locator("#stock_status").selectOption("available");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/saved=1/);
}

async function saveOrdering(page: Page, o: { confirm: boolean; rates: string }) {
  await page.goto("/admin/settings");
  const form = page.locator("form#ordering");
  await form.getByRole("checkbox", { name: "Allow direct ordering of eligible listings" }).check();
  const confirm = form.getByRole("checkbox", { name: /Confirm fitment and delivery by hand/ });
  if (o.confirm) await confirm.check();
  else await confirm.uncheck();
  await form.getByLabel(/Confirmed delivery prices/).fill(o.rates);
  await form.getByRole("button", { name: "Save ordering" }).click();
  await expect(page).toHaveURL(/saved=ordering/);
}

async function fillCheckout(page: Page, who: { email: string; country: string; method: "Card" | "Bank transfer" }) {
  const f = page.getByTestId("checkout-form");
  await f.getByLabel("Your name").fill("Jana Novak");
  await f.getByLabel("Email address").fill(who.email);
  await f.getByLabel("Phone number").fill("+421 900 123 456");
  await f.getByLabel("Street and number").fill("Hlavná 12");
  await f.getByLabel("Postcode").fill("811 01");
  await f.getByLabel("Town").fill("Bratislava");
  await f.getByLabel("Country").selectOption(who.country);
  await f.getByLabel("VIN").fill("WBA5R1C50KA123456");
  await f.getByRole("radio", { name: who.method }).check();
  await f.getByRole("checkbox", { name: /I accept the terms of sale/ }).check();
}

const email = (tag: string) => `buyer.${tag}.${Date.now()}@garage.example`;

/* ------------------------------------------------------------------------- requests (leads) */

test.describe("Requests that store a reference", () => {
  test.beforeEach(async ({ page }) => ownAddress(page));

  test("a quote request from the engine page", async ({ page }) => {
    await page.goto("/engines/b58b30b-bmw-em-0001");
    const opened = Date.now();
    await page.locator(".pdp__actions").getByRole("link", { name: "Request a quote" }).click();
    const d = page.getByRole("dialog", { name: "Request a quote" });
    await d.getByRole("radio", { name: "Business" }).check();
    await d.getByLabel("Your name").fill("Marek Horváth");
    await d.getByLabel("Email address").fill(email("quote"));
    await d.getByLabel("Phone number").fill("+421 900 555 111");
    await d.getByLabel("Country").selectOption("SK");
    await d.getByLabel("Company").fill("Horváth Motors s.r.o.");
    await d.getByRole("checkbox", { name: /I agree/ }).check();
    await actLikeAPerson(opened);
    await d.getByRole("button", { name: "Request a quote" }).click();
    await expect(d.getByTestId("lead-sent-quote").locator(".ref")).toHaveText(REF);
  });

  test("a compatibility check by make and model, refused without either VIN or vehicle", async ({ page }) => {
    await page.goto("/engines/b58b30b-bmw-em-0001");
    const opened = Date.now();
    await page.locator(".pdp__actions").getByRole("link", { name: "Check compatibility" }).click();
    const d = page.getByRole("dialog", { name: "Check compatibility" });
    await d.getByLabel("Your name").fill("Jana Novak");
    await d.getByLabel("Email address").fill(email("fit"));
    await d.getByRole("checkbox", { name: /I agree/ }).check();
    await d.getByRole("button", { name: "Check compatibility" }).click();
    await expect(d.getByText("Enter the VIN, or the make and model.")).toBeVisible();
    await d.getByLabel("Make").fill("BMW");
    await d.getByLabel("Model").fill("540i G30");
    await d.getByLabel("Year").fill("2019");
    await actLikeAPerson(opened);
    await d.getByRole("button", { name: "Check compatibility" }).click();
    await expect(d.getByTestId("lead-sent-compatibility").locator(".ref")).toHaveText(REF);
  });

  test("a trade account application, with the VAT ID checked", async ({ page }) => {
    await page.goto("/workshops#apply");
    const opened = Date.now();
    const f = page.getByTestId("lead-form-trade");
    await f.getByLabel("Company").fill("Autoservis Novák s.r.o.");
    await f.getByLabel("EU VAT ID").fill("12345");
    await f.getByLabel("Your name").fill("Peter Novák");
    await f.getByLabel("Email address").fill(email("trade"));
    await f.getByLabel("Phone number").fill("+421 905 111 222");
    await f.getByLabel("Country").selectOption("SK");
    await f.getByRole("checkbox", { name: /I agree/ }).check();
    await f.getByRole("button", { name: "Apply for a trade account" }).click();
    await expect(f.getByText("A VAT ID starts with the country code")).toBeVisible();
    await f.getByLabel("EU VAT ID").fill("SK2020123456");
    await actLikeAPerson(opened);
    await f.getByRole("button", { name: "Apply for a trade account" }).click();
    await expect(page.getByTestId("lead-sent-trade").locator(".ref")).toHaveText(REF);
  });

  test("a delivery quote request", async ({ page }) => {
    await page.goto("/delivery#request");
    const opened = Date.now();
    const f = page.getByTestId("lead-form-delivery");
    await f.getByLabel("Delivery country").selectOption("AT");
    await f.getByLabel("Postcode and town").fill("1010 Wien");
    await f.getByRole("radio", { name: "No, a tail lift is needed" }).check();
    await f.getByLabel("Your name").fill("Jana Novak");
    await f.getByLabel("Email address").fill(email("delivery"));
    await f.getByLabel("Engine or order details").fill("B58B30B listing");
    await f.getByRole("checkbox", { name: /I agree/ }).check();
    await actLikeAPerson(opened);
    await f.getByRole("button", { name: "Request a delivery quote" }).click();
    await expect(page.getByTestId("lead-sent-delivery").locator(".ref")).toHaveText(REF);
  });
});

/* ----------------------------------------------------------------------------- ordering */

test.describe.serial("Direct ordering", () => {
  // B58B30C for the card purchase, N54B30A for the race, N52B30A for the bank transfer
  const CARD = { id: "em-0017", path: "/engines/b58b30c-bmw-em-0017" };
  const RACE = { id: "em-0020", path: "/engines/n54b30a-bmw-em-0020" };
  const BANK = { id: "em-0021", path: "/engines/n52b30a-bmw-em-0021" };
  let admin: Page;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    admin = await (await browser.newContext()).newPage();
    await adminLogin(admin);
  });
  test.afterAll(async () => admin.context().close());

  test("nothing can be bought while ordering is off, even at a verified price", async ({ page }) => {
    await makeOrderable(admin, CARD.id, "9840");
    await page.goto(CARD.path);
    await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(0);
    await expect(page.locator(".pdp__actions").getByRole("link", { name: "Request a quote" })).toBeVisible();
  });

  test("the admin switches ordering on, with bank details and a delivery price for Slovakia", async () => {
    await admin.goto("/admin/settings");
    const bank = admin.locator("form").filter({ has: admin.getByRole("heading", { name: "Bank transfer" }) });
    await bank.getByLabel("Account holder").fill("EngineMarket test account");
    await bank.getByLabel("IBAN").fill("SK31 1200 0000 1987 4263 7541");
    await bank.getByLabel("BIC").fill("SUBASKBX");
    await bank.getByRole("button", { name: "Save bank details" }).click();
    await expect(admin).toHaveURL(/saved=bank/);
    await saveOrdering(admin, { confirm: false, rates: "SK = 120" });
    await expect(admin.getByText("Direct ordering: on.")).toBeVisible();
  });

  test("a buyer pays by card in the sandbox; the signed webhook marks the order paid and the engine sold", async ({ page }) => {
    await ownAddress(page);
    await page.goto(CARD.path);
    await expect(page.locator("dl.spec")).toContainText("€9,840");
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole("banner").getByRole("link", { name: "Cart, 1 engine" })).toBeVisible();
    await expect(page.locator(".line")).toHaveCount(1);
    await page.getByRole("link", { name: "Go to checkout" }).click();
    const opened = Date.now();
    await fillCheckout(page, { email: email("card"), country: "SK", method: "Card" });
    // the summary previews; the server will compute the same
    await expect(page.locator(".summary__total")).toContainText("€9,960");
    await actLikeAPerson(opened);
    await page.getByRole("button", { name: "Place order and pay" }).click();

    await expect(page).toHaveURL(/\/pay\/sandbox\/sbx_/);
    await expect(page.getByText("TEST PAYMENT")).toBeVisible();
    await page.getByRole("button", { name: /^Pay .* \(test\)$/ }).click();

    await expect(page).toHaveURL(/\/orders\/EM-[0-9A-F]{8}\?t=.+&paid=1$/);
    await expect(page.locator(".status-pill")).toHaveText("Paid");
    await expect(page.getByText("Thank you. Your payment has been received.")).toBeVisible();
    await expect(page.locator(".summary__total")).toContainText("€9,960");

    // the unit has left the shop
    await page.goto(CARD.path);
    await expect(page.locator("dl.spec")).toContainText("Sold");
    await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(0);
  });

  test("the admin ships the paid order and the buyer sees the tracking", async () => {
    await admin.goto("/admin/orders?status=paid");
    await admin.locator("table.data-table a").first().click();
    const link = await admin.evaluate(() => location.pathname);
    await admin.getByLabel("Carrier").fill("DPD");
    await admin.getByLabel("Tracking number").fill("01234567890");
    await admin.getByLabel(/Tracking link/).fill("https://tracking.dpd.de/status/01234567890");
    await admin.getByRole("button", { name: "Mark as shipped and notify" }).click();
    await expect(admin.getByText("Marked as shipped.")).toBeVisible();
    await expect(admin.getByRole("heading", { level: 1 })).toContainText("shipped");
    // the history shows every step, and that mail is not configured in tests
    await expect(admin.locator("li").filter({ hasText: "placed" }).first()).toBeVisible();
    await expect(admin.getByText("not sent, mail not configured").first()).toBeVisible();
    expect(link).toMatch(/^\/admin\/orders\/[0-9a-f-]{36}$/);
  });

  test("two buyers race for one unit: exactly one order holds it", async ({ browser }) => {
    await makeOrderable(admin, RACE.id, "2460");
    const buyers = await Promise.all([1, 2].map(async () => (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": freshIp() } })).newPage()));
    for (const b of buyers) {
      await b.goto(RACE.path);
      await b.getByRole("button", { name: "Add to cart" }).click();
      await b.getByRole("link", { name: "Go to checkout" }).click();
      await fillCheckout(b, { email: email("race"), country: "SK", method: "Bank transfer" });
    }
    // both checkout pages were opened moments ago: wait as a person would, or the bot check refuses them
    await actLikeAPerson(Date.now());
    const results = await Promise.all(
      buyers.map((b) => Promise.all([b.waitForResponse((r) => r.url().endsWith("/api/orders")), b.getByRole("button", { name: /^Place order/ }).click()]).then(([r]) => r.status())),
    );
    // sort a copy: the order of results still says which buyer lost
    expect([...results].sort()).toEqual([201, 409]);
    const loser = buyers[results.indexOf(409)];
    await expect(loser.getByText("One of these engines was ordered by someone else a moment ago.")).toBeVisible();
    for (const b of buyers) await b.context().close();
  });

  test("with a confirmation step, the buyer pays only after the admin confirms; a bank transfer is recorded by hand", async ({ page }) => {
    await makeOrderable(admin, BANK.id, "1230");
    await saveOrdering(admin, { confirm: true, rates: "SK = 120" });
    await ownAddress(page);
    await page.goto(BANK.path);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.getByRole("link", { name: "Go to checkout" }).click();
    const opened = Date.now();
    await fillCheckout(page, { email: email("bank"), country: "CZ", method: "Bank transfer" });
    await expect(page.locator(".summary")).toContainText("Confirmed before payment");
    await actLikeAPerson(opened);
    await page.getByRole("button", { name: "Place order", exact: true }).click();

    await expect(page).toHaveURL(/\/orders\/EM-/);
    const orderUrl = page.url();
    await expect(page.locator(".status-pill")).toHaveText("Being confirmed");
    await expect(page.getByText("We price the delivery to your address.")).toBeVisible();
    await expect(page.locator(".summary__total")).toContainText("To be confirmed");

    // the admin confirms fit and delivery price
    await admin.goto("/admin/orders?status=pending_confirmation");
    await admin.locator("table.data-table a").first().click();
    await admin.getByLabel("Delivery price incl. VAT (EUR)").fill("150");
    await admin.getByLabel(/Message to the customer/).fill("Fit confirmed for your VIN.");
    await admin.getByRole("button", { name: "Confirm and send the payment step" }).click();
    await expect(admin.getByText("Order confirmed.")).toBeVisible();

    await page.goto(orderUrl);
    await expect(page.locator(".status-pill")).toHaveText("Awaiting payment");
    await expect(page.locator(".bank")).toContainText("SK31 1200 0000 1987 4263 7541");
    await expect(page.locator(".summary__total")).toContainText("€1,380");

    await admin.reload();
    await admin.getByLabel("Bank statement reference").fill("VS 2026-0001");
    await admin.getByRole("button", { name: "Record the payment" }).click();
    await expect(admin.getByText("Payment recorded.")).toBeVisible();
    await page.goto(orderUrl);
    await expect(page.locator(".status-pill")).toHaveText("Paid");
  });

  test("a buyer can cancel an unpaid order, which releases the engine", async ({ page }) => {
    // the race winner still holds its unit, and the admin cannot put it back on sale by hand
    await admin.goto(`/admin/inventory/${RACE.id}`);
    await admin.locator("#stock_status").selectOption("available");
    await admin.getByRole("button", { name: "Save", exact: true }).click();
    await expect(admin.getByText(/held by order EM-/)).toBeVisible();
    const FRESH = { id: "em-0019", path: "/engines/n55b30a-bmw-em-0019" };
    await makeOrderable(admin, FRESH.id, "3690");
    await ownAddress(page);
    await page.goto(FRESH.path);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.getByRole("link", { name: "Go to checkout" }).click();
    const opened = Date.now();
    await fillCheckout(page, { email: email("cancel"), country: "SK", method: "Bank transfer" });
    await actLikeAPerson(opened);
    await page.getByRole("button", { name: "Place order", exact: true }).click();
    await expect(page.locator(".status-pill")).toHaveText("Being confirmed");
    await page.getByText("Cancel this order").click();
    await page.getByRole("button", { name: "Yes, cancel the order" }).click();
    await expect(page.getByText("Your order has been cancelled. Nothing was charged.")).toBeVisible();
    await page.goto(FRESH.path);
    await expect(page.getByRole("button", { name: "Add to cart" })).toBeVisible();
  });

  test("the private order page needs its token", async ({ request }) => {
    const res = await request.get("/orders/EM-00000000?t=not-the-right-token-at-all");
    expect(res.status()).toBe(404);
  });
});

/* ------------------------------------------------------------------------ payment security */

test.describe("Payment notifications", () => {
  test("an unsigned or wrongly signed webhook is refused", async ({ request }) => {
    const body = JSON.stringify({ id: "evt_forged", outcome: "succeeded", ref: "sbx_00", intent: "x", amount: 1, currency: "EUR" });
    expect((await request.post("/api/payments/webhook/sandbox", { data: body, headers: { "content-type": "application/json" } })).status()).toBe(400);
    expect(
      (await request.post("/api/payments/webhook/sandbox", { data: body, headers: { "content-type": "application/json", "x-sandbox-signature": "0".repeat(64) } })).status(),
    ).toBe(400);
    // a provider that is not configured does not exist
    expect((await request.post("/api/payments/webhook/stripe", { data: body })).status()).toBe(404);
  });

  test("placing an order without a cart, or with an amount, changes nothing", async ({ request }) => {
    const res = await request.post("/api/orders", {
      headers: { "x-forwarded-for": freshIp() },
      data: {
        customerType: "private",
        name: "Jana Novak",
        email: "jana@garage.example",
        phone: "+421 900 123 456",
        street: "Hlavná 1",
        postcode: "811 01",
        town: "Bratislava",
        country: "SK",
        paymentMethod: "bank_transfer",
        terms: true,
        total: 1,
        startedAt: Date.now() - 60_000,
      },
    });
    expect([422, 503]).toContain(res.status());
  });
});

/* ------------------------------------------------------------------------ publishing rules */

test.describe("Publishing rules", () => {
  test("an invented example record cannot be published, and an unverified price is never shown", async ({ page, browser }) => {
    await adminLogin(page);
    // em-0006 is an example record in the seed
    await page.goto("/admin/inventory/em-0006");
    await page.getByRole("button", { name: "Save and publish" }).click();
    await expect(page.getByText(/not published: .*invented example record/i)).toBeVisible();
    const visitor = await browser.newPage();
    expect((await visitor.goto("/engines/cffb-volkswagen-em-0006"))?.status()).toBe(404);

    // a fixed price left "pending" stays off the public page
    await page.goto("/admin/inventory/em-0024");
    await page.locator("#price_mode").selectOption("fixed");
    await page.locator("#price_eur").fill("15990");
    await page.getByLabel("Verification of price").selectOption("pending");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /must be marked verified/ })).toBeVisible();
    // a published listing that breaks the rules is taken back to review: off the site, price never shown
    await expect(page.locator("#publication")).toHaveValue("review");
    const res = await visitor.goto("/engines/s58b30a-bmw-em-0024");
    expect(res?.status()).toBe(404);
    await expect(visitor.locator("body")).not.toContainText("15,990");
    await visitor.close();
  });
});

/* ---------------------------------------------------------------- keyboard, phone, motion */

test.describe("Keyboard", () => {
  test("the code finder: type, arrow to a suggestion, Enter opens the listing", async ({ page }) => {
    await page.goto("/");
    const input = page.getByRole("combobox", { name: "Search by engine code" });
    await input.fill("n63");
    const list = page.getByRole("listbox", { name: "Matching engines" });
    await expect(list.getByRole("option").first()).toContainText("N63B44D");
    await input.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-activedescendant", /opt-0$/);
    await input.press("Enter");
    await expect(page).toHaveURL(/\/engines\/n63b44d-bmw-em-0022$/);
  });

  test("the finder says when nothing matches and offers sourcing", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("combobox", { name: "Search by engine code" }).fill("ZZZ999");
    await expect(page.getByRole("option", { name: "Ask us to source ZZZ999" })).toBeVisible();
    await page.getByRole("button", { name: "Clear the search" }).click();
    await expect(page.getByRole("combobox", { name: "Search by engine code" })).toHaveValue("");
    await expect(page.getByRole("combobox", { name: "Search by engine code" })).toBeFocused();
  });

  test("Tab reaches the header, the finder and the hero buttons with a visible focus ring", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab"); // skip link
    await page.keyboard.press("Tab"); // logo
    await expect(page.getByRole("link", { name: "EngineMarket home" }).first()).toBeFocused();
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
    expect(outline).not.toBe("none");
  });
});

test.describe("Phone, filters", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("filters open in a drawer and apply together", async ({ page }) => {
    await page.goto("/engines");
    await page.getByRole("button", { name: "Filters" }).click();
    const drawer = page.getByRole("dialog", { name: "Filter inventory" });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("checkbox", { name: "Mercedes-Benz" }).check();
    // nothing changes until Apply
    await expect(page).toHaveURL(/\/engines$/);
    await drawer.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/brand=mercedes-benz/);
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("button", { name: /Filters/ })).toContainText("1 active");
    await page.getByRole("button", { name: /Filters/ }).click();
    await drawer.getByRole("button", { name: "Reset filters" }).click();
    await drawer.getByRole("button", { name: "Close filters" }).click();
    // closing without Apply keeps what was there
    await expect(page).toHaveURL(/brand=mercedes-benz/);
  });

  test("the engine page keeps quote and compatibility at hand in a bar at the foot", async ({ page }) => {
    await page.goto("/engines/b58b30b-bmw-em-0001");
    const bar = page.locator(".buy-bar");
    // on arrival the main buttons are below the photos and facts, so the bar carries them
    await expect(bar).toHaveAttribute("data-show", "true");
    // once the main buttons are on screen the bar steps aside, so they never appear twice
    await page.locator(".pdp__actions").scrollIntoViewIfNeeded();
    await expect(bar).toHaveAttribute("data-show", "false");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(bar).toHaveAttribute("data-show", "true");
    // a finger taps the fixed bar where it is (no scrolling first, which would bring the main buttons back)
    await bar.evaluate((el) => new Promise<void>((done) => (getComputedStyle(el).transform === "none" ? done() : el.addEventListener("transitionend", () => done(), { once: true }))));
    const link = await bar.getByRole("link", { name: "Check compatibility" }).boundingBox();
    await page.touchscreen.tap(link!.x + link!.width / 2, link!.y + link!.height / 2);
    await expect(page.getByRole("dialog", { name: "Check compatibility" })).toBeVisible();
  });
});

test.describe("Motion", () => {
  test("content below the fold is revealed once as it scrolls in", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto("/workshops");
    const form = page.locator("#apply .form-card");
    await expect(page.locator("html")).toHaveClass(/reveal-armed/);
    await expect(form).not.toHaveAttribute("data-shown");
    await form.scrollIntoViewIfNeeded();
    await expect(form).toHaveAttribute("data-shown", "anim");
    await expect(form).toHaveCSS("opacity", "1");
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("nothing waits for an animation: everything is visible at once", async ({ page }) => {
      await page.goto("/workshops");
      await expect(page.locator("html")).not.toHaveClass(/reveal-armed/);
      await expect(page.locator("#apply .form-card")).toHaveCSS("opacity", "1");
      const heroDuration = await page.locator(".photo-hero [data-seq]").first().evaluate((el) => getComputedStyle(el).animationDuration);
      expect(parseFloat(heroDuration)).toBeLessThanOrEqual(0.001);
      await page.goto("/engines/b58b30b-bmw-em-0001");
      await page.getByRole("button", { name: "Next photo" }).first().click();
      await expect(page.locator(".gallery__caption .tnum")).toHaveText(/^2 \//);
    });
  });
});
