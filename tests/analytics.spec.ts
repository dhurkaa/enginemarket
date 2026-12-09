import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { E2E_STATS_HOST } from "../playwright.config";
import { B58, actLikeAPerson, fillEnquiry, freshIp, person, whenInteractive } from "./helpers";

// Usage statistics: nothing leaves the browser before the visitor says yes. The test server is configured
// with a Plausible endpoint that does not exist; these tests answer for it and record what arrives. Every
// other test file starts with the answer "no" already stored (playwright.config.ts), as a visitor who
// declined would.

type Sent = { name: string; url: string; domain: string; referrer?: string; props?: Record<string, string | number> };

/** Answers for the statistics endpoint and collects what the page sends there. */
async function listen(context: BrowserContext): Promise<Sent[]> {
  const sent: Sent[] = [];
  await context.route(`${E2E_STATS_HOST}/**`, async (route) => {
    const req = route.request();
    expect(req.method()).toBe("POST");
    expect(new URL(req.url()).pathname).toBe("/api/event");
    // No cookie and no credential of this site travels with a count.
    expect(req.headers().cookie).toBeUndefined();
    sent.push(JSON.parse(req.postData() ?? "{}") as Sent);
    await route.fulfill({ status: 202, body: "ok", headers: { "access-control-allow-origin": "*" } });
  });
  return sent;
}

const question = (page: Page) => page.getByRole("region", { name: "Usage statistics" });

test.describe("Usage statistics and consent", () => {
  // A visitor who has not been asked yet.
  test.use({ storageState: { cookies: [], origins: [] } });

  test("asks once, sends nothing before an answer, and nothing ever after a no", async ({ page, context }) => {
    const sent = await listen(context);
    await page.goto("/");
    await expect(question(page)).toBeVisible();
    await expect(question(page)).toContainText("No cookies, no advertising, nothing that identifies you.");
    // The two answers are equals: same size, same style, refusing comes first.
    const [no, yes] = [question(page).getByRole("button", { name: "No thanks" }), question(page).getByRole("button", { name: "Yes, count my visit" })];
    expect((await no.boundingBox())!.width).toBeCloseTo((await yes.boundingBox())!.width, 0);
    expect(await no.getAttribute("class")).toBe(await yes.getAttribute("class"));
    await page.goto("/engines");
    await page.locator("html[data-ready]").waitFor();
    expect(sent).toEqual([]);

    await question(page).getByRole("button", { name: "No thanks" }).click();
    await expect(question(page)).toHaveCount(0);
    for (const path of [B58.path, "/engines?q=B58B30B", "/contact"]) {
      await page.goto(path);
      await page.locator("html[data-ready]").waitFor();
      await expect(question(page)).toHaveCount(0);
    }
    expect(sent).toEqual([]);
    expect(await context.cookies()).toEqual([]);
  });

  test("after a yes: page views, a search and a sent enquiry are counted, without query strings or what was typed", async ({ page, context }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": freshIp() });
    const sent = await listen(context);
    const origin = new URL(page.url() === "about:blank" ? test.info().project.use.baseURL! : page.url()).origin;
    await page.goto("/");
    await question(page).getByRole("button", { name: "Yes, count my visit" }).click();
    await expect(question(page)).toHaveCount(0);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ name: "pageview", url: `${origin}/`, domain: "enginemarket.test" });

    // A search for an engine code: the term and how many results it had.
    await page.goto("/engines?q=b58b30b&sort=code");
    await expect.poll(() => sent.filter((e) => e.name === "Search").length).toBe(1);
    const search = sent.find((e) => e.name === "Search")!;
    expect(search.url).toBe(`${origin}/engines`);
    expect(search.props).toMatchObject({ term: "B58B30B" });
    expect(Number(search.props!.results)).toBeGreaterThan(0);

    // A search that could identify someone (a VIN) is counted, not recorded.
    await page.goto("/engines?q=WBAJA51070B123456");
    await expect.poll(() => sent.filter((e) => e.name === "Search").length).toBe(2);
    expect(sent.filter((e) => e.name === "Search")[1].props).toEqual({ term: "other", results: 0 });

    // An enquiry: which kind, nothing of its contents.
    await page.goto(`/contact?type=quote&engine=${B58.id}`);
    const opened = await whenInteractive(page);
    const who = person("stats");
    await fillEnquiry(page, who, "Please do not put this sentence into any statistics.");
    await actLikeAPerson(opened);
    await page
      .getByTestId("lead-form-contact")
      .getByRole("button", { name: /Send enquiry/ })
      .click();
    await expect(page.getByTestId("lead-sent")).toBeVisible();
    await expect.poll(() => sent.filter((e) => e.name === "Enquiry sent").length).toBe(1);
    expect(sent.find((e) => e.name === "Enquiry sent")).toMatchObject({ url: `${origin}/contact`, props: { kind: "contact" } });

    const everything = JSON.stringify(sent);
    for (const secret of [who.email, who.name, who.phone, "statistics.", "?q=", "?type=", "WBAJA51070B123456"]) expect(everything, secret).not.toContain(secret);
    expect(sent.filter((e) => e.name === "pageview").map((e) => new URL(e.url).pathname)).toEqual(["/", "/engines", "/engines", "/contact"]);
    for (const e of sent) expect(e.domain).toBe("enginemarket.test");
    // Counting sets no cookie.
    expect(await context.cookies()).toEqual([]);
  });

  test("the answer can be changed from the footer", async ({ page, context }) => {
    const sent = await listen(context);
    await page.goto("/about");
    await question(page).getByRole("button", { name: "No thanks" }).click();
    await page.getByRole("contentinfo").getByRole("button", { name: "Statistics choice" }).click();
    await expect(question(page)).toBeVisible();
    await question(page).getByRole("button", { name: "Yes, count my visit" }).click();
    await expect.poll(() => sent.map((e) => e.name)).toEqual(["pageview"]);
    await page.goto("/delivery");
    await expect(question(page)).toHaveCount(0);
    await expect.poll(() => sent.length).toBe(2);
  });

  test('a browser that says "do not track" is not asked and not counted', async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }));
    const sent = await listen(context);
    const page = await context.newPage();
    for (const path of ["/", "/engines?q=B58"]) {
      await page.goto(path);
      await page.locator("html[data-ready]").waitFor();
      await expect(question(page)).toHaveCount(0);
    }
    // Even a stored "yes" from earlier does not outrank the browser's signal.
    await page.evaluate(() => localStorage.setItem("em_consent", `granted:${Date.now()}`));
    await page.goto("/about");
    await page.locator("html[data-ready]").waitFor();
    expect(sent).toEqual([]);
    await context.close();
  });

  test("the page policy lets the browser reach the statistics endpoint and no other foreign address", async ({ page, context, request }) => {
    const csp = (await request.get("/")).headers()["content-security-policy"];
    expect(csp).toContain(`connect-src 'self' ${E2E_STATS_HOST};`);
    expect(csp).not.toContain(`script-src 'self' ${E2E_STATS_HOST}`);
    expect(csp.match(/https?:\/\/[a-z0-9.-]+/g)!.sort()).toEqual(["https://checkout.stripe.com", E2E_STATS_HOST].sort());

    await page.addInitScript(() => {
      const w = window as unknown as { __violations: string[] };
      w.__violations = [];
      document.addEventListener("securitypolicyviolation", (e) => w.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const sent = await listen(context);
    await page.goto("/");
    await question(page).getByRole("button", { name: "Yes, count my visit" }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations)).toEqual([]);
    // The admin is not part of it: no question, no count.
    await page.goto("/admin/login");
    await expect(question(page)).toHaveCount(0);
    await expect(page.getByLabel("Email")).toBeVisible();
    expect(sent).toHaveLength(1);
  });
});
