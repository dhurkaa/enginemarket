import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { SAME_ORIGIN, freshIp, leadBody } from "./helpers";

// The admin as a tool for a team (Phase 5): lists that sort, page and remember, bulk changes, the price
// sheet, one timeline per record, assignment, reply templates, the audit log, figures over time, a phone.

async function signIn(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/admin/login"));
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe.serial("Admin for a team", () => {
  let admin: Page;
  const who = `jana.team.${Date.now()}@garage.example`;

  test.beforeAll(async ({ browser, request }: { browser: Browser; request: import("@playwright/test").APIRequestContext }) => {
    const sent = await request.post("/api/leads", { data: leadBody("team", { email: who, name: "Jana Team" }), headers: { ...SAME_ORIGIN, "x-forwarded-for": freshIp() } });
    expect(sent.status()).toBe(201);
    admin = await (await browser.newContext()).newPage();
    await signIn(admin);
  });
  test.afterAll(async () => admin.context().close());

  test("the inventory list orders by a column, and turns the order round on a second press", async () => {
    await admin.goto("/admin/inventory");
    const table = admin.locator("table.data-table");
    const codes = () => table.locator("tbody td.code").allTextContents();
    const header = (name: string) => table.getByRole("columnheader", { name });
    await expect(header("ID")).toHaveAttribute("aria-sort", "ascending");

    await header("Code").getByRole("link").click();
    await expect(admin).toHaveURL(/sort=code&dir=asc/);
    await expect(header("Code")).toHaveAttribute("aria-sort", "ascending");
    await expect(header("ID")).not.toHaveAttribute("aria-sort", /.+/);
    const up = await codes();
    expect(up.length).toBeGreaterThan(10);
    expect(up).toEqual([...up].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));

    await header("Code").getByRole("link").click();
    await expect(admin).toHaveURL(/sort=code&dir=desc/);
    await expect(header("Code")).toHaveAttribute("aria-sort", "descending");
    expect(await codes()).toEqual([...up].reverse());

    // A filter keeps the order; clearing the filters keeps it too.
    await admin.getByLabel("Publication").selectOption("published");
    await admin.getByRole("button", { name: "Filter" }).click();
    await expect(admin).toHaveURL(/publication=published/);
    await expect(admin).toHaveURL(/sort=code/);
    for (const chip of await table.locator('tbody td[data-label="Publication"] .chip').allTextContents()) expect(chip).toBe("published");
    await expect(admin.getByRole("heading", { level: 1 })).toContainText("match");
    await admin.getByRole("link", { name: "Clear filters" }).click();
    await expect(admin).toHaveURL(/\/admin\/inventory\?sort=code&dir=desc$/);
  });

  test("a view is saved under a name, opened again from anywhere, and removed", async () => {
    await admin.goto("/admin/inventory?publication=draft");
    const views = admin.getByRole("region", { name: "Saved views" });
    await views.getByText("Save this view").click();
    await views.getByLabel("Name of the view").fill("Drafts to finish");
    await views.getByRole("button", { name: "Save" }).click();
    await expect(views.getByRole("status")).toHaveText("View saved.");
    await expect(admin).toHaveURL(/publication=draft/);
    const chip = views.getByRole("link", { name: "Drafts to finish" });
    await expect(chip).toHaveAttribute("aria-current", "true");

    await admin.goto("/admin/inventory");
    await expect(views.getByRole("link", { name: "Drafts to finish" })).not.toHaveAttribute("aria-current", "true");
    await views.getByRole("link", { name: "Drafts to finish" }).click();
    await expect(admin).toHaveURL(/\/admin\/inventory\?publication=draft$/);
    for (const c of await admin.locator('tbody td[data-label="Publication"] .chip').first().allTextContents()) expect(c).toBe("draft");

    // Nothing to save without a filter.
    await admin.goto("/admin/inventory");
    await views.getByText("Save this view").click();
    await views.getByLabel("Name of the view").fill("Everything");
    await views.getByRole("button", { name: "Save" }).click();
    await expect(views.getByRole("status")).toContainText("Nothing to save");

    await views.getByRole("button", { name: "Remove the view Drafts to finish" }).click();
    await expect(views.getByRole("status")).toHaveText("View removed.");
    await expect(views.getByRole("link", { name: "Drafts to finish" })).toHaveCount(0);
  });

  test("ticked listings are changed together; one that may not be published is left alone and named", async () => {
    await admin.goto("/admin/inventory?publication=draft");
    const rows = admin.locator("table.data-table tbody tr");
    const total = await rows.count();
    expect(total).toBeGreaterThan(2);
    const firstId = (await rows.nth(0).locator('td[data-label="ID"]').innerText()).trim();
    const secondId = (await rows.nth(1).locator('td[data-label="ID"]').innerText()).trim();

    // Nothing ticked: said, not ignored.
    await admin.getByRole("button", { name: "Apply" }).click();
    await expect(admin.getByText("Nothing was ticked.")).toBeVisible();

    // The box in the bar ticks the whole page and says how many.
    const all = admin.getByRole("checkbox", { name: /Tick every listing on this page/ });
    await all.check();
    await expect(admin.locator(".bulk-bar__all")).toContainText(`${total} ticked`);
    await all.uncheck();
    await rows.nth(0).getByRole("checkbox").check();
    await rows.nth(1).getByRole("checkbox").check();
    await expect(admin.locator(".bulk-bar__all")).toContainText("2 ticked");

    // Drafts in the seed are example records: they may not be published. Both are left as they were.
    await admin.getByLabel("With the ticked listings").selectOption("publish");
    await admin.getByRole("button", { name: "Apply" }).click();
    const result = admin.getByTestId("bulk-result");
    await expect(result).toContainText("0 listings published.");
    await expect(result).toContainText("2 could not be published and were left as they were");
    await expect(result.getByRole("link", { name: firstId })).toHaveAttribute("href", `/admin/inventory/${firstId}`);
    await expect(result.getByRole("link", { name: secondId })).toBeVisible();
    await expect(admin).toHaveURL(/publication=draft/);
    await expect(rows).toHaveCount(total);

    // Archiving has no such rule: one listing leaves the drafts, and comes back when unpublished.
    await rows.nth(0).getByRole("checkbox").check();
    await admin.getByLabel("With the ticked listings").selectOption("archive");
    await admin.getByRole("button", { name: "Apply" }).click();
    await expect(admin.getByTestId("bulk-result")).toContainText("1 listing archived.");
    await expect(rows).toHaveCount(total - 1);
    await admin.goto("/admin/inventory?publication=archived");
    await admin.locator("table.data-table tbody tr", { hasText: firstId }).getByRole("checkbox").check();
    await admin.getByLabel("With the ticked listings").selectOption("unpublish");
    await admin.getByRole("button", { name: "Apply" }).click();
    await expect(admin.getByTestId("bulk-result")).toContainText("1 listing moved back to draft.");
    await admin.goto("/admin/inventory?publication=draft");
    await expect(rows).toHaveCount(total);
  });

  test("the list is exported as a price sheet, for staff only", async ({ request }) => {
    const res = await admin.request.get("/admin/inventory/export?publication=published");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="enginemarket-inventory-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = (await res.body()).toString("utf8");
    expect(body.charCodeAt(0)).toBe(0xfeff);
    const lines = body.slice(1).trim().split("\r\n");
    expect(lines[0]).toBe("id;engine;listed_as;photos;page;in_stock;price_eur;vat_included;vat_rate_percent;note;publication");
    expect(lines.length).toBeGreaterThan(5);
    expect(lines.slice(1).every((l) => l.endsWith(";published"))).toBe(true);
    expect(lines.some((l) => l.startsWith("em-0001;BMW B58B30B;complete engine;"))).toBe(true);
    // Not for anyone who is not signed in: sent to the sign-in page, and no sheet in the answer.
    const anon = await request.get("/admin/inventory/export", { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(anon.status());
    expect(anon.headers().location).toContain("/admin/login");
    expect((await anon.text()).includes("em-0001")).toBe(false);
  });

  test("a price sheet is shown row by row before anything is written", async () => {
    await admin.goto("/admin/inventory");
    await admin.getByRole("link", { name: "Import prices" }).click();
    await expect(admin).toHaveURL(/\/admin\/inventory\/import$/);
    await expect(admin.getByRole("heading", { name: "What a sheet does" })).toBeVisible();

    // Nothing chosen: said.
    await admin.getByRole("button", { name: "Show what it would change" }).click();
    await expect(admin.locator(".notice[role=alert]")).toHaveText("Choose a CSV file, or paste the sheet into the box.");

    await admin
      .getByLabel("Or paste the sheet here")
      .fill(
        ["id;price_eur;in_stock;vat_included;vat_rate_percent", "em-0001;4 920,50;yes;yes;23", "em-0003;;yes;yes;23", "em-0006;500;yes;yes;23", "em-0004;abc;yes;;23"].join("\n"),
      );
    await admin.getByRole("button", { name: "Show what it would change" }).click();
    const result = admin.getByTestId("import-result");
    await expect(result.getByRole("status")).toContainText("1 listing would get a price.");
    await expect(result.getByRole("status")).toContainText("2 rows have a problem and are left as they are.");
    await expect(result.getByRole("status")).toContainText("1 row has no price and stays “price on request”.");
    const outcome = (id: string) => result.locator("tbody tr", { hasText: id });
    await expect(outcome("em-0001")).toContainText("will change");
    await expect(outcome("em-0001")).toContainText("price on request → €4920.50 (incl. 23 % VAT), in stock");
    await expect(outcome("em-0003")).toContainText("no price");
    await expect(outcome("em-0006")).toContainText("not changed");
    await expect(outcome("em-0006")).toContainText("example record");
    await expect(outcome("em-0004")).toContainText('price "abc" is not a number above 0');
    await expect(result.getByRole("button", { name: "Apply 1 price" })).toBeVisible();

    // Nothing was written by looking: the listing still has no price.
    const listing = await admin.request.get("/admin/inventory/export?q=em-0001");
    expect((await listing.body()).toString("utf8")).toMatch(/em-0001;BMW B58B30B;complete engine;\d+;[^;]+;;;;;/);
    await result.getByRole("link", { name: "Start again with another sheet" }).click();
    await expect(admin.getByLabel("Or paste the sheet here")).toHaveValue("");
  });

  test("the team writes its reply templates; the page starts empty and says what they are for", async () => {
    await admin.goto("/admin");
    await admin.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Reply templates" }).click();
    await expect(admin).toHaveURL(/\/admin\/templates$/);
    await expect(admin.getByText("No templates yet.")).toBeVisible();

    await admin.getByLabel("Name", { exact: true }).fill("Ask for the VIN");
    await admin.getByLabel("Subject line").fill("Your enquiry {ref}");
    await admin.getByLabel("Text", { exact: true }).fill("Hello {name},\n\nto confirm the fit we need the VIN of your vehicle.\n\nAbout: {engine}");
    await admin.getByRole("button", { name: "Add the template" }).click();
    await expect(admin.locator(".notice[role=status]")).toHaveText("The template was saved.");
    const card = admin.locator('[data-template="Ask for the VIN"]');
    await expect(card).toContainText("Your enquiry {ref}");

    // The same name again is refused.
    await admin.getByLabel("Name", { exact: true }).fill("ask for the vin");
    await admin.getByLabel("Subject line").fill("x");
    await admin.getByLabel("Text", { exact: true }).fill("y");
    await admin.getByRole("button", { name: "Add the template" }).click();
    await expect(admin.locator(".notice[role=alert]")).toHaveText("Another template already has that name.");

    // Editing changes it in place.
    await admin.goto("/admin/templates");
    await card.getByRole("link", { name: "Edit" }).click();
    await expect(admin.getByRole("heading", { name: "Edit “Ask for the VIN”" })).toBeVisible();
    await admin.getByLabel("Text", { exact: true }).fill("Hello {name},\n\nto confirm the fit we need the VIN of your vehicle.");
    await admin.getByRole("button", { name: "Save changes" }).click();
    await expect(admin.locator('[data-template="Ask for the VIN"] .template-body')).not.toContainText("{engine}");
  });

  test("an enquiry has one timeline: taken by a person, answered from a template, noted, all in order", async () => {
    await admin.goto("/admin/leads");
    await admin.locator("table.data-table tbody tr", { hasText: who }).getByRole("link").first().click();
    await expect(admin.getByRole("heading", { level: 1, name: "Jana Team" })).toBeVisible();
    await expect(admin.getByTestId("lead-status")).toHaveText("new");
    const timeline = admin.locator("#timeline .timeline__item");
    await expect(timeline.first()).toContainText("Enquiry received (contact)");
    await expect(timeline.filter({ hasText: "Notice to the team" })).toContainText("not sent");

    // Take it.
    const assign = admin.getByRole("region", { name: "Assigned to" });
    await expect(assign).toContainText("Nobody yet");
    await assign.getByRole("button", { name: "Take it" }).click();
    await expect(admin.getByText("Assignment saved.")).toBeVisible();
    await expect(assign).toContainText("(you)");
    await expect(assign.getByRole("button", { name: "Take it" })).toHaveCount(0);
    await expect(timeline.filter({ hasText: /^.*Assigned to/ })).toHaveCount(1);

    // Reply from the template: the reference and the name are filled in, the text can still be changed.
    const reply = admin.getByTestId("message-form");
    await reply.getByLabel("Start from a template").selectOption({ label: "Ask for the VIN" });
    const ref = (await admin.locator(".admin-head .label").innerText()).split("/").pop()!.trim();
    await expect(reply.getByLabel("Subject")).toHaveValue(`Your enquiry ${ref}`);
    await expect(reply.getByLabel(/^Message to/)).toHaveValue("Hello Jana Team,\n\nto confirm the fit we need the VIN of your vehicle.");
    // A placeholder left in the text blocks sending, and says so.
    await reply.getByLabel(/^Message to/).fill("Hello {name}, one more thing.");
    await expect(reply.getByRole("alert")).toContainText("placeholder in braces");
    await expect(reply.getByRole("button", { name: "Send to the customer" })).toHaveAttribute("aria-disabled", "true");
    await reply.getByLabel(/^Message to/).fill("Hello Jana Team,\n\nto confirm the fit we need the VIN of your vehicle.\n\nRegards, the counter");
    await expect(reply.getByRole("alert")).toHaveCount(0);
    // Picking the template again while the text is the person's own asks first.
    await reply.getByLabel("Start from a template").selectOption({ label: "Write from scratch" });
    await reply.getByLabel("Start from a template").selectOption({ label: "Ask for the VIN" });
    await reply.getByRole("button", { name: "Keep my text" }).click();
    await expect(reply.getByLabel(/^Message to/)).toHaveValue(/Regards, the counter$/);
    await reply.getByRole("button", { name: "Send to the customer" }).click();

    await expect(admin.getByText("Your message is on its way.")).toBeVisible();
    await expect(admin.getByTestId("lead-status")).toHaveText("contacted");
    const sent = timeline.filter({ hasText: "Reply to the customer" });
    await expect(sent).toContainText(`Reply to the customer: Your enquiry ${ref}`);
    await expect(sent.locator(".timeline__body")).toContainText("Regards, the counter");
    // The test shop has no mail provider: the timeline says so instead of pretending it was delivered.
    await expect(sent).toContainText("not sent: no mail provider is configured");
    await expect(timeline.filter({ hasText: "Marked contacted" })).toContainText("was new");

    // A note joins the same list, last.
    await admin.getByLabel("Add an internal note").fill("Customer will send the VIN tomorrow.");
    await admin.getByRole("button", { name: "Add note" }).click();
    await expect(timeline.last()).toContainText("Internal note");
    await expect(timeline.last().locator(".timeline__body")).toHaveText("Customer will send the VIN tomorrow.");
    // Oldest first: the times never go backwards.
    const times = await admin.locator("#timeline time").evaluateAll((els) => els.map((e) => e.getAttribute("datetime")!));
    expect(times).toEqual([...times].sort());

    // The list finds it under "assigned to me", and shows who has it.
    await admin.goto("/admin/leads?assigned=me");
    const mine = admin.locator("table.data-table tbody tr");
    await expect(mine).toHaveCount(1);
    await expect(mine.first()).toContainText("Jana Team");
    await expect(mine.first().locator('td[data-label="Assigned to"]')).not.toHaveText("nobody");
    await admin.goto("/admin/leads?assigned=none");
    await expect(admin.locator("table.data-table tbody tr", { hasText: who })).toHaveCount(0);
  });

  test("the audit log shows who did what, newest first, and narrows by kind of action", async () => {
    await admin.goto("/admin");
    await admin.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Audit log" }).click();
    await expect(admin).toHaveURL(/\/admin\/audit$/);
    const rows = admin.locator("table.data-table tbody tr");
    await expect(rows.first()).toBeVisible();
    const actions = async () => (await rows.locator('td[data-label="What"]').allTextContents()).map((t) => t.trim());
    const everything = await actions();
    for (const expected of ["lead.message", "lead.assign", "template.update", "template.create", "inventory.export", "engine.unpublish", "engine.archive"])
      expect(everything, expected).toContain(expected);
    // Newest first.
    expect(everything.indexOf("lead.message")).toBeLessThan(everything.indexOf("template.create"));

    await admin.getByLabel("What", { exact: true }).selectOption("lead.");
    await admin.getByRole("button", { name: "Filter" }).click();
    await expect(admin).toHaveURL(/action=lead\./);
    const lead = await actions();
    expect(lead.length).toBeGreaterThan(0);
    expect(lead.every((a) => a.startsWith("lead."))).toBe(true);
    // An entry about an enquiry leads to that enquiry.
    await rows.first().locator('td[data-label="About"]').getByRole("link").click();
    await expect(admin).toHaveURL(/\/admin\/leads\/[0-9a-f-]{36}$/);

    await admin.goto("/admin/audit?q=does-not-exist");
    await expect(admin.getByText("No entry matches these filters.")).toBeVisible();
    await admin.getByRole("link", { name: "Clear filters" }).click();
    await expect(rows.first()).toBeVisible();
  });

  test("the overview shows figures over time, each with its definition and its numbers as a table", async () => {
    await admin.goto("/admin");
    const figures = admin.getByTestId("figures");
    await expect(figures.locator("[data-figure]")).toHaveCount(5);
    await expect(figures).toContainText("The last 12 weeks, this week included");

    const enquiries = figures.locator('[data-figure="enquiries"]');
    await expect(enquiries.getByRole("img")).toHaveAttribute("aria-label", /^Enquiries, Week of .+ to Week of .+\. Total \d+; highest \d+, Week of .+\.$/);
    await enquiries.getByText("Show the numbers").click();
    await expect(enquiries.locator("tbody tr")).toHaveCount(12);
    const total = (await enquiries.locator("tbody td:last-child").allTextContents()).map(Number).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0);
    // No axis value appears twice, and a count axis has no fractions.
    const ticks = await enquiries.locator("svg g:has(> line) > text").allTextContents();
    expect(new Set(ticks).size).toBe(ticks.length);
    for (const t of ticks) expect(t).toMatch(/^\d+$/);

    await expect(figures.locator('[data-figure="conversion"]')).toContainText("marked “won”, or the same e-mail address placed an order afterwards");
    await expect(figures.locator('[data-figure="conversion"] .figure__value')).toHaveText(/^\d+ %$/);
    // The enquiry answered above gives the response time something to measure.
    const reply = figures.locator('[data-figure="first-reply"]');
    await expect(reply.locator(".figure__value")).toHaveText(/^\d+ (minutes?|hours?|days)$/);
    await expect(reply).toContainText("from arrival until someone first moved it on from “new”");
    await expect(reply.locator("table.group-bars tbody tr")).toHaveCount(5);
    const stock = figures.locator('[data-figure="stock-age"]');
    await expect(stock.locator(".figure__value")).toHaveText(/^\d+ days$/);
    const groups = (await stock.locator(".group-bars__n").allTextContents()).map(Number);
    expect(groups.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  test("on a phone the lists become records, nothing scrolls sideways, and the controls take a finger", async () => {
    await admin.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/admin", "/admin/inventory", "/admin/inventory/import", "/admin/leads", "/admin/orders", "/admin/audit", "/admin/templates"]) {
      await admin.goto(path);
      expect(await overflow(admin), path).toBeLessThanOrEqual(0);
    }
    await admin.goto("/admin/inventory");
    const table = admin.locator("table.data-table--stack");
    // The header row is for screen readers only; each cell carries its column's name instead.
    expect(await table.locator("thead").evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
    const cell = table.locator("tbody tr").first().locator('td[data-label="Code"]');
    expect(await cell.evaluate((el) => getComputedStyle(el, "::before").content)).toBe('"Code"');
    // A record is narrower than the screen and its facts sit in two columns.
    const row = (await table.locator("tbody tr").first().boundingBox())!;
    expect(row.width).toBeLessThanOrEqual(390);
    const id = (await table.locator("tbody tr").first().locator('td[data-label="ID"]').boundingBox())!;
    const code = (await cell.boundingBox())!;
    expect(Math.abs(id.y - code.y)).toBeLessThan(4);
    expect(code.x).toBeGreaterThan(id.x + 60);
    for (const name of ["Export CSV", "Import prices", "Add a listing"]) {
      const box = (await admin.getByRole("link", { name }).boundingBox())!;
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
    await admin.setViewportSize({ width: 1280, height: 900 });
  });
});
