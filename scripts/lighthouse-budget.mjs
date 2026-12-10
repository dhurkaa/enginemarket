// The comparison of measured Lighthouse values with lighthouse-budgets.json, kept apart from the runner so
// that it can be tested without a browser.

/** Scores (0 to 1) must be reached; everything else (milliseconds, layout shift, bytes) must not be exceeded. */
export const SCORES = ["performance", "accessibility", "best-practices", "seo"];
export const METRICS = [...SCORES, "lcp", "tbt", "cls", "bytes"];

/** The middle value; with an even count, the upper of the two middle ones (the less flattering). */
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** The measures that depend on how fast the measuring machine is. Only these may differ on CI. */
export const TIMED = ["performance", "lcp", "tbt"];

/**
 * The budgets that apply to one page: the shared ones, overridden by its own; null switches one off.
 * With `ci`, the budgets under "ci" in the file replace the shared ones for the timed measures: the
 * shared CI machines are slower than the machine the budgets were set on. Nothing else may be relaxed there.
 */
export function limitsFor(budgets, name, { ci = false } = {}) {
  const page = budgets.pages[name];
  if (!page) throw new Error(`no page named "${name}" in the budgets`);
  const onCi = ci ? (budgets.ci ?? {}) : {};
  for (const metric of Object.keys(onCi)) if (!TIMED.includes(metric)) throw new Error(`the CI budgets may only relax ${TIMED.join(", ")}; found ${metric}`);
  const out = {};
  for (const [metric, limit] of Object.entries({ ...budgets.every, ...onCi, ...page })) {
    if (!METRICS.includes(metric) || limit === null) continue;
    if (typeof limit !== "number" || !Number.isFinite(limit)) throw new Error(`${name}: the budget for ${metric} is not a number`);
    out[metric] = limit;
  }
  return out;
}

/** One sentence per budget a page misses. A value that was not measured counts as a miss, never as a pass. */
export function overBudget(name, measured, limits) {
  const out = [];
  for (const [metric, limit] of Object.entries(limits)) {
    const value = measured[metric];
    const scored = SCORES.includes(metric);
    if (typeof value !== "number" || !Number.isFinite(value)) {
      out.push(`${name}: ${metric} was not measured`);
      continue;
    }
    if (scored ? value >= limit : value <= limit) continue;
    out.push(
      scored
        ? `${name}: ${metric} is ${Math.round(value * 100)}, budget at least ${Math.round(limit * 100)}`
        : `${name}: ${metric} is ${Math.round(value * 1000) / 1000}, budget at most ${limit}`,
    );
  }
  return out;
}
