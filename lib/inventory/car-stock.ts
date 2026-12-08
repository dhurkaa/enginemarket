import "server-only";
import { queryPublicStock } from "@/lib/inventory/repo";
import { carName, carYears, type CarHit } from "@/lib/inventory/cars";

export interface CarResult {
  id: string;
  name: string;
  chassis: string;
  years: string | null;
  note: string | null;
  family: string;
  searchCode: string;
  count: number;
  href: string;
}

export function carResultsHref(hit: Pick<CarHit, "id" | "searchCode">) {
  return `/engines?q=${encodeURIComponent(hit.searchCode)}&car=${encodeURIComponent(hit.id)}`;
}

export async function withStock(hits: CarHit[]): Promise<CarResult[]> {
  const counts = new Map<string, Promise<number>>();
  const count = (code: string) => {
    if (!counts.has(code))
      counts.set(
        code,
        queryPublicStock({ q: code, page: 1 }).then((p) => p.total),
      );
    return counts.get(code)!;
  };
  return Promise.all(
    hits.map(async (h) => {
      const n = await count(h.searchCode);
      const name = carName(h.car);
      return {
        id: h.id,
        name,
        chassis: h.car.chassisText,
        years: carYears(h.car),
        note: h.car.note ?? null,
        family: h.family.name,
        searchCode: h.searchCode,
        count: n,
        href: n > 0 ? carResultsHref(h) : `/sourcing?code=${encodeURIComponent(h.searchCode)}&vehicle=${encodeURIComponent(name)}`,
      };
    }),
  );
}
