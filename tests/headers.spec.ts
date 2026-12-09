import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { B58 } from "./helpers";

// The browser-enforced policy: only scripts carrying the request's nonce run, on every rendered page.

const PAGES = ["/", "/engines", B58.path, "/contact", "/cart", "/legal/privacy", "/admin/login", "/no-such-page"];

const directive = (csp: string, name: string) =>
  csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `)) ?? "";

/** Records every policy violation the browser reports on the pages this tab visits. */
async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __violations: string[] };
    w.__violations = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return () => page.evaluate(() => (window as unknown as { __violations: string[] }).__violations);
}

test.describe("Content Security Policy", () => {
  test("every page is sent one policy with a fresh nonce and no blanket allowance for inline scripts", async ({ request }) => {
    const nonces = new Set<string>();
    for (const path of [...PAGES, "/"]) {
      const res = await request.get(path);
      const sent = res.headersArray().filter((h) => h.name.toLowerCase() === "content-security-policy");
      expect(sent, path).toHaveLength(1);
      const scripts = directive(sent[0].value, "script-src");
      const nonce = scripts.match(/'nonce-([A-Za-z0-9+/=]{20,})'/)?.[1];
      expect(nonce, path).toBeTruthy();
      expect(scripts, path).toContain("'strict-dynamic'");
      expect(scripts, path).not.toContain("'unsafe-inline'");
      expect(scripts, path).not.toContain("'unsafe-eval'");
      expect(directive(sent[0].value, "style-src-elem"), path).toContain(`'nonce-${nonce}'`);
      for (const fixed of ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self' https://checkout.stripe.com"]) {
        expect(sent[0].value, path).toContain(fixed);
      }
      // The scripts the page itself needs carry the same value.
      const html = await res.text();
      expect(html, path).toContain(`nonce="${nonce}"`);
      expect(html.match(/<script(?![^>]*\bnonce=)(?![^>]*type="application\/ld\+json")[^>]*>/g) ?? [], path).toEqual([]);
      nonces.add(nonce!);
    }
    expect(nonces.size).toBe(PAGES.length + 1);
  });

  test("a client cannot choose the nonce, and responses that are not pages may load nothing", async ({ request }) => {
    const res = await request.get("/", { headers: { "x-nonce": "chosen-by-the-client", "content-security-policy": "script-src 'nonce-chosen-by-the-client'" } });
    expect(await res.text()).not.toContain("chosen-by-the-client");
    expect(res.headers()["content-security-policy"]).not.toContain("chosen-by-the-client");
    for (const path of ["/api/health", "/api/stock/summary"]) {
      expect((await request.get(path)).headers()["content-security-policy"], path).toBe("default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    }
  });

  test("the storefront runs without a single violation, and injected markup cannot run script", async ({ page }) => {
    const violations = await watchViolations(page);
    for (const path of ["/", "/engines", B58.path, "/compare", "/saved", "/contact", "/sourcing", "/cart", "/reviews"]) {
      await page.goto(path);
      await page.locator("html[data-ready]").waitFor();
      expect(await violations(), path).toEqual([]);
    }
    // What a stored value that escaped into the page would look like: markup with a script in an attribute.
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `<img src="/missing-${Date.now()}.png" onerror="window.__ran = true">`));
    await expect.poll(async () => (await violations()).some((v) => v.startsWith("script-src-attr"))).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __ran?: boolean }).__ran)).toBeUndefined();
  });

  test("the admin runs under the same policy without a violation", async ({ page }) => {
    const violations = await watchViolations(page);
    await page.goto("/admin/login");
    await page.getByLabel("Email").fill(E2E_ADMIN.email);
    await page.getByLabel("Password").fill(E2E_ADMIN.password);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/admin$/);
    for (const path of [
      "/admin",
      "/admin/inventory",
      `/admin/inventory/${B58.id}`,
      "/admin/leads",
      "/admin/orders",
      "/admin/reviews",
      "/admin/settings",
      "/admin/security",
      "/admin/team",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await violations(), path).toEqual([]);
    }
  });
});

test.describe("Security contact and files", () => {
  test("security.txt says where to report a problem and does not expire soon", async ({ request }) => {
    const res = await request.get("/.well-known/security.txt");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("text/plain; charset=utf-8");
    const fields = Object.fromEntries(
      (await res.text())
        .trim()
        .split(String.fromCharCode(10))
        .map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]),
    );
    expect(fields.Contact).toMatch(/^(mailto:\S+@\S+|https?:\/\/\S+\/contact)$/);
    expect(fields.Canonical).toMatch(/\/\.well-known\/security\.txt$/);
    const days = (new Date(fields.Expires).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(170);
    expect(days).toBeLessThan(366);
  });

  test("an uploaded photo opened on its own may load and run nothing", async ({ request }) => {
    const res = await request.get("/media/00000000-0000-4000-8000-000000000000");
    expect(res.headers()["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  });
});
