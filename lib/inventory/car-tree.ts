import "server-only";
import { cached } from "@/lib/cache";
import { allCars } from "@/lib/inventory/cars";
import { withStock } from "@/lib/inventory/car-stock";

export interface CarLeaf {
  id: string;
  label: string;
  chassis: string;
  years: string | null;
  family: string;
  count: number;
  href: string;
}
export interface CarMake {
  make: string;
  /** Series ("3 Series", "X5"); cars sold under a model name only share the group with an empty name. */
  groups: { name: string; cars: CarLeaf[] }[];
}

/**
 * Make → series → model, with how many listings we hold for the engine each car was built with.
 * Built from one catalogue search per engine family, so it is kept (lib/cache.ts, tag "inventory") and rebuilt
 * only when the catalogue changes.
 */
export const carTree = cached("inventory.carTree", ["inventory"], buildCarTree);

async function buildCarTree(): Promise<CarMake[]> {
  const hits = allCars();
  const stocked = await withStock(hits);
  const makes = new Map<string, Map<string, CarLeaf[]>>();
  hits.forEach((h, i) => {
    const s = stocked[i];
    const groups = makes.get(h.car.make) ?? new Map<string, CarLeaf[]>();
    const list = groups.get(h.car.series) ?? [];
    list.push({
      id: h.id,
      label: h.car.label ?? (h.car.models.join(" / ") || h.car.series),
      chassis: h.car.chassisText,
      years: s.years,
      family: h.family.name,
      count: s.count,
      href: s.href,
    });
    groups.set(h.car.series, list);
    makes.set(h.car.make, groups);
  });
  const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
  return [...makes.entries()]
    .map(([make, groups]) => ({
      make,
      groups: [...groups.entries()].map(([name, cars]) => ({ name, cars })).sort((a, b) => (a.name === "" ? 1 : b.name === "" ? -1 : natural(a.name, b.name))),
    }))
    .sort((a, b) => b.groups.reduce((n, g) => n + g.cars.length, 0) - a.groups.reduce((n, g) => n + g.cars.length, 0));
}
