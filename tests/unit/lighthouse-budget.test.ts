import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { METRICS, limitsFor, median, overBudget } from "../../scripts/lighthouse-budget.mjs";

const budgets = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lighthouse-budgets.json"), "utf8"));
const good = { performance: 0.99, accessibility: 1, "best-practices": 1, seo: 1, lcp: 2000, tbt: 40, cls: 0, bytes: 380_000 };

describe("Lighthouse budgets", () => {
  it("cover the four pages a buyer passes through, each with every measure", () => {
    expect(Object.keys(budgets.pages)).toEqual(["home", "catalogue", "engine", "checkout"]);
    expect(budgets.pages.home.path).toBe("/");
    expect(budgets.pages.catalogue.path).toBe("/engines");
    expect(budgets.pages.engine.path).toMatch(/^\/engines\/.+/);
    expect(budgets.pages.checkout).toMatchObject({ path: "/checkout", cart: true });
    for (const name of ["home", "catalogue", "engine"]) expect(Object.keys(limitsFor(budgets, name)).sort()).toEqual([...METRICS].sort());
  });

  it("checkout has no search budget, because it is kept out of search engines on purpose, and every other one", () => {
    const limits = limitsFor(budgets, "checkout");
    expect(limits).not.toHaveProperty("seo");
    expect(Object.keys(limits).sort()).toEqual(METRICS.filter((m: string) => m !== "seo").sort());
    expect(overBudget("checkout", { ...good, seo: 0.63 }, limits)).toEqual([]);
  });

  it("on CI only the measures that depend on the machine's speed are relaxed, and never past what the file says", () => {
    const local = limitsFor(budgets, "home") as Record<string, number>;
    const ci = limitsFor(budgets, "home", { ci: true }) as Record<string, number>;
    expect(Object.keys(budgets.ci).sort()).toEqual(["lcp", "performance", "tbt"]);
    for (const m of ["accessibility", "best-practices", "seo", "cls", "bytes"]) expect(ci[m], m).toBe(local[m]);
    expect(ci.lcp).toBeGreaterThan(local.lcp);
    expect(ci.tbt).toBeGreaterThan(local.tbt);
    expect(ci.performance).toBeLessThan(local.performance);
    // The first CI measurement (2026-12-10) passes with the CI budgets and misses the local ones.
    const measured = { ...good, performance: 0.86, lcp: 3284, tbt: 310 };
    expect(overBudget("home", measured, ci)).toEqual([]);
    expect(overBudget("home", measured, local)).toHaveLength(3);
    // A CI section that tried to relax anything else is refused.
    expect(() => limitsFor({ ...budgets, ci: { bytes: 9_000_000 } }, "home", { ci: true })).toThrow(/may only relax/);
    // Checkout still has no search budget on CI.
    expect(limitsFor(budgets, "checkout", { ci: true })).not.toHaveProperty("seo");
  });

  it("a page within its budgets passes; at the budget is within", () => {
    const limits = limitsFor(budgets, "home");
    expect(overBudget("home", good, limits)).toEqual([]);
    expect(overBudget("home", { ...limits }, limits)).toEqual([]);
  });

  it("a score below its budget and a weight above it are both named", () => {
    const limits = { performance: 0.9, lcp: 3000, bytes: 500_000 };
    expect(overBudget("home", { performance: 0.84, lcp: 3400.4, bytes: 500_001 }, limits)).toEqual([
      "home: performance is 84, budget at least 90",
      "home: lcp is 3400.4, budget at most 3000",
      "home: bytes is 500001, budget at most 500000",
    ]);
  });

  it("a value that was not measured is a miss, not a pass", () => {
    expect(overBudget("home", { performance: null, lcp: undefined, cls: Number.NaN }, { performance: 0.9, lcp: 3000, cls: 0.05 })).toEqual([
      "home: performance was not measured",
      "home: lcp was not measured",
      "home: cls was not measured",
    ]);
  });

  it("refuses a budget that is not a number or a page that is not listed", () => {
    expect(() => limitsFor({ every: { lcp: "fast" }, pages: { home: { path: "/" } } }, "home")).toThrow(/lcp is not a number/);
    expect(() => limitsFor(budgets, "cart")).toThrow(/no page named/);
  });

  it("takes the middle run, and the less flattering one of two", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 4])).toBe(4);
    expect(median([7])).toBe(7);
  });
});
