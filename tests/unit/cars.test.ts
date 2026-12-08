import { describe, expect, it } from "vitest";
import { CAR_FITMENTS } from "@/content/cars.en";
import { ENGINE_REFERENCE } from "@/content/engines.en";
import { carById, carId, familySearchCode, matchCars } from "@/lib/inventory/cars";

const families = (q: string) => [...new Set(matchCars(q).map((h) => h.family.name))].sort();

describe("car index stays true to the researched applications", () => {
  for (const c of CAR_FITMENTS) {
    const fam = ENGINE_REFERENCE.find((f) => f.name === c.family);
    const text = fam?.applications.join("\n") ?? "";
    it(`${c.family}: ${c.make} ${c.series} ${c.models.join("/")}`, () => {
      expect(fam, "family exists").toBeTruthy();
      for (const s of [c.make, c.series, ...c.models, c.chassisText, c.years, c.note, c.label]) {
        if (s) expect(text, `"${s}" appears in the source`).toContain(s);
      }
      for (const code of c.chassis) {
        const range = c.chassisText.match(/([A-Z])(\d+)–\1(\d+)/);
        const inRange = range && code.startsWith(range[1]) && +code.slice(1) >= +range[2] && +code.slice(1) <= +range[3];
        expect(c.chassisText.includes(code) || inRange, `${code} is in "${c.chassisText}"`).toBeTruthy();
      }
    });
  }
  it("car ids are unique", () => {
    const ids = CAR_FITMENTS.map(carId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("matchCars", () => {
  it("finds a car by its model", () => {
    expect(families("340i")).toEqual(["BMW B58"]);
    expect(families("BMW 340i")).toEqual(["BMW B58"]);
    expect(families("c 43")).toEqual(["Mercedes-AMG M139"]);
    expect(families("C43")).toEqual(["Mercedes-AMG M139"]);
    expect(families("Supra")).toEqual(["BMW B58"]);
    expect(families("sprinter")).toEqual(["Mercedes-Benz OM654"]);
  });
  it("finds every engine a chassis or model range was built with", () => {
    expect(families("g30")).toEqual(["BMW B58", "BMW N63"]);
    expect(families("E90")).toEqual(["BMW N52", "BMW N54", "BMW N55"]);
    expect(families("x5")).toEqual(["BMW B58", "BMW N52", "BMW N55", "BMW N63"]);
    expect(families("335i e90")).toEqual(["BMW N54", "BMW N55"]);
  });
  it("does not cut through numbers", () => {
    expect(families("m3")).toEqual(["BMW S58"]);
    expect(families("g3")).toEqual([]);
  });
  it("an exact name wins over partial ones", () => {
    expect(matchCars("x3 m").map((h) => h.car.models[0])).toEqual(["M"]);
  });
  it("is not a car: brands, engine codes, generic words, one letter", () => {
    for (const q of ["bmw", "Mercedes-Benz", "B58B30B", "N55", "139.580", "series", "class", "c", ""]) expect(families(q), q).toEqual([]);
  });
  it("reads a diesel designation with a space", () => {
    expect(families("C 220 d")).toEqual(["Mercedes-Benz OM654"]);
  });
  it("gives the inventory code to search for each family", () => {
    const code = (name: string) => familySearchCode(ENGINE_REFERENCE.find((f) => f.name === name)!);
    expect(code("BMW B58")).toBe("B58");
    expect(code("Mercedes-AMG M139")).toBe("139");
    expect(code("Mercedes-Benz OM654")).toBe("654");
    expect(code("BMW i3 range extender (W20)")).toBe("W20");
  });
  it("round-trips a car through its id", () => {
    const [hit] = matchCars("340i");
    expect(carById(hit.id)?.car).toBe(hit.car);
    expect(carById("nope")).toBeNull();
  });
});
