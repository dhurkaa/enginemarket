// The rule that finds and removes "pure red" in an image: shared by scripts/despill-renders.mjs and its test.

/** How red a pixel is, 0 to 1: 1 when green and blue are both under 37 % of red, 0 from 62 % up. */
export function redness(r, g, b) {
  if (r < 24) return 0;
  const other = Math.max(g, b) / r;
  return Math.min(1, Math.max(0, (0.62 - other) / 0.25));
}

/** The red channel with the excess removed: down to just above the stronger of green and blue. */
export function despill(r, g, b) {
  const t = redness(r, g, b);
  if (t === 0) return r;
  const base = Math.max(g, b);
  const target = base + 0.05 * (r - base);
  return Math.round(r + t * (target - r));
}

/** Pixels of a raw RGB buffer that are more red than not. */
export function countPureRed(data) {
  let n = 0;
  for (let i = 0; i < data.length; i += 3) if (redness(data[i], data[i + 1], data[i + 2]) > 0.5) n++;
  return n;
}
