import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { mailTexts } from "@/content/mails";
import { alternates, localePath, locales, routeLocale, type Locale } from "@/i18n/config";
import { formatDate, formatDateTime, formatEur, formatKm, formatNumber } from "@/lib/format";
import { formatCents } from "@/lib/orders/pricing";
import { orderMails } from "@/lib/orders/mails";
import type { FullOrder } from "@/lib/orders/service";
import { sitemapIndexXml, sitemapPages, sitemapXml } from "@/lib/seo/sitemap";
// A plain script, shared with `npm run messages:check`.
import { flatten, placeholders, problems } from "../../scripts/messages-check.mjs";

const messages = (l: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "messages", `${l}.json`), "utf8")) as Record<string, unknown>;

describe("addresses in each language", () => {
  it("puts the language in front of storefront pages, and English has none", () => {
    expect(localePath("en", "/engines")).toBe("/engines");
    expect(localePath("sk", "/engines")).toBe("/sk/engines");
    expect(localePath("de", "/engines/b58b30b-bmw-em-0001?x=1#photos")).toBe("/de/engines/b58b30b-bmw-em-0001?x=1#photos");
    expect(localePath("cs", "/")).toBe("/cs");
    expect(localePath("cs", "/?q=1")).toBe("/cs?q=1");
    expect(localePath("sk", "/#search")).toBe("/sk#search");
    // Already in a language: left alone, so wrapping twice is harmless.
    expect(localePath("sk", "/sk/engines")).toBe("/sk/engines");
    expect(localePath("sk", "/de/engines")).toBe("/de/engines");
  });

  it("leaves alone everything that is not a storefront page", () => {
    for (const href of [
      "https://tracking.example/123",
      "mailto:sales@example.com",
      "tel:+421900123456",
      "#review",
      "//other.example/x",
      "/api/cart",
      "/admin/orders",
      "/media/0d6b3c1e-0000-4000-8000-000000000000",
      "/_next/static/chunk.js",
      "/engines/em-0001/01.jpg",
      "/cutouts/em-0001/03.webp",
      "/renders/hero.mp4",
      "/sitemap.xml",
      "/robots.txt",
      "/icon.svg",
      "",
    ]) {
      for (const l of locales) expect(localePath(l, href), `${l} ${href}`).toBe(href);
    }
  });

  it("reads the language out of an address", () => {
    expect(routeLocale("/engines")).toEqual({ locale: "en", path: "/engines" });
    expect(routeLocale("/")).toEqual({ locale: "en", path: "/" });
    expect(routeLocale("/sk")).toEqual({ locale: "sk", path: "/" });
    expect(routeLocale("/sk/")).toEqual({ locale: "sk", path: "/" });
    expect(routeLocale("/de/engines/b58b30b-bmw-em-0001")).toEqual({ locale: "de", path: "/engines/b58b30b-bmw-em-0001" });
    expect(routeLocale("/cs/orders/EM-1A2B3C4D")).toEqual({ locale: "cs", path: "/orders/EM-1A2B3C4D" });
    // English has one address per page: the prefixed spelling is sent to the plain one.
    expect(routeLocale("/en/engines")).toEqual({ locale: "en", path: "/engines", redirect: "/engines" });
    expect(routeLocale("/en")).toEqual({ locale: "en", path: "/", redirect: "/" });
  });

  it("does not treat a language in front of the admin, the API or a file as a page", () => {
    for (const p of ["/sk/admin", "/sk/admin/orders", "/de/api/health", "/cs/media/abc", "/sk/_next/static/x.js", "/de/robots.txt"])
      expect(routeLocale(p), p).toEqual({ locale: "en", path: p });
    // Not a language of the site: an ordinary (unknown) address.
    for (const p of ["/fr/engines", "/xx", "/skx/engines", "/engines/sk"]) expect(routeLocale(p), p).toEqual({ locale: "en", path: p });
  });

  it("names the same page in every language", () => {
    expect(alternates("/engines")).toEqual({ en: "/engines", sk: "/sk/engines", cs: "/cs/engines", de: "/de/engines" });
    expect(alternates("/")).toEqual({ en: "/", sk: "/sk", cs: "/cs", de: "/de" });
  });
});

describe("translated texts", () => {
  const en = messages("en");

  it("every language has every text, with the same placeholders, tags and the plural forms it needs", () => {
    for (const l of locales.filter((x) => x !== "en")) expect(problems(l, en, messages(l)), l).toEqual([]);
    expect(Object.keys(flatten(en)).length).toBeGreaterThan(700);
  });

  it("the check itself notices a missing text, a lost placeholder, a lost tag and a missing plural form", () => {
    const base = { a: "Hello {name}", b: "{count, plural, one {# engine} other {# engines}}", c: "Read the <link>policy</link>." };
    expect(problems("sk", base, { a: "Ahoj {name}", b: "{count, plural, one {# motor} few {# motory} other {# motorov}}", c: "Prečítajte si <link>zásady</link>." })).toEqual([]);
    expect(problems("sk", base, { a: "Ahoj {name}", c: "Prečítajte si <link>zásady</link>." })).toEqual(["sk: missing b"]);
    expect(problems("sk", base, { ...base, a: "Ahoj" }).join(" | ")).toContain("a refers to []");
    expect(problems("sk", base, { ...base, c: "Prečítajte si zásady." }).join(" | ")).toContain("c refers to []");
    // Slovak and Czech count 2–4 differently from 5 and more.
    expect(problems("sk", base, base)).toEqual(['sk: b has no "few" form for count']);
    expect(problems("de", base, base)).toEqual([]);
    expect(problems("de", base, { ...base, extra: "x" })).toEqual(["de: extra does not exist in English"]);
    expect(problems("de", base, { ...base, b: "{count, plural, one {# Motor} other {# Motoren}" }).join(" | ")).toContain("!malformed");
  });

  it("reads placeholders without mistaking words inside a plural branch for arguments", () => {
    expect(placeholders("{count, plural, one {Cart, # engine} other {Cart, # engines}}")).toEqual(["count", "count:plural:one,other"]);
    expect(placeholders("{count, plural, =0 {none} one {# is} other {# are}} for {name}")).toEqual(["count", "count:plural:one,other", "name"]);
    expect(placeholders("Write to <link>{email}</link>.")).toEqual(["<link>", "email"]);
  });

  it("nothing is left in English by accident: translations differ from the source except for names and codes", () => {
    const source = flatten(en) as Record<string, string>;
    const allowed =
      /^(© \{year\} EngineMarket|\{[a-z]+\}|\{n\} \/ \{total\}|„?“?\{q\}”?|IBAN|BIC|SKU|VIN|Cookies|Hybrid|Model|Diesel|Long block|Short block|Kontakt|Standards|E-mail|optional|Bank)$/i;
    for (const l of locales.filter((x) => x !== "en")) {
      const t = flatten(messages(l)) as Record<string, string>;
      const same = Object.keys(source).filter((k) => t[k] === source[k] && !allowed.test(source[k]) && /[a-z]{4,}/i.test(source[k]));
      expect(same, l).toEqual([]);
    }
  });
});

describe("numbers, money and dates", () => {
  it("are written the way each language writes them", () => {
    const nb = (s: string) => s.replace(/[  ]/g, " ");
    expect(formatEur(9840)).toBe("€9,840");
    expect(nb(formatEur(9840, "sk"))).toBe("9 840 €");
    expect(nb(formatEur(9840, "cs"))).toBe("9 840 €");
    expect(nb(formatEur(9840, "de"))).toBe("9.840 €");
    expect(formatCents(123000)).toBe("€1,230.00");
    expect(nb(formatCents(123000, "sk"))).toBe("1 230,00 €");
    expect(nb(formatCents(123000, "de"))).toBe("1.230,00 €");
    expect(formatNumber(2998)).toBe("2,998");
    expect(nb(formatKm(125000, "de"))).toBe("125.000 km");
    expect(formatDate("2026-12-09T10:00:00Z")).toBe("9 Dec 2026");
    expect(nb(formatDate("2026-12-09T10:00:00Z", "de"))).toBe("9. Dez. 2026");
    expect(nb(formatDate("2026-12-09T10:00:00Z", "sk"))).toMatch(/^9\. 12\. 2026$/);
    expect(formatDateTime("2026-12-09T10:00:00Z")).toBe("Wed 9 Dec, 11:00 CET");
    expect(nb(formatDateTime("2026-12-09T10:00:00Z", "de"))).toMatch(/^Mi\., 9\. Dez\., 11:00 MEZ$/);
    // An unknown language falls back to English rather than failing.
    expect(formatEur(9840, "xx")).toBe("€9,840");
  });
});

describe("mails in the customer's language", () => {
  const order = (locale: string, over: Partial<FullOrder> = {}): FullOrder =>
    ({
      id: "0d6b3c1e-0000-4000-8000-000000000001",
      ref: "EM-1A2B3C4D",
      locale,
      status: "awaiting_payment",
      name: "Jana Novak",
      email: "jana@example.com",
      phone: "+421900123456",
      company: null,
      vat_id: null,
      ship_country: "SK",
      payment_method: "bank_transfer",
      items: [
        {
          engine_id: "em-0001",
          sku: "EM-0001-B58B30B",
          manufacturer: "BMW",
          code: "B58B30B",
          title: "BMW B58B30B",
          unit_gross_cents: 492000,
          unit_vat_cents: 92000,
          vat_rate: 0.23,
        },
      ],
      shipping_gross_cents: 10000,
      total_gross_cents: 502000,
      refunded_total_cents: 0,
      expires_at: "2026-12-12T10:00:00.000Z",
      carrier: null,
      tracking_number: null,
      tracking_url: null,
      ...over,
    }) as unknown as FullOrder;
  const ctx = (locale: string) => ({
    link: `https://shop.example${localePath(locale as Locale, "/orders/EM-1A2B3C4D")}?t=secret`,
    bank: { holder: "EngineMarket s.r.o.", iban: "SK3112000000198742637541", bic: "TATRSKBX", bankName: "Tatra banka" },
    settings: { contact: { email: "sales@shop.example" } } as never,
  });
  const nb = (s: string) => s.replace(/[  ]/g, " ");

  it("writes the customer in their language and the team in English", () => {
    const [customer, team] = orderMails("placed", order("sk"), ctx("sk"));
    const body = nb(customer.text);
    expect(customer.subject).toBe("EngineMarket: Vaša objednávka EM-1A2B3C4D");
    expect(body).toContain("Dobrý deň, Jana Novak,");
    expect(body).toContain("Ďakujeme, Jana Novak. Vašu objednávku EM-1A2B3C4D sme prijali a motor je pre vás rezervovaný do ");
    expect(body).toContain("Spolu s DPH  5 020,00 €");
    expect(body).toContain("Zaplaťte, prosím, bankovým prevodom");
    expect(body).toContain("Majiteľ účtu: EngineMarket s.r.o.");
    expect(body).toContain("Suma: 5 020,00 €");
    expect(body).toContain("https://shop.example/sk/orders/EM-1A2B3C4D?t=secret");
    expect(body).not.toMatch(/Thank you|Total incl\. VAT|Account holder/);

    expect(team.audience).toBe("business");
    expect(team.subject).toBe("[EM-1A2B3C4D] placed: B58B30B for Jana Novak");
    expect(team.text).toContain("Total incl. VAT  €5,020.00");
    expect(team.text).not.toMatch(/Spolu s DPH|Ďakujeme/);
  });

  it("keeps the English mails exactly as they were, and has every mail in every language", () => {
    const [en] = orderMails("placed", order("en"), ctx("en"));
    expect(en.subject).toBe("EngineMarket: Your order EM-1A2B3C4D");
    expect(en.text).toContain("Hello Jana Novak,");
    expect(en.text).toContain("Thank you, Jana Novak. We have your order EM-1A2B3C4D and the engine is held for you until Sat 12 Dec, 11:00 CET.");
    expect(en.text).toContain("  Total incl. VAT  €5,020.00");
    expect(en.text).toContain("Please pay by bank transfer, quoting the reference exactly:");

    const kinds = ["placed", "confirmed", "paid", "shipped", "delivered", "cancelled", "expired", "refunded"] as const;
    const seen = new Map<string, string>();
    for (const l of locales) {
      for (const k of kinds) {
        const [m] = orderMails(k, order(l, { status: k === "placed" ? "awaiting_payment" : "paid", carrier: "DPD", tracking_number: "0123" }), ctx(l));
        expect(m.subject.length, `${l} ${k}`).toBeGreaterThan(20);
        expect(m.text, `${l} ${k}`).toContain("EM-1A2B3C4D");
        expect(m.text, `${l} ${k}`).not.toMatch(/undefined|\[object|NaN/);
        const other = seen.get(k);
        if (l !== "en") expect(m.subject, `${l} ${k}`).not.toBe(other);
        if (l === "en") seen.set(k, m.subject);
      }
    }
    // An unknown language on an old row is written to in English.
    expect(orderMails("paid", order("xx"), ctx("en"))[0].subject).toBe("EngineMarket: Payment received for EM-1A2B3C4D");
  });

  it("has an enquiry confirmation in every language", () => {
    for (const l of locales) {
      const t = mailTexts[l];
      expect(t.leadSubject(t.leadKinds.quote, "Q-1A2B3C4D")).toContain("Q-1A2B3C4D");
      expect(t.leadThanks(t.leadTopics.fitment, "BMW B58B30B", "Q-1A2B3C4D")).toContain("BMW B58B30B");
      expect(t.leadThanks(t.leadKinds.contact, null, "Q-1A2B3C4D")).not.toMatch(/null|undefined/);
      expect(t.leadHold("12. 12.", "R-1")).toContain("R-1");
    }
    expect(mailTexts.de.leadSubject(mailTexts.de.leadKinds.quote, "Q-1")).toBe("wir haben Ihre Anfrage erhalten: Angebotsanfrage (Q-1)");
  });
});

describe("sitemaps", () => {
  const pages = sitemapPages(
    [{ slug: "b58b30b-bmw-em-0001", updatedAt: "2026-12-01T08:00:00.000Z", photo: "/engines/em-0001/01.jpg" }],
    ["terms", "privacy"],
    new Date("2026-12-09T00:00:00Z"),
  );

  it("lists every page once per language, each naming its counterparts", () => {
    const sk = sitemapXml("sk", "https://shop.example", pages);
    expect(sk).toContain("<loc>https://shop.example/sk/engines/b58b30b-bmw-em-0001</loc>");
    expect(sk).toContain("<lastmod>2026-12-01T08:00:00.000Z</lastmod>");
    expect(sk).toContain('<xhtml:link rel="alternate" hreflang="en" href="https://shop.example/engines/b58b30b-bmw-em-0001"/>');
    expect(sk).toContain('<xhtml:link rel="alternate" hreflang="de" href="https://shop.example/de/engines/b58b30b-bmw-em-0001"/>');
    expect(sk).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://shop.example/engines/b58b30b-bmw-em-0001"/>');
    expect(sk).toContain("<image:loc>https://shop.example/engines/em-0001/01.jpg</image:loc>");
    expect(sk).toContain("<loc>https://shop.example/sk</loc>");
    expect(sk).toContain("<loc>https://shop.example/sk/legal/terms</loc>");
    expect(sk.match(/<url>/g)).toHaveLength(pages.length);
    expect(sitemapXml("en", "https://shop.example", pages)).toContain("<loc>https://shop.example/engines</loc>");
    // Nothing private or without a language.
    expect(sk).not.toMatch(/\/(admin|api|orders|cart|checkout|saved|compare)\b/);
  });

  it("escapes what it is given, and the index lists one sitemap per language", () => {
    const odd = sitemapXml("en", "https://shop.example", [{ path: "/engines/a&b<c>", lastModified: "2026-12-09T00:00:00.000Z", changeFrequency: "weekly", priority: 0.5 }]);
    expect(odd).toContain("<loc>https://shop.example/engines/a&amp;b&lt;c&gt;</loc>");
    const index = sitemapIndexXml("https://shop.example", new Date("2026-12-09T00:00:00Z"));
    for (const l of locales) expect(index).toContain(`<loc>https://shop.example/sitemaps/${l}.xml</loc>`);
    expect(index.match(/<sitemap>/g)).toHaveLength(locales.length);
  });
});
