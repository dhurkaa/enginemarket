import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { B58, SAME_ORIGIN, actLikeAPerson, expectNoSidewaysScroll, freshIp, whenInteractive } from "./helpers";

// The storefront in Slovak, Czech and German next to English: one address per page and language, links that
// stay in the language, search engines told which pages belong together, and what is English only said so.

const LOCALES = ["sk", "cs", "de"] as const;
const PAGES = [
  "/",
  "/engines",
  B58.path,
  "/contact",
  "/sourcing",
  "/workshops",
  "/standards",
  "/delivery",
  "/about",
  "/reviews",
  "/cart",
  "/saved",
  "/compare",
  "/legal/terms",
  "/no-such-page",
];
/** Addresses that exist once, in no language. */
const UNLOCALISED = /^\/(api|admin|media|_next|cutouts|brand|renders)\/|\.[a-z0-9]{2,5}$/i;

const H1: Record<string, Record<string, string>> = {
  "/engines": { en: "Engine inventory", sk: "Ponuka motorov", cs: "Nabídka motorů", de: "Motorenbestand" },
  "/contact": { en: "Contact us", sk: "Kontaktujte nás", cs: "Kontaktujte nás", de: "Kontakt" },
  "/delivery": { en: "Delivery across Europe", sk: "Doprava po celej Európe", cs: "Doprava po celé Evropě", de: "Lieferung in ganz Europa" },
};

async function adminLogin(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.describe("Languages", () => {
  test("each language has its own address, and the page says which language it is in", async ({ page }) => {
    for (const [path, titles] of Object.entries(H1)) {
      for (const [locale, h1] of Object.entries(titles)) {
        const url = locale === "en" ? path : `/${locale}${path}`;
        const res = await page.goto(url);
        expect(res!.status(), url).toBe(200);
        await expect(page.locator("html"), url).toHaveAttribute("lang", locale);
        await expect(page.getByRole("heading", { level: 1 }), url).toHaveText(h1);
      }
    }
    // English has one address per page: the prefixed spelling leads to the plain one, query string kept.
    const res = await page.request.get("/en/engines?sort=code", { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    expect(res.headers().location).toMatch(/\/engines\?sort=code$/);
    // A language in front of something that has no language is not a page.
    for (const path of ["/sk/admin/login", "/de/api/health", "/fr/engines"]) expect((await page.request.get(path)).status(), path).toBe(404);
    // The admin stays English, whatever the visitor's last page was.
    await page.goto("/admin/login");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("structured data names addresses in the page's language", async ({ page }) => {
    for (const locale of LOCALES) {
      const wrong: string[] = [];
      for (const path of ["/engines", B58.path]) {
        const url = `/${locale}${path}`;
        await page.goto(url);
        const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
        const addresses = blocks.flatMap((block) => [...block.matchAll(/"(?:item|url)":"https?:\/\/[^"/]+(\/[^"]*)"/g)].map((m) => m[1]));
        expect(addresses.length, url).toBeGreaterThan(2);
        for (const address of addresses) if (!UNLOCALISED.test(address.split(/[?#]/)[0]) && !address.startsWith(`/${locale}`)) wrong.push(`${url} -> ${address}`);
      }
      expect(wrong, locale).toEqual([]);
    }
  });

  test("links outside the language switcher never leave the language, on every page", async ({ page }) => {
    for (const locale of LOCALES) {
      for (const path of PAGES) {
        const url = `/${locale}${path === "/" ? "" : path}`;
        await page.goto(url);
        const leaving = await page.evaluate(
          ({ l, skip }) =>
            [...document.querySelectorAll("a[href^='/'], form[action^='/']")]
              .filter((el) => !el.closest(".lang-switch"))
              .map((el) => el.getAttribute("href") ?? el.getAttribute("action")!)
              .filter((h) => !new RegExp(skip, "i").test(h.split(/[?#]/)[0]) && !new RegExp(`^/${l}(/|$|\\?|#)`).test(h)),
          { l: locale, skip: UNLOCALISED.source },
        );
        expect(leaving, url).toEqual([]);
      }
    }
  });

  test("the language switcher offers the same page in each language", async ({ page }) => {
    await page.goto("/engines?sort=code");
    const switcher = page.getByRole("navigation", { name: "Language" });
    await expect(switcher.getByRole("link")).toHaveText(["English", "Slovenčina", "Čeština", "Deutsch"]);
    await expect(switcher.getByRole("link", { name: "English" })).toHaveAttribute("aria-current", "true");
    await expect(switcher.getByRole("link", { name: "Deutsch" })).toHaveAttribute("lang", "de");
    await switcher.getByRole("link", { name: "Slovenčina" }).click();
    await expect(page).toHaveURL(/\/sk\/engines$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ponuka motorov");
    // In Slovak the switcher has a Slovak name and marks Slovak; an engine page leads to the same engine.
    await page.goto(`/sk${B58.path}`);
    const sk = page.getByRole("navigation", { name: "Jazyk" });
    await expect(sk.getByRole("link", { name: "Slovenčina" })).toHaveAttribute("aria-current", "true");
    await sk.getByRole("link", { name: "Deutsch" }).click();
    await expect(page).toHaveURL(new RegExp(`/de${B58.path}$`));
    await expect(page.locator(".pdp__actions").getByRole("link", { name: "Angebot anfragen" })).toBeVisible();
  });

  test("search engines are told each page's own address and its counterparts", async ({ page, request }) => {
    for (const [url, path] of [
      ["/sk/engines", "/engines"],
      [`/de${B58.path}`, B58.path],
      ["/cs", "/"],
      ["/about", "/about"],
    ]) {
      await page.goto(url);
      const origin = await page
        .locator('link[rel="canonical"]')
        .getAttribute("href")
        .then((h) => new URL(h!).origin);
      await expect(page.locator('link[rel="canonical"]'), url).toHaveAttribute("href", `${origin}${url}`);
      const alt = Object.fromEntries(
        await page.locator('link[rel="alternate"][hreflang]').evaluateAll((els) => els.map((e) => [e.getAttribute("hreflang"), new URL(e.getAttribute("href")!).pathname])),
      );
      const root = path === "/";
      expect(alt, url).toEqual({ en: path, sk: root ? "/sk" : `/sk${path}`, cs: root ? "/cs" : `/cs${path}`, de: root ? "/de" : `/de${path}`, "x-default": path });
    }
    await page.goto("/de/engines");
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "de_DE");

    // One sitemap per language, listed in an index that robots.txt points to.
    const index = await (await request.get("/sitemap.xml")).text();
    for (const l of ["en", ...LOCALES]) expect(index).toContain(`/sitemaps/${l}.xml</loc>`);
    expect(await (await request.get("/robots.txt")).text()).toMatch(/Sitemap: \S+\/sitemap\.xml/);
    const sk = await request.get("/sitemaps/sk.xml");
    expect(sk.headers()["content-type"]).toBe("application/xml; charset=utf-8");
    const xml = await sk.text();
    expect(xml).toContain(`/sk${B58.path}</loc>`);
    expect(xml).toContain(`hreflang="de" href="`);
    expect(xml).toMatch(new RegExp(`hreflang="x-default" href="[^"]+${B58.path}"`));
    expect(xml).not.toMatch(/<loc>[^<]*\/(admin|api|orders|cart)\b/);
    const en = await (await request.get("/sitemaps/en.xml")).text();
    expect(en).toContain(`${B58.path}</loc>`);
    expect(en).not.toContain("/en/");
    expect((await request.get("/sitemaps/fr.xml")).status()).toBe(404);
  });

  test("what exists only in English says so, and is marked as English", async ({ page }) => {
    await page.goto("/sk/legal/terms");
    await expect(page.getByTestId("english-only")).toContainText("len v angličtine");
    await expect(page.getByTestId("english-only")).toHaveAttribute("lang", "sk");
    await expect(page.locator("article")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveAttribute("lang", "en");
    // The page around it is Slovak.
    await expect(page.getByRole("navigation", { name: "Hlavná navigácia" }).getByRole("link", { name: "Motory" })).toBeVisible();

    await page.goto(`/de${B58.path}`);
    await expect(page.locator(".about-engine").getByTestId("english-only")).toContainText("nur auf Englisch");
    await expect(page.locator(".about-engine__grid")).toHaveAttribute("lang", "en");

    // In English there is nothing to say.
    await page.goto("/legal/terms");
    await expect(page.getByTestId("english-only")).toHaveCount(0);
    await page.goto(B58.path);
    await expect(page.getByTestId("english-only")).toHaveCount(0);
  });

  test("numbers and prices are written the way the language writes them", async ({ page }) => {
    await page.goto(`/de${B58.path}`);
    expect(await page.locator("main").innerText()).toMatch(/2\.998\s*cm³/);
    await page.goto(`/sk${B58.path}`);
    expect((await page.locator("main").innerText()).replace(/[  ]/g, " ")).toMatch(/2 998\s*cm³/);
    await page.goto(B58.path);
    expect(await page.locator("main").innerText()).toMatch(/2,998\s*cm³/);
  });

  test("an enquiry sent from the Slovak site is answered in Slovak, with links into the Slovak site", async ({ page, browser }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": freshIp() });
    const email = `jana.sk.${Date.now()}@garage.example`;
    await page.goto(`/sk/contact?type=quote&engine=${B58.id}`);
    const opened = await whenInteractive(page);
    const form = page.getByTestId("lead-form-contact");
    await form.getByLabel("Vaše meno").fill("Jana Nováková");
    await form.getByLabel("E-mailová adresa").fill(email);
    await form.getByLabel("Vaša správa").fill("Potrebujem motor s dopravou do Košíc.");
    // An empty send shows the errors in Slovak.
    await form.getByRole("button", { name: "Odoslať požiadavku" }).click();
    await expect(form.getByText("Potvrďte, prosím, súhlas")).toBeVisible();
    await form.getByRole("checkbox", { name: /Súhlasím/ }).check();
    await actLikeAPerson(opened);
    await form.getByRole("button", { name: "Odoslať požiadavku" }).click();
    await expect(page.getByTestId("lead-sent")).toContainText("Vašu požiadavku máme.");
    await expect(page).toHaveURL(/\/sk\/contact/);

    const admin = await (await browser.newContext()).newPage();
    await adminLogin(admin);
    const file = await (await admin.request.get(`/admin/privacy/export?email=${encodeURIComponent(email)}`)).json();
    expect(file.enquiries[0]).toMatchObject({ name: "Jana Nováková", message: "Potrebujem motor s dopravou do Košíc." });
    expect(file.mailsSent).toHaveLength(1);
    expect(file.mailsSent[0].subject).toMatch(/^EngineMarket: prijali sme vašu požiadavku: Žiadosť o cenovú ponuku \(Q-[0-9A-F]{8}\)$/);
    expect(file.mailsSent[0].body).toContain("Dobrý deň, Jana Nováková,");
    expect(file.mailsSent[0].body).toContain("Odpovie vám člen nášho tímu e-mailom.");
    expect(file.mailsSent[0].body).not.toMatch(/Thank you|A member of our team/);
    // The team reads it in English, in the admin, which has no language prefix.
    await admin.goto("/admin/leads?status=new");
    await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(admin.locator("html")).toHaveAttribute("lang", "en");
    await admin.context().close();
  });

  test("an API form that is told a language it does not know is refused, not guessed", async ({ request }) => {
    const res = await request.post("/api/leads", {
      headers: { ...SAME_ORIGIN, "x-forwarded-for": freshIp() },
      data: {
        kind: "contact",
        topic: "general",
        name: "Jana",
        email: "jana@garage.example",
        phone: "",
        message: "Hello there",
        consent: true,
        website: "",
        startedAt: Date.now() - 60_000,
        locale: "xx",
      },
    });
    expect(res.status()).toBe(422);
    expect(await res.json()).toEqual({ errors: { locale: expect.any(String) } });
  });

  test("no page scrolls sideways in any language, on a phone or a narrow laptop", async ({ browser }) => {
    for (const size of [
      { width: 390, height: 844 },
      { width: 1160, height: 800 },
      { width: 1260, height: 800 },
    ]) {
      const context = await browser.newContext({ viewport: size });
      const page = await context.newPage();
      for (const locale of LOCALES) {
        for (const path of ["", "/engines", B58.path, "/contact", "/workshops"]) {
          await page.goto(`/${locale}${path}`);
          await expectNoSidewaysScroll(page);
          // Navigation labels never wrap onto a second line.
          const lines = await page
            .locator(".nav a")
            .evaluateAll((els) => new Set(els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().top))).size);
          expect(lines, `${size.width}px /${locale}${path}`).toBeLessThanOrEqual(1);
        }
      }
      await context.close();
    }
  });
});
