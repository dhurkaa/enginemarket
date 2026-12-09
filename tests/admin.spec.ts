import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { B58, SAME_ORIGIN, freshIp, leadBody } from "./helpers";

// The admin shell: overview queue and figures, grouped navigation, the command palette, and phone width.

async function signIn(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/admin/login"));
}

test.describe.serial("Admin overview and palette", () => {
  let admin: Page;
  test.beforeAll(async ({ browser, request }: { browser: Browser; request: import("@playwright/test").APIRequestContext }) => {
    const sent = await request.post("/api/leads", { data: leadBody("overview"), headers: { ...SAME_ORIGIN, "x-forwarded-for": freshIp() } });
    expect(sent.status()).toBe(201);
    admin = await (await browser.newContext()).newPage();
    await signIn(admin);
  });
  test.afterAll(async () => admin.context().close());

  test("the overview leads with what is waiting, and counts it in the navigation", async () => {
    await admin.goto("/admin");
    const queue = admin.getByRole("region", { name: "Waiting for you" });
    const row = queue.getByRole("link", { name: /New enquir/ });
    await expect(row).toBeVisible();
    const n = Number(await row.locator("b").textContent());
    expect(n).toBeGreaterThan(0);
    const nav = admin.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: /^Enquiries/ }).locator(".nav-badge")).toHaveText(String(n));
    await row.click();
    await expect(admin).toHaveURL(/\/admin\/leads\?status=new$/);
  });

  test("the period switch recounts the figures and stays in the address", async () => {
    await admin.goto("/admin");
    await expect(admin.getByRole("heading", { name: "Last 30 days" })).toBeVisible();
    await admin.getByRole("group", { name: "Period" }).getByRole("link", { name: "7 days" }).click();
    await expect(admin).toHaveURL(/\/admin\?days=7$/);
    await expect(admin.getByRole("heading", { name: "Last 7 days" })).toBeVisible();
    const enquiries = admin.locator(".kpis > div", { hasText: "Enquiries" }).locator("dd").first();
    expect(Number(await enquiries.textContent())).toBeGreaterThan(0);
    await expect(admin.getByRole("img", { name: /enquiries in the last 7 days/ })).toBeVisible();
  });

  test("Ctrl K opens the palette: a code finds the listing, a page name jumps to it", async () => {
    await admin.goto("/admin");
    const palette = admin.getByRole("dialog", { name: "Search and commands" });
    await expect(async () => {
      await admin.keyboard.press("Control+K");
      await expect(palette).toBeVisible({ timeout: 1000 });
    }).toPass();
    const input = palette.getByRole("combobox");
    await expect(input).toBeFocused();
    await input.fill(B58.code);
    await expect(palette.getByRole("option", { name: new RegExp(B58.code) }).first()).toBeVisible();
    await input.press("Enter");
    await expect(admin).toHaveURL(new RegExp(`/admin/inventory/${B58.id}$`));

    // The page has just loaded: retry until its scripts are running and the button opens the palette.
    await expect(async () => {
      await admin.getByRole("button", { name: "Search… Ctrl K" }).click();
      await expect(admin.getByRole("dialog", { name: "Search and commands" })).toBeVisible({ timeout: 1000 });
    }).toPass();
    await admin.getByRole("dialog", { name: "Search and commands" }).getByRole("combobox").fill("sett");
    await expect(admin.getByRole("option", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
    await admin.keyboard.press("Enter");
    await expect(admin).toHaveURL(/\/admin\/settings$/);

    await expect(async () => {
      await admin.getByRole("button", { name: "Search… Ctrl K" }).click();
      await expect(admin.getByRole("dialog", { name: "Search and commands" })).toBeVisible({ timeout: 1000 });
    }).toPass();
    await admin.keyboard.press("Escape");
    await expect(admin.getByRole("dialog", { name: "Search and commands" })).toBeHidden();
  });

  test("admin search is closed to visitors", async ({ request }) => {
    const res = await request.get(`/admin/search?q=${B58.code}`, { maxRedirects: 0 });
    expect(res.status()).not.toBe(200);
  });

  test("the admin fits a phone", async () => {
    await admin.setViewportSize({ width: 375, height: 760 });
    for (const path of ["/admin", "/admin/orders", "/admin/inventory", "/admin/leads", "/admin/settings", "/admin/team"]) {
      await admin.goto(path);
      const overflow = await admin.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
    await expect(admin.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: /^Orders/ })).toBeVisible();
  });
});

test.describe("Inner pages", () => {
  test("delivery explains how a route is priced and lists the countries the checkout accepts", async ({ page }) => {
    await page.goto("/delivery");
    await expect(page.getByRole("heading", { name: "How delivery is priced" })).toBeVisible();
    await expect(page.locator(".steps__list > li")).toHaveCount(4);
    const countries = page.locator(".countries__list > li");
    await expect(countries).toHaveCount(27);
    await expect(countries.filter({ hasText: "Slovakia" })).toContainText("SK");
    await page.getByRole("link", { name: /Engine sourcing/ }).click();
    await expect(page).toHaveURL(/\/sourcing$/);
  });

  test("sourcing and workshops say how each works; standards explains the three marks", async ({ page }) => {
    await page.goto("/sourcing");
    await expect(page.getByRole("heading", { name: "How sourcing works" })).toBeVisible();
    await expect(page.locator(".steps__list > li")).toHaveCount(4);
    await page.goto("/workshops");
    await expect(page.getByRole("heading", { name: "Made for the counter" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "How a trade account starts" })).toBeVisible();
    await page.goto("/standards");
    for (const mark of ["Verified on the unit", "Supplier's statement", "Manufacturer figure"]) {
      await expect(page.getByRole("heading", { name: mark })).toBeVisible();
    }
  });
});
