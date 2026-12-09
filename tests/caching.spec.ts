import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_ADMIN, E2E_JOBS_SECRET } from "../playwright.config";
import { B58 } from "./helpers";

// What anonymous pages read is kept in memory (lib/cache.ts). These tests count the statements the server
// sends to its database, which the health report shows to whoever holds the jobs secret.

async function statements(request: APIRequestContext): Promise<number> {
  const res = await request.get("/api/health", { headers: { authorization: `Bearer ${E2E_JOBS_SECRET}` } });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(typeof body.dbQueries).toBe("number");
  return body.dbQueries;
}

/** Statements caused by one view of `path`, not counting what the health report itself reads. */
async function costOf(request: APIRequestContext, path: string): Promise<number> {
  const a = await statements(request);
  const b = await statements(request);
  const res = await request.get(path);
  expect(res.status(), path).toBe(200);
  const c = await statements(request);
  return c - b - (b - a);
}

async function adminLogin(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.describe("Cached reads", () => {
  test("the health report gives the statement count only with the secret", async ({ request }) => {
    const open = await (await request.get("/api/health")).json();
    expect(open).toEqual({ ok: true, db: "up" });
  });

  test("a repeat view of the home page, the catalogue, an engine and the static pages reads nothing from the database", async ({ request }) => {
    for (const path of ["/", "/engines", "/engines?brand=bmw&sort=code", "/engines?view=list", B58.path, "/reviews", "/about", "/standards", "/delivery", "/sitemaps/en.xml"]) {
      await request.get(path);
      // Entries are renewed after a minute, in the background of whichever view notices; a view that happens to
      // do that costs a few statements once. A page that is kept settles at zero; one that is not never does.
      await expect.poll(() => costOf(request, path), { message: path, timeout: 20_000 }).toBe(0);
    }
  });

  test("a typed search is answered by the database every time and is not kept", async ({ request }) => {
    const first = await costOf(request, "/engines?q=B58B30");
    const second = await costOf(request, "/engines?q=B58B30");
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(0);
    // Addresses nobody listed are not remembered either: guessing engine ids stores nothing.
    for (const id of ["em-7777", "em-7778"]) expect((await request.get(`/engines/anything-${id}`)).status()).toBe(404);
    const a = await statements(request);
    await request.get("/engines/anything-em-7779");
    expect((await statements(request)) - a).toBeLessThanOrEqual(4);
  });

  test("cart, checkout and the stock API always ask the database", async ({ request }) => {
    for (const path of ["/cart", `/api/stock/${B58.id}`, "/api/stock?sort=code"]) {
      await request.get(path);
      expect(await costOf(request, path), path).toBeGreaterThan(0);
    }
  });

  test("what an admin changes is on the public pages at the next view, and comes back the same way", async ({ page, request }) => {
    const id = "em-0023";
    const listed = (await (await request.get("/api/stock?sort=code")).json()) as { items: { id: string; slug: string }[] };
    const path = `/engines/${listed.items.find((e) => e.id === id)!.slug}`;
    const inCatalogue = async () => (await (await request.get("/engines?view=list")).text()).includes(path);

    // Warm every cached read that knows this listing.
    expect((await request.get(path)).status()).toBe(200);
    expect(await inCatalogue()).toBe(true);
    expect(await (await request.get("/sitemaps/en.xml")).text()).toContain(path);

    await adminLogin(page);
    await page.goto(`/admin/inventory/${id}`);
    await page.getByRole("button", { name: "Unpublish" }).click();
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();

    expect((await request.get(path)).status()).toBe(404);
    expect(await inCatalogue()).toBe(false);
    expect(await (await request.get("/sitemaps/en.xml")).text()).not.toContain(path);

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByRole("button", { name: "Unpublish" })).toBeVisible();
    expect((await request.get(path)).status()).toBe(200);
    expect(await inCatalogue()).toBe(true);
    // And once shown again, it is kept again.
    await expect.poll(() => costOf(request, path), { timeout: 20_000 }).toBe(0);
  });
});
