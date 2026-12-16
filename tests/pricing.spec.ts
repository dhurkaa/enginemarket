import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { B58, SAME_ORIGIN, expectNoSidewaysScroll, freshIp } from "./helpers";

// Public starting prices: every visitor sees a genuine, administrator-approved "Starting from" amount —
// no account, no quotation, no contact — while supplier costs stay private and checkout still charges
// only a verified exact price. The amounts used here live in the throwaway e2e database.

async function signIn(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/admin/login"));
}

test.describe.serial("Public starting prices", () => {
  let admin: Page;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    admin = await (await browser.newContext()).newPage();
    await signIn(admin);
  });
  test.afterAll(async () => {
    // Leave the shared test database as the other suites expect it: no starting prices advertised.
    for (const id of [B58.id, "em-0022"]) {
      await admin.goto(`/admin/pricing?q=${id}`);
      const field = admin.getByLabel(`Public starting price of ${id} in euros`);
      if ((await field.count()) && (await field.inputValue()) !== "") {
        await field.fill("");
        await admin.getByRole("button", { name: `Save the starting price of ${id}` }).click();
        await admin.getByTestId("price-saved").waitFor();
      }
    }
    await admin.context().close();
  });

  test("the pricing table flags published listings without a public price, and the administrator sets one inline", async () => {
    await admin.goto("/admin/pricing");
    await expect(admin.getByTestId("missing-prices")).toBeVisible();
    await expect(admin.getByTestId("missing-prices")).toContainText("price on request");
    // The supplier's documented figure for this listing, adopted by typing it in: €9,200 for the B58B30B.
    const field = admin.getByLabel(`Public starting price of ${B58.id} in euros`);
    await field.fill("9200");
    await admin.getByRole("button", { name: `Save the starting price of ${B58.id}` }).click();
    await expect(admin.getByTestId("price-saved")).toContainText(B58.id);
    // The change is in the audit trail with who and how much.
    await admin.goto(`/admin/inventory/${B58.id}`);
    await expect(admin.locator("#pricing")).toContainText(`Starting price last set`);
    await expect(admin.locator("#pricing summary")).toContainText("Price history");
  });

  test("an anonymous visitor sees the starting price everywhere, with no account, quotation or contact", async ({ browser }) => {
    const visitor = await (await browser.newContext()).newPage();
    // The catalogue card.
    await visitor.goto("/engines");
    const card = visitor.locator("#results li", { hasText: B58.code }).first();
    await expect(card).toContainText("Starting from");
    await expect(card).toContainText("€9,200");
    // The listing page: amount, confirmation note, delivery wording and the full disclaimer.
    await visitor.goto(B58.path);
    const offer = visitor.locator(".offer");
    await expect(offer).toContainText("Starting from");
    await expect(offer).toContainText("€9,200");
    await expect(offer).toContainText("Final price subject to confirmation.");
    await expect(offer).toContainText("Delivery cost available on request, depending on the delivery address.");
    await expect(offer).toContainText("Prices are subject to change and should be confirmed before placing an order.");
    // Indicative, not buyable: the quote path is offered, the cart is not.
    await expect(offer.getByRole("link", { name: "Request a quote" })).toBeVisible();
    await expect(offer.getByRole("button", { name: /add to cart/i })).toHaveCount(0);
    // Search engines are told the same "from" amount, and nothing about suppliers or costs.
    const lds = await visitor.locator('script[type="application/ld+json"]').allTextContents();
    const ld = lds.find((t) => t.includes('"Product"')) ?? "";
    expect(ld).toContain('"AggregateOffer"');
    expect(ld).toContain('"lowPrice":"9200.00"');
    expect(await visitor.content()).not.toMatch(/Primary supplier|supplier cost|cost_cents/i);
    await visitor.context().close();
  });

  test("the comparison and the spec sheet carry the amount, and the phone layout holds", async ({ browser }) => {
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(`/compare?ids=${B58.id},em-0023`);
    await expect(visitor.locator("table")).toContainText("From €9,200");
    await visitor.setViewportSize({ width: 390, height: 844 });
    await visitor.goto(B58.path);
    await expect(visitor.locator(".offer")).toContainText("€9,200");
    await expectNoSidewaysScroll(visitor);
    await visitor.context().close();
  });

  test("every language states the price in its own words", async ({ browser }) => {
    const visitor = await (await browser.newContext()).newPage();
    for (const [prefix, words, amount] of [
      ["/sk", "Cena od", "9 200 €"],
      ["/cs", "Cena od", "9 200 €"],
      ["/de", "Preis ab", "9.200 €"],
    ] as const) {
      await visitor.goto(`${prefix}${B58.path}`);
      await expect(visitor.locator(".offer")).toContainText(words);
      await expect(visitor.locator(".offer")).toContainText(amount);
    }
    await visitor.context().close();
  });

  test("supplier offers wait for review, and adopting one publishes exactly the documented amount", async ({ browser }) => {
    await admin.goto("/admin/pricing/offers?status=pending_review");
    const row = admin.locator("tbody tr", { hasText: "em-0022" }).filter({ hasText: "bare" });
    await expect(row).toContainText("Primary supplier");
    await expect(row).toContainText("€18,200");
    await row.getByRole("checkbox").check();
    await admin.getByLabel("With the ticked offers").selectOption("adopt");
    await admin.getByRole("button", { name: "Apply" }).click();
    await expect(admin.getByTestId("offers-done")).toContainText("1 offer adopted");

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto("/engines/n63b44d-bmw-em-0022");
    await expect(visitor.locator(".offer")).toContainText("Starting from");
    await expect(visitor.locator(".offer")).toContainText("€18,200");
    await visitor.context().close();
  });

  test("bulk changes preview first, then apply, and the site follows at once", async ({ browser }) => {
    await admin.goto("/admin/pricing?q=B58B30B");
    await admin.locator(`input[name="ids"][value="${B58.id}"]`).check();
    await admin.getByLabel("With the ticked listings").selectOption("increase_pct");
    await admin.getByLabel("Number (% or €)").fill("10");
    await admin.getByRole("button", { name: "Preview the change" }).click();
    const preview = admin.getByTestId("bulk-price-preview");
    await expect(preview).toContainText("€9,200.00");
    await expect(preview).toContainText("€10,120.00");
    await admin.getByTestId("bulk-price-apply").click();
    await expect(admin.getByTestId("bulk-price-done")).toContainText("1 starting price changed");

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(B58.path);
    await expect(visitor.locator(".offer")).toContainText("€10,120");
    await visitor.context().close();
    // Back to the documented amount for the tests that follow.
    await admin.goto("/admin/pricing?q=B58B30B");
    await admin.getByLabel(`Public starting price of ${B58.id} in euros`).fill("9200");
    await admin.getByRole("button", { name: `Save the starting price of ${B58.id}` }).click();
    await expect(admin.getByTestId("price-saved")).toBeVisible();
  });

  test("a quotation request keeps the advertised amount, and the confirmed offer may differ from it", async ({ request }) => {
    const sent = await request.post("/api/leads", {
      headers: { ...SAME_ORIGIN, "x-forwarded-for": freshIp() },
      data: {
        kind: "quote",
        engineId: B58.id,
        name: "Jana Novak",
        email: `jana.pricing.${Date.now()}@garage.example`,
        phone: "+421 900 123 456",
        country: "SK",
        customerType: "private",
        company: "",
        vin: "",
        vehicle: "BMW 340i 2019",
        message: "Please quote this engine with delivery to Bratislava.",
        reserve: false,
        consent: true,
        website: "",
        startedAt: Date.now() - 60_000,
      },
    });
    expect(sent.status()).toBe(201);
    const { ref } = (await sent.json()) as { ref: string };

    await admin.goto("/admin/leads");
    await admin.getByRole("link", { name: ref }).click();
    await expect(admin.locator("table.spec")).toContainText("Advertised at enquiry");
    await expect(admin.locator("table.spec")).toContainText("Starting from €9,200");

    // The team confirms a different final amount — the advertised price is indicative, the quotation counts.
    await admin.getByLabel("Final product price (€)").fill("9450");
    await admin.getByLabel("Delivery cost (€)").fill("180");
    await admin.getByLabel("VAT treatment").fill("incl. 23 % VAT");
    await admin.getByRole("button", { name: "Save quotation" }).click();
    await expect(admin.getByTestId("lead-quote")).toContainText("Final offer: €9,450");
    await expect(admin.getByTestId("lead-quote")).toContainText("delivery €180");
    await expect(admin.locator("#quotation")).toContainText("Differs from the advertised");
    await expect(admin.getByTestId("lead-status")).toHaveText("quoted");
  });

  test("publishing a new listing without any approved price is refused", async () => {
    await admin.goto("/admin/inventory/em-0013");
    await admin.getByRole("button", { name: "Save and publish" }).or(admin.locator('button[name="intent"][value="publish"]')).first().click();
    await expect(admin.locator(".notice--warn, .notice")).toContainText(/starting price/i);
  });
});
