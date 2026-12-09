import { describe, expect, it } from "vitest";
import { appEnv, checkConfig, mfaRequired, sandboxAllowed, sessionSecret, stripeAllowed, trustedProxyHops } from "@/lib/env";
import { clientIpFrom, readFields, readLimited, safeDecode } from "@/lib/net";
import { redact } from "@/lib/log";
import { can, PERMISSIONS, ROLE_PERMISSIONS, ROLES } from "@/lib/permissions";
import { base32Decode, base32Encode, hashRecoveryCode, newRecoveryCodes, otpauthUri, totpAt, verifyTotp } from "@/lib/totp";

const strong = "x".repeat(40);
const prod = { NODE_ENV: "production", SESSION_SECRET: strong, NEXT_PUBLIC_SITE_URL: "https://enginemarket.eu", DATABASE_URL: "postgres://db" };

describe("configuration (audit 11, 12)", () => {
  it("treats next start without APP_ENV as production", () => {
    expect(appEnv({ NODE_ENV: "production" })).toBe("production");
    expect(appEnv({ NODE_ENV: "production", APP_ENV: "test" })).toBe("test");
    expect(appEnv({ NODE_ENV: "development" })).toBe("development");
  });

  it("never falls back to a built-in secret where real data lives", () => {
    expect(() => sessionSecret({ NODE_ENV: "production" })).toThrow(/SESSION_SECRET/);
    expect(() => sessionSecret({ APP_ENV: "staging", SESSION_SECRET: "short" })).toThrow();
    expect(() => sessionSecret({ NODE_ENV: "production", SESSION_SECRET: "engine-market-dev-secret" })).toThrow();
    expect(sessionSecret({ NODE_ENV: "production", SESSION_SECRET: strong })).toBe(strong);
    expect(sessionSecret({ NODE_ENV: "development" })).toBe("engine-market-dev-secret");
  });

  it("refuses the payment sandbox in production", () => {
    expect(sandboxAllowed({ NODE_ENV: "production", PAYMENTS_SANDBOX: "true" })).toBe(false);
    expect(sandboxAllowed({ APP_ENV: "test", NODE_ENV: "production", PAYMENTS_SANDBOX: "true" })).toBe(true);
    expect(checkConfig({ ...prod, PAYMENTS_SANDBOX: "true" }).errors.join(" ")).toMatch(/PAYMENTS_SANDBOX/);
  });

  it("keeps live Stripe keys off until live payments are switched on deliberately", () => {
    const live = { ...prod, STRIPE_SECRET_KEY: "sk_live_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc" };
    expect(stripeAllowed(live)).toBe(false);
    expect(checkConfig(live).errors.join(" ")).toMatch(/PAYMENTS_LIVE/);
    expect(stripeAllowed({ ...live, PAYMENTS_LIVE: "true" })).toBe(true);
    expect(checkConfig({ ...live, PAYMENTS_LIVE: "true" }).errors).toEqual([]);
    expect(stripeAllowed({ STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc" })).toBe(true);
  });

  it("reports every unsafe production setting", () => {
    const r = checkConfig({ NODE_ENV: "production", STRIPE_SECRET_KEY: "sk_test_x" });
    expect(r.errors.join("\n")).toMatch(/SESSION_SECRET/);
    expect(r.errors.join("\n")).toMatch(/NEXT_PUBLIC_SITE_URL/);
    expect(r.errors.join("\n")).toMatch(/DATABASE_URL/);
    expect(r.errors.join("\n")).toMatch(/STRIPE_WEBHOOK_SECRET/);
    expect(checkConfig({ ...prod, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }).errors.length).toBe(1);
    expect(checkConfig(prod).errors).toEqual([]);
    expect(checkConfig({ NODE_ENV: "development" }).errors).toEqual([]);
  });

  it("checks the shape of each variable and names the one that is wrong", () => {
    const bad = checkConfig({
      NODE_ENV: "development",
      NEXT_PUBLIC_SITE_URL: "enginemarket.eu",
      DATABASE_URL: "mysql://db",
      DATABASE_POOL_MAX: "many",
      TRUSTED_PROXY_HOPS: "9",
      PAYMENTS_SANDBOX: "yes",
      STRIPE_SECRET_KEY: "pk_test_123",
      STRIPE_WEBHOOK_SECRET: "secret",
      MAIL_TO: "sales",
      JOBS_SECRET: "short",
      APP_ENV: "prod",
    }).errors.join(" | ");
    for (const name of [
      "NEXT_PUBLIC_SITE_URL",
      "DATABASE_URL",
      "DATABASE_POOL_MAX",
      "TRUSTED_PROXY_HOPS",
      "PAYMENTS_SANDBOX",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "MAIL_TO",
      "JOBS_SECRET",
      "APP_ENV",
    ]) {
      expect(bad, name).toContain(name);
    }
  });

  it("treats a blank value as not set, as .env.example leaves them", () => {
    expect(checkConfig({ NODE_ENV: "development", SESSION_SECRET: "", DATABASE_URL: " ", PAYMENTS_SANDBOX: "", STRIPE_SECRET_KEY: "", TRUSTED_PROXY_HOPS: "" }).errors).toEqual([]);
    expect(checkConfig({ ...prod, STRIPE_SECRET_KEY: "", PAYMENTS_SANDBOX: "" }).errors).toEqual([]);
  });

  it("accepts a complete production configuration", () => {
    const full = {
      ...prod,
      DATABASE_URL: "postgresql://em:pw@db.internal:5432/enginemarket?sslmode=require",
      DATABASE_POOL_MAX: "10",
      TRUSTED_PROXY_HOPS: "2",
      STRIPE_SECRET_KEY: "sk_live_abc123",
      STRIPE_WEBHOOK_SECRET: "whsec_abc123",
      PAYMENTS_LIVE: "true",
      MAIL_TO: "sales@enginemarket.eu",
      RESEND_API_KEY: "re_x",
      JOBS_SECRET: "j".repeat(32),
      ERROR_WEBHOOK_URL: "https://alerts.example/hook",
    };
    expect(checkConfig(full)).toMatchObject({ env: "production", errors: [], warnings: [] });
  });

  it("requires two-factor sign-in in production unless switched off", () => {
    expect(mfaRequired({ NODE_ENV: "production" })).toBe(true);
    expect(mfaRequired({ NODE_ENV: "production", ADMIN_MFA_REQUIRED: "false" })).toBe(false);
    expect(mfaRequired({ NODE_ENV: "development" })).toBe(false);
  });
});

describe("client address behind proxies (audit 14, 15)", () => {
  const h = (xff: string, real?: string) => new Headers({ "x-forwarded-for": xff, ...(real ? { "x-real-ip": real } : {}) });

  it("takes the address our own proxy appended, not one the client wrote", () => {
    // The client sends a forged first entry; our single proxy appends the real peer.
    expect(clientIpFrom(h("1.1.1.1, 203.0.113.9"), 1)).toBe("203.0.113.9");
    expect(clientIpFrom(h("1.1.1.1, 203.0.113.9, 10.0.0.2"), 2)).toBe("203.0.113.9");
  });

  it("changing the forged part does not change the rate-limit key", () => {
    expect(clientIpFrom(h("9.9.9.9, 203.0.113.9"), 1)).toBe(clientIpFrom(h("8.8.8.8, 203.0.113.9"), 1));
  });

  it("refuses garbage and falls back to X-Real-IP", () => {
    expect(clientIpFrom(h("not-an-ip"), 1)).toBe("unknown");
    expect(clientIpFrom(new Headers({ "x-real-ip": "198.51.100.4" }), 1)).toBe("198.51.100.4");
    expect(clientIpFrom(h("[2001:db8::1]:443"), 1)).toBe("2001:db8::1");
    expect(clientIpFrom(h("203.0.113.9:5555"), 1)).toBe("203.0.113.9");
    expect(clientIpFrom(h("203.0.113.9"), 0)).toBe("unknown");
  });

  it("reads the hop count safely", () => {
    expect(trustedProxyHops({})).toBe(1);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "2" })).toBe(2);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "-1" })).toBe(1);
  });
});

describe("request bodies and cookies (audit 13, 16)", () => {
  const stream = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const x of chunks) c.enqueue(new TextEncoder().encode(x));
        c.close();
      },
    });

  it("stops reading a body without Content-Length once it is too large", async () => {
    const req = new Request("http://x/api", { method: "POST", body: stream(["a".repeat(600), "b".repeat(600)]), duplex: "half" } as RequestInit);
    expect(await readLimited(req, 1000)).toBeNull();
  });

  it("refuses a body whose announced length is too large without reading it", async () => {
    const req = new Request("http://x/api", { method: "POST", body: "{}", headers: { "content-length": "999999" } });
    expect(await readLimited(req, 1000)).toBeNull();
  });

  it("parses JSON, forms and multipart within the limit", async () => {
    const json = new Request("http://x", { method: "POST", body: JSON.stringify({ a: 1 }), headers: { "content-type": "application/json" } });
    expect(await readFields(json)).toEqual({ a: 1 });
    const form = new Request("http://x", { method: "POST", body: "a=1&b=two", headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(await readFields(form)).toEqual({ a: "1", b: "two" });
    const fd = new FormData();
    fd.set("t", "token");
    const multi = new Request("http://x", { method: "POST", body: fd });
    expect(await readFields(multi)).toEqual({ t: "token" });
    const arr = new Request("http://x", { method: "POST", body: "[1]", headers: { "content-type": "application/json" } });
    await expect(readFields(arr)).rejects.toThrow();
  });

  it("never throws on a malformed percent-escape", () => {
    expect(safeDecode("%E0%A4%A")).toBe("");
    expect(safeDecode("em-0001%2Cem-0002")).toBe("em-0001,em-0002");
  });
});

describe("log redaction (audit 22)", () => {
  it("masks personal data and secrets", () => {
    const line = redact(
      "mail to jana.novak@example.sk with link https://x.eu/orders/EM-1A2B3C4D?t=abcdefghijklmnopqrstuvwx IBAN SK31 1200 0000 1987 4263 7541 key sk_live_abcdefgh Bearer xyz.123 password=hunter2",
    );
    expect(line).not.toMatch(/jana|abcdefghijklmnop|1987|sk_live_abcdefgh|xyz\.123|hunter2/);
    expect(line).toContain("EM-1A2B3C4D");
    expect(line).toContain("[email]");
    expect(line).toContain("[iban]");
  });
});

describe("roles (audit 10, 28)", () => {
  it("only owners may change where customers pay, or the team", () => {
    for (const r of ROLES) {
      expect(can(r, "settings.bank")).toBe(r === "owner");
      expect(can(r, "users.manage")).toBe(r === "owner");
    }
  });

  it("separates duties", () => {
    expect(can("warehouse", "payments.refund")).toBe(false);
    expect(can("warehouse", "orders.fulfil")).toBe(true);
    expect(can("sales", "payments.refund")).toBe(false);
    expect(can("finance", "payments.refund")).toBe(true);
    expect(can("finance", "inventory.write")).toBe(false);
    expect(can("staff", "settings.read")).toBe(false);
    expect(can("admin", "inventory.publish")).toBe(true);
  });

  it("refuses unknown roles and lists only known permissions", () => {
    expect(can("superuser", "orders.read")).toBe(false);
    expect(can(null, "orders.read")).toBe(false);
    for (const r of ROLES) for (const p of ROLE_PERMISSIONS[r]) expect(PERMISSIONS).toContain(p);
  });
});

describe("two-factor codes (audit 17)", () => {
  it("matches the RFC 6238 test vector", () => {
    // RFC 6238 appendix B, SHA-1, secret "12345678901234567890", T = 59 s -> 94287082 (last 6 digits 287082)
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
  });

  it("round-trips base32", () => {
    const b = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    expect(base32Decode(base32Encode(b)).equals(b)).toBe(true);
  });

  it("accepts a code once, with one step of drift", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    const code = totpAt(secret, step);
    expect(verifyTotp(secret, code, null, now)).toBe(step);
    expect(verifyTotp(secret, code, step, now)).toBeNull(); // replay refused
    expect(verifyTotp(secret, totpAt(secret, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(secret, totpAt(secret, step - 3), null, now)).toBeNull();
    expect(verifyTotp(secret, "12345", null, now)).toBeNull();
  });

  it("makes single-use recovery codes and a standard otpauth link", () => {
    const { codes, hashes } = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(hashRecoveryCode(codes[0].toUpperCase())).toBe(hashes[0]);
    expect(otpauthUri("ABC", "a@b.eu", "EngineMarket")).toMatch(/^otpauth:\/\/totp\/EngineMarket%3Aa%40b\.eu\?secret=ABC&issuer=EngineMarket/);
  });
});

describe("cross-site check", () => {
  const req = (h: Record<string, string>) => new Request("http://shop.test/api/orders", { method: "POST", headers: { host: "shop.test", ...h } });

  it("needs the request to say where it comes from: this site's Origin, or the browser's own same-origin mark", async () => {
    const { sameOrigin } = await import("@/lib/api");
    expect(sameOrigin(req({ origin: "http://shop.test" }))).toBe(true);
    expect(sameOrigin(req({ origin: "http://shop.test", "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(sameOrigin(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(sameOrigin(req({ origin: "null", "sec-fetch-site": "same-origin" }))).toBe(true);
    // Says nothing, or says something else.
    expect(sameOrigin(req({}))).toBe(false);
    expect(sameOrigin(req({ origin: "null" }))).toBe(false);
    expect(sameOrigin(req({ origin: "null", "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(sameOrigin(req({ origin: "https://evil.test" }))).toBe(false);
    expect(sameOrigin(req({ origin: "https://shop.test.evil.test" }))).toBe(false);
    expect(sameOrigin(req({ origin: "not a url" }))).toBe(false);
    expect(sameOrigin(req({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(sameOrigin(req({ "sec-fetch-site": "same-site" }))).toBe(false);
    expect(sameOrigin(req({ "sec-fetch-site": "none" }))).toBe(false);
    // A matching Origin does not outweigh the browser saying the request crossed sites.
    expect(sameOrigin(req({ origin: "http://shop.test", "sec-fetch-site": "cross-site" }))).toBe(false);
  });

  it("lets an order page's own form through on an older browser only where the order cookie is the proof", async () => {
    const { sameOrigin } = await import("@/lib/api");
    expect(sameOrigin(req({ origin: "null" }), { cookieBound: true })).toBe(true);
    expect(sameOrigin(req({}), { cookieBound: true })).toBe(false);
    expect(sameOrigin(req({ origin: "null", "sec-fetch-site": "cross-site" }), { cookieBound: true })).toBe(false);
    expect(sameOrigin(req({ origin: "https://evil.test" }), { cookieBound: true })).toBe(false);
  });
});

describe("content security policy", () => {
  const parse = (csp: string) => Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));

  it("allows scripts by nonce only in production, with no inline or eval allowance", async () => {
    const { buildCsp } = await import("@/lib/csp");
    const p = parse(buildCsp("N0NCE", { dev: false, https: true }));
    expect(p["script-src"]).toEqual(["'self'", "'nonce-N0NCE'", "'strict-dynamic'"]);
    expect(p["style-src-elem"]).toEqual(["'self'", "'nonce-N0NCE'"]);
    expect(p["style-src-attr"]).toEqual(["'unsafe-inline'"]);
    expect(p["default-src"]).toEqual(["'self'"]);
    expect(p["connect-src"]).toEqual(["'self'"]);
    expect(p["object-src"]).toEqual(["'none'"]);
    expect(p["frame-src"]).toEqual(["'none'"]);
    expect(p["frame-ancestors"]).toEqual(["'none'"]);
    expect(p["base-uri"]).toEqual(["'self'"]);
    expect(p["form-action"]).toEqual(["'self'", "https://checkout.stripe.com"]);
    expect(p["upgrade-insecure-requests"]).toEqual([]);
  });

  it("relaxes only what development tooling needs, and upgrades requests only on https sites", async () => {
    const { buildCsp } = await import("@/lib/csp");
    const dev = parse(buildCsp("N0NCE", { dev: true, https: false }));
    expect(dev["script-src"]).toEqual(["'self'", "'nonce-N0NCE'", "'strict-dynamic'", "'unsafe-eval'"]);
    expect(dev["style-src-elem"]).toEqual(["'self'", "'unsafe-inline'"]);
    expect(dev["connect-src"]).toEqual(["'self'", "ws:", "wss:"]);
    expect(dev["upgrade-insecure-requests"]).toBeUndefined();
  });

  it("makes a nonce that is unguessable and different every time", async () => {
    const { newNonce } = await import("@/lib/csp");
    const made = new Set(Array.from({ length: 200 }, newNonce));
    expect(made.size).toBe(200);
    for (const n of made) expect(n).toMatch(/^[A-Za-z0-9+/=]{48}$/);
  });
});
