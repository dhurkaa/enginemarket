import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertDemoSafe, DemoError, demoMode, demoProblems } from "@/lib/demo";
import { checkConfig } from "@/lib/env";

const sealed = { DEMO_MODE: "true", APP_ENV: "development", PGLITE_DIR: "memory://", PAYMENTS_SANDBOX: "true" };
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", file), "utf8")) as { engines: Record<string, unknown>[] };

describe("demo mode is sealed", () => {
  it("is off unless switched on, and then allowed on a development or test server with nothing real attached", () => {
    expect(demoMode({})).toBe(false);
    expect(demoMode({ DEMO_MODE: "false" })).toBe(false);
    expect(demoMode({ DEMO_MODE: "1" })).toBe(false);
    expect(demoProblems({})).toEqual([]);
    expect(demoProblems({ DATABASE_URL: "postgres://x/y", STRIPE_SECRET_KEY: "sk_live_x" })).toEqual([]);
    expect(demoMode(sealed)).toBe(true);
    expect(demoProblems(sealed)).toEqual([]);
    expect(demoProblems({ ...sealed, APP_ENV: "test", NODE_ENV: "production" })).toEqual([]);
    // Blank values are how a host says "not set".
    expect(demoProblems({ ...sealed, DATABASE_URL: "", STRIPE_SECRET_KEY: " ", SMTP_HOST: "" })).toEqual([]);
    expect(() => assertDemoSafe(sealed)).not.toThrow();
  });

  it("refuses production and staging, a real database, a payment provider, a mail provider and a storage bucket", () => {
    const why = (extra: Record<string, string>) => demoProblems({ ...sealed, ...extra }).join(" | ");
    expect(why({ APP_ENV: "production" })).toContain("not allowed in production");
    expect(why({ APP_ENV: "staging" })).toContain("not allowed in staging");
    // `next start` without APP_ENV is production.
    expect(demoProblems({ DEMO_MODE: "true", NODE_ENV: "production" }).join(" ")).toContain("not allowed in production");
    expect(why({ DATABASE_URL: "postgres://shop:pw@db/shop" })).toContain("never on a PostgreSQL database that could hold real data");
    expect(why({ STRIPE_SECRET_KEY: "sk_test_abc" })).toContain("must never reach a payment provider");
    expect(why({ STRIPE_WEBHOOK_SECRET: "whsec_abc" })).toContain("must never reach a payment provider");
    expect(why({ PAYMENTS_LIVE: "true" })).toContain("never takes money");
    expect(why({ RESEND_API_KEY: "re_abc" })).toContain("must never send mail to a real address");
    expect(why({ SMTP_HOST: "smtp.example.com" })).toContain("must never send mail to a real address");
    expect(why({ MEDIA_STORE: "s3" })).toContain("must not write to a storage bucket");
    // Every problem is named at once.
    expect(demoProblems({ DEMO_MODE: "true", APP_ENV: "production", DATABASE_URL: "postgres://x/y", SMTP_HOST: "h", STRIPE_SECRET_KEY: "sk_live_x" })).toHaveLength(4);
    expect(() => assertDemoSafe({ ...sealed, DATABASE_URL: "postgres://x/y" })).toThrow(DemoError);
  });

  it("the start-up check reports it as a configuration error", () => {
    expect(checkConfig(sealed).errors).toEqual([]);
    const report = checkConfig({ ...sealed, DATABASE_URL: "postgres://shop:pw@db/shop", SMTP_HOST: "smtp.example.com" });
    expect(report.errors.filter((e) => e.startsWith("DEMO_MODE"))).toHaveLength(2);
    expect(report.errors.join(" ")).toContain("DEMO_MODE =true with DATABASE_URL set");
    expect(checkConfig({ DEMO_MODE: "yes" }).errors.join(" ")).toContain('DEMO_MODE must be "true" or "false"');
  });
});

describe("the demo listings", () => {
  const demo = read("demo.seed.json").engines;
  const real = read("inventory.seed.json").engines;

  it("say that they are invented, in every field a visitor reads", () => {
    expect(demo.length).toBeGreaterThanOrEqual(4);
    for (const e of demo) {
      expect(String(e.code), String(e.id)).toMatch(/^DEMO-/);
      expect(String(e.family)).toContain("(fictional)");
      // No maker that exists: a demo listing must not look like a real brand's engine.
      expect(String(e.manufacturer)).not.toMatch(/bmw|mercedes|audi|volkswagen|vw|porsche|skoda|seat|toyota|ford|opel|renault|peugeot|fiat|volvo|honda|mazda|nissan|hyundai|kia/i);
      const photos = e.photos as { url: string; alt: string }[];
      expect(photos.length).toBeGreaterThan(0);
      for (const p of photos) {
        expect(p.url).toMatch(/^\/demo\/em-9\d{3}\.webp$/);
        expect(p.alt).toContain("fictional");
        expect(fs.existsSync(path.join(process.cwd(), "public", p.url))).toBe(true);
      }
    }
  });

  it("keep to their own range of ids, which no real listing uses", () => {
    const ids = demo.map((e) => String(e.id));
    for (const id of ids) expect(id).toMatch(/^em-9\d{3}$/);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of real) expect(String(e.id)).not.toMatch(/^em-9\d{3}$/);
    // And no real listing borrows the demo's words.
    for (const e of real) expect(String(e.code)).not.toMatch(/^DEMO-/);
  });
});
