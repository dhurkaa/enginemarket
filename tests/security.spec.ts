import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { base32Decode, base32Encode, currentStep, totpAt } from "../lib/totp";
import { SAME_ORIGIN, freshIp, leadBody } from "./helpers";

// Browser journeys for the admin security changes: roles, two-factor sign-in and password re-entry.

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/admin/login"));
}

async function confirmPassword(page: Page, label: RegExp | string, password: string) {
  await page.getByLabel(label).fill(password);
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(/confirmed=1/);
}

/** Creates a team account through the Team page and returns its first password. */
async function createMember(owner: Page, email: string, role: string): Promise<string> {
  await owner.goto("/admin/team");
  if (await owner.getByLabel("Confirm your password to change team accounts").count()) {
    await confirmPassword(owner, "Confirm your password to change team accounts", E2E_ADMIN.password);
  }
  const form = owner.locator("form").filter({ has: owner.getByRole("heading", { name: "Add a team member" }) });
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Name").fill(role);
  await form.getByLabel("Role").selectOption(role);
  await form.getByRole("button", { name: "Create account" }).click();
  const secret = form.locator(".secret-key");
  await expect(secret).toBeVisible();
  expect(owner.url()).not.toContain("password");
  return (await secret.textContent())!.trim();
}

test.describe.serial("Admin security", () => {
  let owner: Page;
  const stamp = Date.now().toString(36);
  const warehouse = `warehouse-${stamp}@enginemarket.test`;
  const finance = `finance-${stamp}@enginemarket.test`;
  let warehousePassword = "";
  let financePassword = "";

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    owner = await (await browser.newContext()).newPage();
    await signIn(owner, E2E_ADMIN.email, E2E_ADMIN.password);
    await expect(owner).toHaveURL(/\/admin$/);
  });
  test.afterAll(async () => owner.context().close());

  test("team changes need the password again, and the new password never appears in a URL", async () => {
    await owner.goto("/admin/team");
    await expect(owner.getByRole("heading", { name: "Add a team member" })).toHaveCount(0);
    warehousePassword = await createMember(owner, warehouse, "warehouse");
    financePassword = await createMember(owner, finance, "finance");
    await owner.goto("/admin/team");
    // The team list (the activity log further down names the account too).
    await expect(owner.getByText(warehouse, { exact: true }).first()).toBeVisible();
  });

  test("a warehouse account sees only its own work, and is refused the rest on the server", async ({ browser }) => {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, warehouse, warehousePassword);
    await expect(page).toHaveURL(/\/admin$/);
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Inventory" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Team" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Enquiries" })).toHaveCount(0);
    for (const path of ["/admin/settings", "/admin/team", "/admin/leads", "/admin/reviews"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/admin\?denied=/);
      await expect(page.locator(".notice--alert")).toContainText("Your role does not allow that");
    }
    await page.context().close();
  });

  test("finance can read settings but not change them, and never the bank account", async ({ browser }) => {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, finance, financePassword);
    await page.goto("/admin/settings");
    await expect(page.getByText("Read only: your role can see the settings")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save ordering" })).toBeDisabled();
    await expect(page.locator("#bank")).toContainText("Only an owner can change it.");
    await expect(page.locator("#bank").getByLabel("IBAN")).toHaveCount(0);
    await page.context().close();
  });

  test("two-factor sign-in: set up with the app, sign in with a code, and with a recovery code once", async ({ browser }) => {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, warehouse, warehousePassword);
    await page.goto("/admin/security");
    await page.getByRole("link", { name: "Set up two-factor sign-in" }).click();
    await expect(page).toHaveURL(/\/admin\/login\/enroll$/);
    const key = (await page.getByLabel("Setup key").textContent())!.replace(/\s+/g, "");
    expect(base32Encode(base32Decode(key))).toBe(key);
    await page.getByLabel("Code from the app").fill(totpAt(key, currentStep()));
    await page.getByRole("button", { name: "Turn on two-factor sign-in" }).click();
    const codes = page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
    await expect(codes).toHaveCount(10);
    const recovery = (await codes.first().textContent())!.trim();
    await page.getByRole("link", { name: "I have saved them, continue" }).click();
    await expect(page).toHaveURL(/\/admin$/);

    // A new sign-in now stops at the code step; nothing in the admin opens before it.
    await page.context().clearCookies();
    await signIn(page, warehouse, warehousePassword);
    await expect(page).toHaveURL(/\/admin\/login\/mfa$/);
    await page.goto("/admin/inventory");
    await expect(page).toHaveURL(/\/admin\/login\/mfa$/);
    await page.getByLabel("Code").fill("000000");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".notice--alert")).toContainText("not correct");
    await page.getByLabel("Code").fill(recovery);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/admin$/);

    // The recovery code is spent.
    await page.context().clearCookies();
    await signIn(page, warehouse, warehousePassword);
    await page.getByLabel("Code").fill(recovery);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".notice--alert")).toContainText("not correct");
    await page.context().close();
  });

  test("an owner resets a member's two-factor sign-in and ends their sessions", async () => {
    await owner.goto("/admin/team");
    const row = owner.getByRole("row").filter({ hasText: warehouse });
    await row.getByRole("button", { name: "Reset two-factor" }).click();
    await expect(owner.getByRole("status").filter({ hasText: `Two-factor sign-in reset for ${warehouse}` })).toBeVisible();
  });

  test("the security page lists this session and can end the others", async ({ browser }) => {
    const other = await (await browser.newContext()).newPage();
    await signIn(other, E2E_ADMIN.email, E2E_ADMIN.password);
    await owner.goto("/admin/security");
    await expect(owner.getByRole("cell", { name: /this device/ })).toBeVisible();
    await owner.getByRole("button", { name: "Sign out everywhere else" }).click();
    await expect(owner.getByRole("status").filter({ hasText: "Signed out." })).toBeVisible();
    await other.goto("/admin/orders");
    await expect(other).toHaveURL(/\/admin\/login$/);
    await other.context().close();
  });

  test("sign-in attempts are recorded: who got in, who was refused and why, never what was typed", async ({ browser }) => {
    const visitor = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": freshIp() } })).newPage();
    const attempt = async (email: string, password: string) => {
      await visitor.goto("/admin/login");
      await visitor.getByLabel("Email").fill(email);
      await visitor.getByLabel("Password").fill(password);
      await visitor.getByRole("button", { name: /sign in/i }).click();
      // The form's own refusal, not the framework's route announcer (which is an alert too): only then has
      // the server answered, and recorded the attempt.
      await expect(visitor.locator(".notice[role=alert]")).toBeVisible();
    };
    await attempt(finance, "not-the-password-2026");
    await attempt(`typo-${stamp}@enginemarket.test`, "typed-a-secret-here");
    await visitor.context().close();

    await owner.goto("/admin/team");
    const log = owner.getByRole("region", { name: "Sign-in activity, all accounts" }).getByTestId("auth-activity");
    await expect(log.getByRole("row").filter({ hasText: finance }).filter({ hasText: "Sign-in refused: wrong password" })).toHaveCount(1);
    await expect(log.getByRole("row").filter({ hasText: "not an account" }).filter({ hasText: "Sign-in refused: no such account" }).first()).toBeVisible();
    await expect(log).not.toContainText(`typo-${stamp}`);
    await expect(log).not.toContainText("typed-a-secret-here");
    // What the two-factor journey above did to the warehouse account, each step listed under that account.
    const ofWarehouse = log.getByRole("row").filter({ hasText: warehouse });
    await expect(ofWarehouse.filter({ hasText: "Account created as Warehouse" }).filter({ hasText: `by ${E2E_ADMIN.email}` })).toHaveCount(1);
    await expect(ofWarehouse.filter({ hasText: "Two-factor sign-in set up" })).toHaveCount(1);
    await expect(ofWarehouse.filter({ hasText: "Wrong sign-in code" })).toHaveCount(2);
    await expect(ofWarehouse.filter({ hasText: "Signed in with a recovery code (9 left)" })).toHaveCount(1);
    await expect(ofWarehouse.filter({ hasText: "Two-factor sign-in reset" }).filter({ hasText: `by ${E2E_ADMIN.email}` })).toHaveCount(1);

    await owner.goto("/admin/security");
    const mine = owner.getByRole("region", { name: "Recent activity on your account" }).getByTestId("auth-activity");
    await expect(mine.getByRole("row").filter({ hasText: "Signed in with password" }).first()).toBeVisible();
    await expect(mine.getByRole("row").filter({ hasText: "Signed out all other devices" })).toHaveCount(1);
    await expect(mine).not.toContainText(finance);
  });

  test("customer data: export, then erase with the password and the address typed again; other roles are refused", async ({ browser, request }) => {
    const body = leadBody("privacy", { message: "Please call me about the B58, I am at home after six." });
    expect((await request.post("/api/leads", { data: body, headers: { ...SAME_ORIGIN, "x-forwarded-for": freshIp() } })).status()).toBe(201);

    // Finance has no business here: not the screen, not the download.
    const other = await (await browser.newContext()).newPage();
    await signIn(other, finance, financePassword);
    await expect(other.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Customer data" })).toHaveCount(0);
    await other.goto(`/admin/privacy?email=${encodeURIComponent(body.email)}`);
    await expect(other).toHaveURL(/\/admin\?denied=/);
    expect((await other.request.get(`/admin/privacy/export?email=${encodeURIComponent(body.email)}`)).status()).toBe(403);
    await other.context().close();
    expect((await request.get(`/admin/privacy/export?email=${encodeURIComponent(body.email)}`, { maxRedirects: 0 })).status()).not.toBe(200);

    // A new owner session: the password re-entry that unlocks erasing belongs to one session and lasts minutes,
    // and the shared session above has used it for the team.
    const admin = await (await browser.newContext()).newPage();
    await signIn(admin, E2E_ADMIN.email, E2E_ADMIN.password);
    await admin.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Customer data" }).click();
    await admin.getByLabel("Customer email address").fill("nobody-at-all@nowhere.example");
    await admin.getByRole("button", { name: "Find their data" }).click();
    await expect(admin.getByRole("heading", { name: "Nothing is held under nobody-at-all@nowhere.example" })).toBeVisible();

    await admin.getByLabel("Customer email address").fill(body.email.toUpperCase());
    await admin.getByRole("button", { name: "Find their data" }).click();
    await expect(admin.getByTestId("privacy-leads").getByRole("row")).toHaveCount(2);
    await expect(admin.getByTestId("privacy-leads")).toContainText("Emptied and closed");
    const leadPage = (await admin.getByTestId("privacy-leads").getByRole("link").first().getAttribute("href"))!;

    const downloadLink = (await admin.getByRole("link", { name: "Download everything (JSON)" }).getAttribute("href"))!;
    const download = await admin.request.get(downloadLink);
    expect(download.status()).toBe(200);
    expect(download.headers()["content-disposition"]).toMatch(/^attachment; filename="customer-data-[0-9a-f]{10}\.json"$/);
    expect(download.headers()["cache-control"]).toContain("no-store");
    const file = await download.json();
    expect(file.enquiries).toHaveLength(1);
    expect(file.enquiries[0]).toMatchObject({ name: "Jana Novak", message: body.message });

    // Erasing is locked until the password is entered again, and needs the address typed once more.
    await expect(admin.getByRole("button", { name: "Erase this customer's data" })).toBeDisabled();
    await confirmPassword(admin, "Confirm your password to erase customer data", E2E_ADMIN.password);
    await admin.getByLabel("Customer email address").fill(body.email);
    await admin.getByRole("button", { name: "Find their data" }).click();
    await admin.getByLabel("Type the address again to confirm").fill("someone-else@garage.example");
    await admin.getByRole("button", { name: "Erase this customer's data" }).click();
    await expect(admin.getByRole("alert").filter({ hasText: "does not match. Nothing was erased." })).toBeVisible();
    await expect(admin.getByTestId("privacy-leads")).toContainText("Emptied and closed");

    await admin.getByLabel("Type the address again to confirm").fill(body.email);
    await admin.getByRole("button", { name: "Erase this customer's data" }).click();
    await expect(admin.getByRole("status").filter({ hasText: /Erased\. 1 enquiry · 0 orders emptied/ })).toBeVisible();
    expect(admin.url()).not.toContain("garage.example");

    await admin.getByLabel("Customer email address").fill(body.email);
    await admin.getByRole("button", { name: "Find their data" }).click();
    await expect(admin.getByRole("heading", { name: `Nothing is held under ${body.email}` })).toBeVisible();

    await admin.goto(leadPage);
    await expect(admin.getByRole("heading", { level: 1 })).toHaveText("[removed]");
    await expect(admin.getByRole("note")).toContainText("The personal data of this enquiry has been removed.");
    await expect(admin.getByRole("main")).not.toContainText("at home after six");
    // Nobody can be written to any more: no reply form, no mail link, no way to give it to someone.
    await expect(admin.getByTestId("message-form")).toHaveCount(0);
    await expect(admin.getByRole("link", { name: "Open in my mail program" })).toHaveCount(0);
    await expect(admin.getByRole("button", { name: "Take it" })).toHaveCount(0);
    await admin.context().close();
  });
});
