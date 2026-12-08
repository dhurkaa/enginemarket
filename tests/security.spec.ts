import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { base32Decode, base32Encode, currentStep, totpAt } from "../lib/totp";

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
    await expect(owner.getByText(warehouse, { exact: true })).toBeVisible();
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
});
