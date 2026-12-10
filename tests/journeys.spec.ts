import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN, E2E_STATS_HOST } from "../playwright.config";
import { REF, SAME_ORIGIN, actLikeAPerson, freshIp, orderCookieOf, ownAddress, whenInteractive } from "./helpers";

async function adminLogin(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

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

const COMPANY = {
  "Registered name": "EngineMarket s.r.o.",
  Street: "Priemyselná 12",
  Postcode: "010 01",
  Town: "Žilina",
  Country: "Slovakia",
  "Company register number": "55 123 456",
  "VAT ID": "SK2120000000",
};
const NO_COMPANY = Object.fromEntries(Object.keys(COMPANY).map((k) => [k, k === "Country" ? "Slovakia" : ""]));

/** Enters (or empties) the company details that order documents wait for. */
async function saveCompany(page: Page, values: Record<string, string>) {
  await page.goto("/admin/settings");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Save company" }) });
  for (const [label, value] of Object.entries(values)) await form.getByLabel(label, { exact: true }).fill(value);
  await form.getByRole("button", { name: "Save company" }).click();
  await expect(page).toHaveURL(/saved=company/);
}

async function fillCheckout(page: Page, who: { email: string; country: string; method: "Card" | "Bank transfer" }) {
  const f = page.getByTestId("checkout-form");
  // A person does not type into a form in the first instant after it appears; wait until it is interactive.
  await page.locator("html[data-ready]").waitFor();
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

test.describe("Requests that store a reference", () => {
  test.beforeEach(async ({ page }) => ownAddress(page));

  test("a quote request from the engine page", async ({ page }) => {
    await page.goto("/engines/b58b30b-bmw-em-0001");
    const opened = await whenInteractive(page);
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
    // The sent panel offers the way on: inside a dialog that is closing it, which returns to the button that opened it.
    const sent = d.getByTestId("lead-sent-quote");
    await expect(sent.getByRole("link", { name: "Back to the engine list" })).toBeHidden();
    await sent.getByRole("button", { name: "Close" }).click();
    await expect(d).toBeHidden();
    await expect(page.locator(".pdp__actions").getByRole("link", { name: "Request a quote" })).toBeFocused();
  });

  test("a form sent with gaps says how many fields need attention, in sight and aloud", async ({ page }) => {
    await page.goto("/engines/b58b30b-bmw-em-0001");
    await whenInteractive(page);
    await page.locator(".pdp__actions").getByRole("link", { name: "Request a quote" }).click();
    const d = page.getByRole("dialog", { name: "Request a quote" });
    const count = d.locator(".form-count");
    await expect(count).toBeHidden();
    await d.getByRole("button", { name: "Request a quote" }).click();
    await expect(count).toBeVisible();
    await expect(count).toHaveText(/^\d+ fields need attention\.$/);
    await expect(count).toHaveAttribute("role", "status");
    // Filling one field brings the number down by one.
    const before = Number((await count.innerText()).match(/\d+/)![0]);
    await d.getByLabel("Your name").fill("Marek Horváth");
    await d.getByRole("button", { name: "Request a quote" }).click();
    await expect(count).toHaveText(`${before - 1} fields need attention.`);
  });

  test("a compatibility check by make and model, refused without either VIN or vehicle", async ({ page }) => {
    await page.goto("/engines/b58b30b-bmw-em-0001");
    const opened = await whenInteractive(page);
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
    const opened = await whenInteractive(page);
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
    const opened = await whenInteractive(page);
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

test.describe.serial("Direct ordering", () => {
  const CARD = { id: "em-0017", path: "/engines/b58b30c-bmw-em-0017" };
  const RACE = { id: "em-0020", path: "/engines/n54b30a-bmw-em-0020" };
  const BANK = { id: "em-0021", path: "/engines/n52b30a-bmw-em-0021" };
  const PAIR = [{ id: "em-0004" }, { id: "em-0005" }];
  let admin: Page;
  let cardOrder = "";
  let cardAdmin = "";
  // The buyer's browser holds the order's cookie; later tests start with a new browser and are given it back.
  let cardCookie: Awaited<ReturnType<typeof orderCookieOf>>;
  const asCardBuyer = (page: Page) => page.context().addCookies([cardCookie]);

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
    const bank = admin.locator("#bank");
    // Where customers pay is protected: the save stays disabled until the password is re-entered.
    await expect(bank.getByRole("button", { name: "Save bank details" })).toBeDisabled();
    await bank.getByLabel("Confirm your password to change the bank account").fill(E2E_ADMIN.password);
    await bank.getByRole("button", { name: "Confirm" }).click();
    await expect(admin).toHaveURL(/confirmed=1/);
    await expect(bank.getByText(/Password confirmed/)).toBeVisible();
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
    // This buyer agreed to usage statistics: the two shop events must arrive, and nothing about the buyer.
    const counted: { name: string; url: string; props?: Record<string, string> }[] = [];
    await page.addInitScript(() => localStorage.setItem("em_consent", `granted:${Date.now()}`));
    await page.context().route(`${E2E_STATS_HOST}/**`, async (route) => {
      counted.push(JSON.parse(route.request().postData() ?? "{}"));
      await route.fulfill({ status: 202, body: "ok", headers: { "access-control-allow-origin": "*" } });
    });
    await page.goto(CARD.path);
    await expect(page.locator(".offer__price")).toContainText("€9,840");
    // On a slow connection the button says what is happening and a second press sends nothing more.
    // Watched from inside the page: while the next page is on its way the button is all there is to see.
    let posts = 0;
    const seen: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname === "/api/cart") posts++;
    });
    await page.route("**/api/cart", async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      await route.continue();
    });
    await page.exposeFunction("seenButton", (html: string) => void seen.push(html));
    await whenInteractive(page);
    await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>('form[action="/api/cart"] button')!;
      let pressedAgain = false;
      new MutationObserver(() => {
        (window as unknown as { seenButton: (html: string) => void }).seenButton(button.outerHTML);
        if (!pressedAgain && button.dataset.pending) {
          pressedAgain = true;
          button.form!.requestSubmit(button);
        }
      }).observe(button, { attributes: true, childList: true, subtree: true });
    });
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page).toHaveURL(/\/cart$/);
    expect(seen.some((html) => html.includes('aria-disabled="true"') && html.includes("Adding to the cart"))).toBe(true);
    expect(posts).toBe(1);
    await page.unroute("**/api/cart");
    await expect(page.getByRole("banner").getByRole("link", { name: "Cart, 1 engine" })).toBeVisible();
    await expect(page.locator(".line")).toHaveCount(1);
    await page.getByRole("link", { name: "Go to checkout" }).click();
    const opened = await whenInteractive(page);
    await fillCheckout(page, { email: email("card"), country: "SK", method: "Card" });
    await expect(page.locator(".summary__total")).toContainText("€9,960");
    await actLikeAPerson(opened);
    await page.getByRole("button", { name: "Place order and pay" }).click();

    await expect(page).toHaveURL(/\/pay\/sandbox\/sbx_/);
    await expect(page.getByText("TEST PAYMENT")).toBeVisible();
    await page.getByRole("button", { name: /^Pay .* \(test\)$/ }).click();

    // The address never carries the order's secret: the browser got an HttpOnly cookie when the order was placed.
    await expect(page).toHaveURL(/\/orders\/EM-[0-9A-F]{8}\?paid=1$/);
    cardOrder = new URL(page.url()).pathname;
    cardCookie = await orderCookieOf(page.context(), cardOrder.split("/").pop()!);

    await expect.poll(() => counted.some((e) => e.name === "pageview" && e.url.endsWith("/orders/[order]"))).toBe(true);
    expect(counted.find((e) => e.name === "Add to cart")).toMatchObject({ props: { engine: CARD.id }, url: expect.stringContaining(CARD.path) });
    expect(counted.find((e) => e.name === "Order placed")).toMatchObject({ props: { method: "card" }, url: expect.stringContaining("/checkout") });
    const all = JSON.stringify(counted);
    // Never the order's reference, the payment session, the buyer or the amount.
    for (const secret of [cardOrder.split("/").pop()!, "sbx_", "Jana", "garage.example", "9960", "9840", "Hlavn"]) expect(all, secret).not.toContain(secret);
    expect(cardCookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    await expect(page.locator(".status-pill")).toHaveText("Paid");
    await expect(page.getByText("Thank you. Your payment has been received.")).toBeVisible();
    await expect(page.locator(".summary__total")).toContainText("€9,960");

    await page.goto(CARD.path);
    await expect(page.locator(".offer .status")).toHaveText("Sold");
    await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(0);
  });

  test("a buyer on the Slovak site orders in Slovak: cart, checkout, order page, redirects and mails stay Slovak", async ({ page }) => {
    const SK = { id: "em-0003", path: "/engines/139580-mercedes-amg-em-0003" };
    await makeOrderable(admin, SK.id, "4920");
    await ownAddress(page);
    const who = email("sk");
    const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

    await page.goto(`/sk${SK.path}`);
    expect(plain(await page.locator(".offer__price").innerText())).toContain("4 920 €");
    // Adding to the cart is a plain form post to the API; it comes back to the Slovak cart.
    await page.getByRole("button", { name: "Pridať do košíka" }).click();
    await expect(page).toHaveURL(/\/sk\/cart$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Košík");
    await page.getByRole("link", { name: "Pokračovať k objednávke" }).click();
    await expect(page).toHaveURL(/\/sk\/checkout$/);

    const f = page.getByTestId("checkout-form");
    const opened = await whenInteractive(page);
    await f.getByLabel("Vaše meno").fill("Jana Nováková");
    await f.getByLabel("E-mailová adresa").fill(who);
    await f.getByLabel("Telefónne číslo").fill("+421 900 123 456");
    await f.getByLabel("Ulica a číslo").fill("Hlavná 12");
    await f.getByLabel("PSČ").fill("040 01");
    await f.getByLabel("Obec").fill("Košice");
    await f.getByLabel("Krajina").selectOption("SK");
    // "VIN" alone would also match every field marked "(nepovinné)".
    await f.locator("#co-vin").fill("WDD2050641R123456");
    await f.getByRole("radio", { name: "Bankovým prevodom" }).check();
    await f.getByRole("checkbox", { name: /Prijímam obchodné podmienky/ }).check();
    expect(plain(await page.locator(".summary__total").innerText())).toContain("5 040,00 €");
    await actLikeAPerson(opened);
    await page.getByRole("button", { name: /^Odoslať objednávku/ }).click();

    // The order page, in Slovak, at a Slovak address without the secret.
    await expect(page).toHaveURL(/\/sk\/orders\/EM-[0-9A-F]{8}$/);
    const ref = page.url().split("/").pop()!;
    await expect(page.locator(".status-pill")).toHaveText("Čaká na platbu");
    await expect(page.getByRole("heading", { name: "Zaplaťte, prosím, bankovým prevodom" })).toBeVisible();
    expect(plain(await page.locator(".bank").innerText())).toContain("5 040,00 €");
    await expect(page.locator(".bank")).toContainText("Majiteľ účtu");

    // The order's cookie is set for the order page in every language: switching language keeps the buyer in.
    const cookies = (await page.context().cookies()).filter((c) => c.name === "em_order");
    expect(cookies.map((c) => c.path).sort()).toEqual([`/cs/orders/${ref}`, `/de/orders/${ref}`, `/orders/${ref}`, `/sk/orders/${ref}`]);
    for (const c of cookies) expect(c).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    await page.getByRole("navigation", { name: "Jazyk" }).getByRole("link", { name: "Deutsch" }).click();
    await expect(page).toHaveURL(new RegExp(`/de/orders/${ref}$`));
    await expect(page.locator(".status-pill")).toHaveText("Zahlung ausstehend");

    // The mails: the buyer's in Slovak with a link into the Slovak site, the team's in English.
    const file = await (await admin.request.get(`/admin/privacy/export?email=${encodeURIComponent(who)}`)).json();
    const placed = file.mailsSent.find((m: { kind: string }) => m.kind === "placed");
    expect(placed.subject).toBe(`EngineMarket: Vaša objednávka ${ref}`);
    expect(placed.body).toContain("Dobrý deň, Jana Nováková,");
    expect(placed.body).toContain("Zaplaťte, prosím, bankovým prevodom");
    expect(plain(placed.body)).toContain("Spolu s DPH  5 040,00 €");
    expect(placed.body).toMatch(new RegExp(`/sk/orders/${ref}\\?t=\\[removed\\]`));
    expect(placed.body).not.toMatch(/Thank you|Total incl\. VAT/);

    // The mailed link opens the Slovak page in a browser that has never seen the order.
    const token = cookies[0].value;
    const fresh = await page.context().browser()!.newContext();
    const other = await fresh.newPage();
    await other.goto(`/sk/orders/${ref}?t=${encodeURIComponent(token)}`);
    await expect(other).toHaveURL(new RegExp(`/sk/orders/${ref}$`));
    await expect(other.locator(".status-pill")).toHaveText("Čaká na platbu");

    // Cancelling from the Slovak page stays on it, and releases the engine for the tests that follow.
    await other.getByText("Zrušiť túto objednávku").click();
    await other.getByRole("button", { name: "Áno, zrušiť objednávku" }).click();
    await expect(other).toHaveURL(new RegExp(`/sk/orders/${ref}\\?done=cancelled$`));
    await expect(other.getByText("Vaša objednávka bola zrušená. Nič nebolo účtované.")).toBeVisible();
    await fresh.close();
    const cancelled = (await (await admin.request.get(`/admin/privacy/export?email=${encodeURIComponent(who)}`)).json()).mailsSent.find(
      (m: { kind: string }) => m.kind === "cancelled",
    );
    expect(cancelled.subject).toBe(`EngineMarket: Objednávka ${ref} zrušená`);
  });

  test("the admin ships the paid order and the buyer sees the tracking", async () => {
    await admin.goto("/admin/orders?status=paid");
    await admin.locator("table.data-table a").first().click();
    const link = await admin.evaluate(() => location.pathname);
    cardAdmin = link;
    await admin.getByLabel("Carrier").fill("DPD");
    await admin.getByLabel("Tracking number").fill("01234567890");
    await admin.getByLabel(/Tracking link/).fill("https://tracking.dpd.de/status/01234567890");
    await admin.getByRole("button", { name: "Mark as shipped and notify" }).click();
    await expect(admin.getByText("Marked as shipped.")).toBeVisible();
    await expect(admin.getByRole("heading", { level: 1 })).toContainText("shipped");
    // The timeline: the order from the start, the hand-over to the carrier, and what became of each mail.
    const story = admin.locator("#timeline .timeline__item");
    await expect(story.first()).toContainText("Order placed");
    await expect(story.filter({ hasText: "Handed to the carrier" })).toContainText("DPD");
    await expect(story.filter({ hasText: "Mail to the customer: on its way" })).toContainText("not sent: no mail provider is configured");
    expect(link).toMatch(/^\/admin\/orders\/[0-9a-f-]{36}$/);
  });

  test("after delivery the buyer reviews the order; it is public only once the admin publishes it", async ({ page, request }) => {
    await asCardBuyer(page);
    await page.goto(cardOrder);
    await expect(page.locator(".status-pill")).toHaveText("Shipped");
    await expect(page.getByRole("heading", { name: "Review your order" })).toHaveCount(0);

    await admin.goto(cardAdmin);
    await admin.getByRole("button", { name: "Mark as delivered" }).click();
    await expect(admin.getByText(/Marked as delivered\. The customer has been thanked/)).toBeVisible();

    await page.goto(cardOrder);
    await expect(page.locator(".status-pill")).toHaveText("Delivered");
    const form = page.locator("#review");
    await expect(form.getByRole("heading", { name: "Review your order" })).toBeVisible();
    await form.getByLabel("5 stars").check();
    await form.getByLabel("Your review").fill("Arrived on a pallet two days after payment, exactly as photographed. Fitted and running.");
    await expect(form.getByLabel("Name to show")).toHaveValue("Jana N.");
    await form.getByLabel(/may publish this review/).check();
    await form.getByRole("button", { name: "Send review" }).click();
    await expect(page.getByText("Thank you for your review.")).toBeVisible();
    await expect(page.getByText(/Waiting for our check/)).toBeVisible();

    await page.goto("/reviews");
    await expect(page.getByRole("heading", { name: "No reviews yet" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "How reviews work" })).toBeVisible();

    await admin.goto("/admin/reviews");
    const card = admin.getByTestId("admin-review").filter({ hasText: "exactly as photographed" });
    await expect(card).toContainText("Jana Novak");
    await card.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(admin.getByText("Published. It now shows on the reviews page.")).toBeVisible();

    await page.goto("/reviews");
    const list = page.getByRole("list", { name: "Reviews, newest first" });
    await expect(list).toContainText("exactly as photographed");
    await expect(list).toContainText("Delivered order");
    await expect(list).toContainText("BMW B58B30C");
    await expect(list).not.toContainText("Novak");
    await expect(list.getByRole("img", { name: "Rated 5 out of 5" })).toBeVisible();
    await expect(page.getByText("from 1 review")).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("region", { name: "From buyers, after delivery" })).toContainText("exactly as photographed");

    const secondReview = { action: "review", rating: "1", body: "Trying to review the same order twice.", displayName: "J", consent: "on" };
    const again = await page.request.post(`${cardOrder}/action`, { headers: SAME_ORIGIN, form: secondReview, maxRedirects: 0 });
    expect(again.headers().location).toContain("review=exists");
    // The same post from another site's form, or from a browser without the order's cookie, reaches nothing.
    expect((await page.request.post(`${cardOrder}/action`, { headers: { origin: "https://elsewhere.example" }, form: secondReview, maxRedirects: 0 })).status()).toBe(403);
    expect((await request.post(`${cardOrder}/action`, { headers: SAME_ORIGIN, form: secondReview, maxRedirects: 0 })).status()).toBe(404);

    await page.goto(cardOrder);
    await page.getByText("Take my review down").click();
    await page.getByRole("button", { name: "Yes, take it down" }).click();
    await expect(page.getByText("Your review has been taken down.")).toBeVisible();
    await page.goto("/reviews");
    await expect(page.getByRole("heading", { name: "No reviews yet" })).toBeVisible();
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
    await actLikeAPerson(Date.now());
    const results = await Promise.all(
      buyers.map((b) =>
        Promise.all([b.waitForResponse((r) => r.url().endsWith("/api/orders")), b.getByRole("button", { name: /^Place order/ }).click()]).then(([r]) => r.status()),
      ),
    );
    expect([...results].sort()).toEqual([201, 409]);
    const loser = buyers[results.indexOf(409)];
    await expect(loser.getByText("One of these engines was ordered by someone else a moment ago.")).toBeVisible();
    for (const b of buyers) await b.context().close();
  });

  test("a dozen buyers whose carts hold the same two units in opposite order: one wins, the rest are told, none errors", async ({ request }) => {
    await makeOrderable(admin, PAIR[0].id, "1845");
    await makeOrderable(admin, PAIR[1].id, "1845");
    const [a, b] = PAIR.map((p) => p.id);
    const statuses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        request
          .post("/api/orders", {
            headers: { ...SAME_ORIGIN, "x-forwarded-for": freshIp(), cookie: `em_cart=${encodeURIComponent(i % 2 ? `${a},${b}` : `${b},${a}`)}` },
            data: {
              customerType: "private",
              name: "Jana Novak",
              email: email("pair"),
              phone: "+421 900 123 456",
              street: "Hlavná 1",
              postcode: "811 01",
              town: "Bratislava",
              country: "SK",
              paymentMethod: "bank_transfer",
              terms: true,
              startedAt: Date.now() - 60_000,
            },
          })
          .then((r) => r.status()),
      ),
    );
    expect([...statuses].sort()).toEqual([201, ...Array(11).fill(409)]);
  });

  test("with a confirmation step, the buyer pays only after the admin confirms; a bank transfer is recorded by hand", async ({ page }) => {
    await makeOrderable(admin, BANK.id, "1230");
    await saveOrdering(admin, { confirm: true, rates: "SK = 120" });
    await ownAddress(page);
    await page.goto(BANK.path);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.getByRole("link", { name: "Go to checkout" }).click();
    const opened = await whenInteractive(page);
    await fillCheckout(page, { email: email("bank"), country: "CZ", method: "Bank transfer" });
    await expect(page.locator(".summary")).toContainText("Confirmed before payment");
    await actLikeAPerson(opened);
    await page.getByRole("button", { name: "Place order", exact: true }).click();

    await expect(page).toHaveURL(/\/orders\/EM-/);
    const orderUrl = page.url();
    await expect(page.locator(".status-pill")).toHaveText("Being confirmed");
    await expect(page.getByText("We price the delivery to your address.")).toBeVisible();
    await expect(page.locator(".summary__total")).toContainText("To be confirmed");

    // No documents while the business has not entered its legal name, address and VAT ID.
    await expect(page.getByTestId("order-documents")).toHaveCount(0);
    expect((await page.request.get(`${orderUrl}/confirmation`)).status()).toBe(404);
    expect((await page.request.get(`${orderUrl}/invoice`)).status()).toBe(404);
    await saveCompany(admin, COMPANY);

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

    // The footer now says who the business is and how an online order is paid.
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByTestId("footer-company")).toHaveText(
      "EngineMarket s.r.o. · Priemyselná 12, 010 01 Žilina, Slovakia · Company reg. no. 55 123 456 · VAT ID SK2120000000",
    );
    await expect(footer.getByTestId("footer-payment")).toHaveText("Payment for online orders: card and bank transfer");

    // With the details entered the order has its confirmation: a PDF, for this buyer only. No invoice before payment.
    const docs = page.getByTestId("order-documents");
    await expect(docs.getByRole("link")).toHaveCount(1);
    const confirmationLink = docs.getByRole("link", { name: /Order confirmation/ });
    await expect(confirmationLink).toHaveAttribute("href", `${new URL(orderUrl).pathname}/confirmation`);
    const confirmation = await page.request.get(`${orderUrl}/confirmation`);
    expect(confirmation.status()).toBe(200);
    expect(confirmation.headers()["content-type"]).toBe("application/pdf");
    expect(confirmation.headers()["cache-control"]).toBe("private, no-store");
    expect(confirmation.headers()["content-disposition"]).toMatch(/^inline; filename="EngineMarket-order-EM-[0-9A-F]{8}\.pdf"$/);
    const confirmationBytes = await confirmation.body();
    expect(confirmationBytes.subarray(0, 8).toString("latin1")).toBe("%PDF-1.7");
    expect(confirmationBytes.subarray(-6).toString("latin1")).toBe("%%EOF\n");
    expect((await page.request.get(`${orderUrl}/invoice`)).status()).toBe(404);
    const stranger = await page.context().browser()!.newContext();
    expect((await stranger.request.get(`${orderUrl}/confirmation`)).status()).toBe(404);

    await admin.reload();
    await admin.getByLabel("Bank statement reference").fill("VS 2026-0001");
    await admin.getByRole("button", { name: "Record the payment" }).click();
    await expect(admin.getByText("Payment recorded.")).toBeVisible();
    // The payment issued the invoice; the admin shows its number and who issued it.
    const adminDocs = admin.locator("[data-documents]");
    await expect(adminDocs).toContainText("issued");
    await expect(adminDocs).toContainText("by the system, on payment");
    const number = (await adminDocs.locator(".mono").innerText()).trim();
    expect(number).toMatch(/^\d{4}-\d{4}$/);

    // The order's whole story is one list, oldest first: placed, confirmed with the note, paid, invoiced, each mail and what became of it.
    const story = admin.locator("#timeline .timeline__item");
    await expect(story.first()).toContainText("Order placed");
    await expect(story.first()).toContainText("the customer");
    await expect(story.filter({ hasText: "Confirmed: fit and delivery price set" }).locator(".timeline__body")).toHaveText("Fit confirmed for your VIN.");
    await expect(story.filter({ hasText: "reference VS 2026-0001" })).toContainText("Paid");
    await expect(story.filter({ hasText: "Invoice issued" })).toContainText(number);
    await expect(story.filter({ hasText: "Mail to the customer: payment received" })).toHaveCount(1);
    const titles = await story.locator(".timeline__what b").allTextContents();
    expect(titles.indexOf("Order placed")).toBeLessThan(titles.indexOf("Confirmed: fit and delivery price set"));
    expect(titles.indexOf("Confirmed: fit and delivery price set")).toBeLessThan(titles.indexOf("Paid"));
    expect(titles.indexOf("Paid")).toBeLessThan(titles.indexOf("Invoice issued"));
    // It can be taken by the person working on it, which joins the story.
    const owner = admin.getByRole("region", { name: "Assigned to" });
    await expect(owner).toContainText("Nobody yet");
    await owner.getByRole("button", { name: "Take it" }).click();
    await expect(admin.getByText("Assignment saved.")).toBeVisible();
    await expect(owner).toContainText("(you)");
    await expect(story.last()).toContainText("Assigned to");
    const adminInvoice = await admin.request.get(
      await adminDocs
        .getByRole("link", { name: /Invoice/ })
        .getAttribute("href")
        .then((h) => h!),
    );
    expect(adminInvoice.headers()["content-type"]).toBe("application/pdf");

    await page.goto(orderUrl);
    await expect(page.locator(".status-pill")).toHaveText("Paid");
    await expect(docs.getByRole("link")).toHaveCount(2);
    await expect(docs.getByRole("link", { name: new RegExp(`Invoice ${number}`) })).toBeVisible();
    const invoice = await page.request.get(`${orderUrl}/invoice`);
    expect(invoice.status()).toBe(200);
    expect(invoice.headers()["content-type"]).toBe("application/pdf");
    expect(invoice.headers()["content-disposition"]).toBe(`inline; filename="EngineMarket-invoice-${number}.pdf"`);
    // The buyer and the admin get the same file.
    expect((await invoice.body()).equals(await adminInvoice.body())).toBe(true);
    expect((await stranger.request.get(`${orderUrl}/invoice`)).status()).toBe(404);
    await stranger.close();

    // Taking the details away again hides the confirmation, never the invoice that was issued.
    await saveCompany(admin, NO_COMPANY);
    await page.goto(orderUrl);
    await expect(docs.getByRole("link")).toHaveCount(1);
    await expect(docs.getByRole("link", { name: new RegExp(`Invoice ${number}`) })).toBeVisible();
    expect((await page.request.get(`${orderUrl}/confirmation`)).status()).toBe(404);
    expect((await page.request.get(`${orderUrl}/invoice`)).status()).toBe(200);
  });

  test("a buyer can cancel an unpaid order, which releases the engine", async ({ page }) => {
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
    const opened = await whenInteractive(page);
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

  test("the mailed link opens the order once, leaving a cookie and an address without the secret", async ({ browser }) => {
    const ref = cardOrder.split("/").pop()!;
    const mailed = `${cardOrder}?t=${encodeURIComponent(cardCookie.value)}`;
    const context = await browser.newContext();
    const page = await context.newPage();

    // Without the link this browser is told how to get in, and nothing about the order.
    const locked = await page.goto(cardOrder);
    expect(locked!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Open this page from the link in your email.");
    await expect(page.getByRole("main")).not.toContainText("Jana");

    const seen: string[] = [];
    page.on("request", (r) => seen.push(r.url()));
    const opened = await page.goto(`${mailed}&paid=1`);
    await expect(page).toHaveURL(new RegExp(`${cardOrder}\\?paid=1$`));
    expect(opened!.headers()["referrer-policy"]).toBe("no-referrer");
    expect(opened!.headers()["cache-control"]).toContain("no-store");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ref);
    // Only the first request carried the secret; nothing the page loaded afterwards did, and scripts cannot read it.
    expect(seen.filter((u) => u.includes(cardCookie.value))).toHaveLength(1);
    expect(await page.evaluate(() => document.cookie)).not.toContain("em_order");
    expect(await orderCookieOf(context, ref)).toMatchObject({ httpOnly: true, sameSite: "Lax", value: cardCookie.value });
    // The cookie belongs to this order alone: the browser does not send it anywhere else on the site.
    expect((await context.cookies("http://localhost/engines")).some((c) => c.name === "em_order")).toBe(false);

    // A link with a wrong secret opens nothing and does not undo the cookie that works.
    await page.goto(`${cardOrder}?t=not-the-right-token-at-all`);
    await expect(page).toHaveURL(new RegExp(`${cardOrder}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ref);
    await context.close();
  });

  test("the private order page needs its token", async ({ request }) => {
    const res = await request.get("/orders/EM-00000000?t=not-the-right-token-at-all");
    expect(res.status()).toBe(404);
    expect(res.headers()["set-cookie"]).toBeUndefined();
    expect((await request.get(cardOrder)).status()).toBe(404);
  });
});

test.describe("Payment notifications", () => {
  test("an unsigned or wrongly signed webhook is refused", async ({ request }) => {
    const body = JSON.stringify({ id: "evt_forged", outcome: "succeeded", ref: "sbx_00", intent: "x", amount: 1, currency: "EUR" });
    expect((await request.post("/api/payments/webhook/sandbox", { data: body, headers: { "content-type": "application/json" } })).status()).toBe(400);
    expect(
      (await request.post("/api/payments/webhook/sandbox", { data: body, headers: { "content-type": "application/json", "x-sandbox-signature": "0".repeat(64) } })).status(),
    ).toBe(400);
    expect((await request.post("/api/payments/webhook/stripe", { data: body })).status()).toBe(404);
  });

  test("placing an order without a cart, or with an amount, changes nothing", async ({ request }) => {
    const res = await request.post("/api/orders", {
      headers: { ...SAME_ORIGIN, "x-forwarded-for": freshIp() },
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

test.describe("Publishing rules", () => {
  test("an invented example record cannot be published, and an unverified price is never shown", async ({ page, browser }) => {
    await adminLogin(page);
    await page.goto("/admin/inventory/em-0006");
    await page.getByRole("button", { name: "Save and publish" }).click();
    await expect(page.getByText(/not published: .*invented example record/i)).toBeVisible();
    const visitor = await browser.newPage();
    expect((await visitor.goto("/engines/cffb-volkswagen-em-0006"))?.status()).toBe(404);

    await page.goto("/admin/inventory/em-0024");
    await page.locator("#price_mode").selectOption("fixed");
    await page.locator("#price_eur").fill("15990");
    await page.getByLabel("Verification of price").selectOption("pending");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /must be marked verified/ })).toBeVisible();
    await expect(page.locator("#publication")).toHaveValue("review");
    const res = await visitor.goto("/engines/s58b30a-bmw-em-0024");
    expect(res?.status()).toBe(404);
    await expect(visitor.locator("body")).not.toContainText("15,990");
    await visitor.close();
  });
});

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
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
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
    await expect(page).toHaveURL(/\/engines$/);
    await drawer.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/brand=mercedes-benz/);
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("button", { name: /Filters/ })).toContainText("1 active");
    await page.getByRole("button", { name: /Filters/ }).click();
    await drawer.getByRole("button", { name: "Reset filters" }).click();
    await drawer.getByRole("button", { name: "Close filters" }).click();
    await expect(page).toHaveURL(/brand=mercedes-benz/);
  });

  test("the engine page keeps quote and compatibility at hand in a bar at the foot", async ({ page }) => {
    await page.goto("/engines/b58b30b-bmw-em-0001");
    const bar = page.locator(".buy-bar");
    await expect(bar).toHaveAttribute("data-show", "true");
    await page.locator(".pdp__actions").scrollIntoViewIfNeeded();
    await expect(bar).toHaveAttribute("data-show", "false");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(bar).toHaveAttribute("data-show", "true");
    await bar.evaluate(
      (el) => new Promise<void>((done) => (getComputedStyle(el).transform === "none" ? done() : el.addEventListener("transitionend", () => done(), { once: true }))),
    );
    const link = await bar.getByRole("link", { name: "Check compatibility" }).boundingBox();
    await page.touchscreen.tap(link!.x + link!.width / 2, link!.y + link!.height / 2);
    await expect(page.getByRole("dialog", { name: "Check compatibility" })).toBeVisible();
  });
});

test.describe("Motion", () => {
  test("content below the fold is revealed once as it scrolls in", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto("/engines/b58b30b-bmw-em-0001");
    const head = page.locator(".about-engine__head");
    await expect(page.locator("html")).toHaveClass(/reveal-armed/);
    await expect(head).not.toHaveAttribute("data-shown");
    await head.scrollIntoViewIfNeeded();
    await expect(head).toHaveAttribute("data-shown", "anim");
    await expect(head).toHaveCSS("opacity", "1");
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("nothing waits for an animation: everything is visible at once", async ({ page }) => {
      await page.goto("/workshops");
      await expect(page.locator("html")).not.toHaveClass(/reveal-armed/);
      await expect(page.locator("#apply .form-card")).toHaveCSS("opacity", "1");
      const heroDuration = await page
        .locator(".photo-hero [data-seq]")
        .first()
        .evaluate((el) => getComputedStyle(el).animationDuration);
      expect(parseFloat(heroDuration)).toBeLessThanOrEqual(0.001);
      await page.goto("/engines/b58b30b-bmw-em-0001");
      await page.getByRole("button", { name: "Next photo" }).first().click();
      await expect(page.locator(".gallery__caption .tnum")).toHaveText(/^2 \//);
    });
  });
});
