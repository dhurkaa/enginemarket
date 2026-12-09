import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { STUDIO_RENDERS } from "@/lib/renders";
import { countPureRed, despill, redness } from "../../scripts/despill-rule.mjs";

describe("the studio renders", () => {
  it("carry no red rim: under a twentieth of a percent of any render is pure red", async () => {
    for (const r of STUDIO_RENDERS) {
      const file = path.join(process.cwd(), "public", r.src);
      const { data, info } = await sharp(fs.readFileSync(file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height], r.src).toEqual([r.width, r.height]);
      // Before the fix these were 0.27 % to 0.41 % (a visible outline); what is left is scattered single pixels.
      expect(countPureRed(data) / (info.width * info.height), r.src).toBeLessThan(0.0005);
    }
  });

  it("the rule takes pure red out and leaves other colours alone", () => {
    // The rim's red, over black and anti-aliased.
    expect(redness(220, 20, 30)).toBe(1);
    expect(despill(220, 20, 30)).toBeLessThan(45);
    expect(redness(110, 10, 15)).toBe(1);
    // Copper, orange, warm metal, skin-pink labels, yellow, white, grey, blue: untouched.
    for (const [r, g, b] of [
      [200, 130, 60],
      [230, 160, 40],
      [180, 150, 130],
      [240, 220, 60],
      [255, 255, 255],
      [90, 90, 90],
      [30, 60, 160],
    ]) {
      expect(redness(r, g, b), `${r},${g},${b}`).toBe(0);
      expect(despill(r, g, b)).toBe(r);
    }
    // Too dark to see: left alone.
    expect(despill(20, 2, 2)).toBe(20);
    // Running the rule on its own result changes nothing more.
    const once = despill(220, 20, 30);
    expect(despill(once, 20, 30)).toBe(once);
  });
});
