import { describe, expect, it } from "vitest";
import { analyticsConfig, analyticsOrigin, consentValue, eventRequest, publicPath, publicReferrer, readConsent, searchTerm, type PageContext } from "@/lib/analytics/core";
import { buildCsp } from "@/lib/csp";
import { checkConfig } from "@/lib/env";

const page = (over: Partial<PageContext> = {}): PageContext => ({
  origin: "https://shop.example",
  pathname: "/engines/b58b30b-bmw-em-0001",
  referrer: "https://www.google.com/search?q=b58+engine",
  title: "BMW B58B30B · Engine assembly · EngineMarket",
  language: "sk-SK",
  screen: "1440x900",
  ...over,
});

describe("statistics settings", () => {
  it("are off unless provider, host and site are all usable", () => {
    expect(analyticsConfig({})).toBeNull();
    expect(analyticsConfig({ ANALYTICS_PROVIDER: "plausible", ANALYTICS_HOST: "https://plausible.io" })).toBeNull();
    expect(analyticsConfig({ ANALYTICS_PROVIDER: "plausible", ANALYTICS_SITE: "shop.example" })).toBeNull();
    expect(analyticsConfig({ ANALYTICS_PROVIDER: "google", ANALYTICS_HOST: "https://x.example", ANALYTICS_SITE: "s" })).toBeNull();
    expect(analyticsConfig({ ANALYTICS_PROVIDER: "plausible", ANALYTICS_HOST: "javascript:alert(1)", ANALYTICS_SITE: "s" })).toBeNull();
    expect(analyticsOrigin({})).toBeNull();
  });

  it("point at each provider's documented endpoint", () => {
    expect(analyticsConfig({ ANALYTICS_PROVIDER: "Plausible", ANALYTICS_HOST: "https://plausible.io/some/path", ANALYTICS_SITE: " shop.example " })).toEqual({
      provider: "plausible",
      endpoint: "https://plausible.io/api/event",
      site: "shop.example",
    });
    const umami = { ANALYTICS_PROVIDER: "umami", ANALYTICS_HOST: "https://stats.shop.example", ANALYTICS_SITE: "0d6b3c1e-0000-4000-8000-000000000000" };
    expect(analyticsConfig(umami)!.endpoint).toBe("https://stats.shop.example/api/send");
    expect(analyticsOrigin(umami)).toBe("https://stats.shop.example");
  });

  it("are checked when the server starts", () => {
    const base = {
      APP_ENV: "production",
      NEXT_PUBLIC_SITE_URL: "https://shop.example",
      SESSION_SECRET: "x".repeat(40),
      DATABASE_URL: "postgres://u:p@db.example.com/app?sslmode=verify-full",
    };
    expect(checkConfig({ ...base, ANALYTICS_PROVIDER: "plausible", ANALYTICS_HOST: "https://plausible.io", ANALYTICS_SITE: "shop.example" }).errors).toEqual([]);
    const partial = checkConfig({ ...base, ANALYTICS_PROVIDER: "umami" }).errors.join(" ");
    expect(partial).toContain("ANALYTICS_HOST");
    expect(partial).toContain("ANALYTICS_SITE");
    expect(checkConfig({ ...base, ANALYTICS_PROVIDER: "matomo" }).errors.join(" ")).toContain("ANALYTICS_PROVIDER");
    expect(checkConfig({ ...base, ANALYTICS_PROVIDER: "umami", ANALYTICS_HOST: "http://stats.internal", ANALYTICS_SITE: "x" }).errors.join(" ")).toContain(
      "ANALYTICS_HOST must be an https address",
    );
  });

  it("open the page policy to that one origin and nothing else", () => {
    const off = buildCsp("N", { dev: false, https: true });
    const on = buildCsp("N", { dev: false, https: true, connect: ["https://plausible.io"] });
    expect(off).toContain("connect-src 'self';");
    expect(on).toContain("connect-src 'self' https://plausible.io;");
    // Only that directive differs: no provider script is allowed to run.
    expect(on.replace(" https://plausible.io", "")).toBe(off);
  });
});

describe("what is sent", () => {
  const plausible = { provider: "plausible" as const, endpoint: "https://plausible.io/api/event", site: "shop.example" };
  const umami = { provider: "umami" as const, endpoint: "https://stats.shop.example/api/send", site: "site-id" };

  it("Plausible: name, address without query, domain, the referring site, plain properties", () => {
    const r = eventRequest(plausible, "Search", { term: "B58B30B", results: 3 }, page({ pathname: "/engines" }));
    expect(r.url).toBe("https://plausible.io/api/event");
    expect(r.contentType).toBe("text/plain");
    expect(JSON.parse(r.body)).toEqual({
      name: "Search",
      url: "https://shop.example/engines",
      domain: "shop.example",
      referrer: "https://www.google.com/search",
      props: { term: "B58B30B", results: 3 },
    });
    expect(JSON.parse(eventRequest(plausible, "pageview", {}, page({ referrer: "" })).body)).toEqual({
      name: "pageview",
      url: "https://shop.example/engines/b58b30b-bmw-em-0001",
      domain: "shop.example",
    });
  });

  it("Umami: the payload its endpoint documents; a page view is an event without a name", () => {
    const view = JSON.parse(eventRequest(umami, "pageview", {}, page()).body);
    expect(view).toEqual({
      type: "event",
      payload: {
        website: "site-id",
        hostname: "shop.example",
        url: "/engines/b58b30b-bmw-em-0001",
        title: "BMW B58B30B · Engine assembly · EngineMarket",
        referrer: "https://www.google.com/search",
        language: "sk-SK",
        screen: "1440x900",
      },
    });
    const sent = eventRequest(umami, "Enquiry sent", { kind: "quote" }, page({ pathname: "/contact" }));
    expect(sent.contentType).toBe("application/json");
    expect(JSON.parse(sent.body).payload).toMatchObject({ name: "Enquiry sent", data: { kind: "quote" }, url: "/contact" });
  });

  it("never carries an order reference, a payment session, a query string or our own pages as referrer", () => {
    expect(publicPath("/orders/EM-1A2B3C4D")).toBe("/orders/[order]");
    expect(publicPath("/orders/EM-1A2B3C4D/action")).toBe("/orders/[order]");
    expect(publicPath("/pay/sandbox/sbx_0123456789abcdef")).toBe("/pay/sandbox/[session]");
    expect(publicPath("/engines/b58b30b-bmw-em-0001")).toBe("/engines/b58b30b-bmw-em-0001");
    expect(publicPath("")).toBe("/");
    for (const c of [plausible, umami]) {
      const body = eventRequest(c, "pageview", {}, page({ pathname: "/orders/EM-1A2B3C4D", referrer: "https://shop.example/checkout?email=jana@example.com" })).body;
      expect(body).not.toContain("EM-1A2B3C4D");
      expect(body).not.toContain("jana");
      expect(body).not.toContain("checkout");
    }
    expect(publicReferrer("https://shop.example/engines?q=1", "https://shop.example")).toBe("");
    expect(publicReferrer("https://news.example/article?utm=1#top", "https://shop.example")).toBe("https://news.example/article");
    expect(publicReferrer("not a url", "https://shop.example")).toBe("");
  });

  it("limits properties in number and length", () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, "v".repeat(500)]));
    const props = JSON.parse(eventRequest(plausible, "Search", many, page()).body).props as Record<string, string>;
    expect(Object.keys(props)).toHaveLength(12);
    expect(props.k0).toHaveLength(80);
  });
});

describe("search terms", () => {
  it("keeps engine codes and car names", () => {
    expect(searchTerm("b58b30b")).toBe("B58B30B");
    expect(searchTerm("  139.580 ")).toBe("139.580");
    expect(searchTerm("c 43")).toBe("C 43");
    expect(searchTerm("M340i xDrive")).toBe("M340I XDRIVE");
    expect(searchTerm("Škoda Octavia")).toBe("ŠKODA OCTAVIA");
    expect(searchTerm("")).toBe("");
  });

  it('records anything that could identify a person only as "other"', () => {
    expect(searchTerm("WBAJA51070B123456")).toBe("other"); // a VIN
    expect(searchTerm("wba ja51 070b 123456")).toBe("other");
    expect(searchTerm("jana@example.com")).toBe("other");
    expect(searchTerm("+421 900 123 456")).toBe("other");
    expect(searchTerm("0900123456")).toBe("other");
    expect(searchTerm("I need an engine for my car please")).toBe("other");
    expect(searchTerm("<script>alert(1)</script>")).toBe("other");
  });
});

describe("the visitor's choice", () => {
  it("is remembered for a year, then asked again; anything unreadable counts as not asked", () => {
    const now = Date.UTC(2026, 11, 9);
    expect(readConsent(consentValue("granted", now), now)).toBe("granted");
    expect(readConsent(consentValue("denied", now), now + 364 * 86_400_000)).toBe("denied");
    expect(readConsent(consentValue("granted", now), now + 366 * 86_400_000)).toBeNull();
    for (const junk of [null, "", "yes", "granted", "granted:abc", "allowed:1765238400000", "granted:1"]) expect(readConsent(junk, now)).toBeNull();
  });
});
