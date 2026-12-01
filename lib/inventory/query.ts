/** The catalogue's URL query: one parser for the page, the API route and the tests. */
import { FUELS, LISTING_KINDS, SORT_KEYS, type Fuel, type ListingKind, type SortKey, type StockQuery } from "./types";

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function get(p: Params, k: string): string {
  if (p instanceof URLSearchParams) return p.get(k) ?? "";
  const v = p[k];
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
}

export type CatalogView = "grid" | "table";

export function parseStockQuery(p: Params): StockQuery & { view: CatalogView } {
  const fuel = get(p, "fuel") as Fuel;
  const kind = get(p, "kind") as ListingKind;
  const sort = get(p, "sort") as SortKey;
  const page = Number(get(p, "page"));
  return {
    q: get(p, "q").slice(0, 80) || undefined,
    make: get(p, "make").slice(0, 60) || undefined,
    fuel: FUELS.includes(fuel) ? fuel : undefined,
    kind: LISTING_KINDS.includes(kind) && kind !== "unknown" ? kind : undefined,
    availability: get(p, "availability") === "in_stock" ? "in_stock" : undefined,
    sort: SORT_KEYS.includes(sort) ? sort : "relevance",
    page: Number.isInteger(page) && page > 1 ? page : 1,
    view: get(p, "view") === "table" ? "table" : "grid",
  };
}

/** The query as URL params, leaving out defaults so shared links stay short. */
export function stockQueryToParams(q: StockQuery & { view?: CatalogView }): URLSearchParams {
  const out = new URLSearchParams();
  if (q.q) out.set("q", q.q);
  if (q.make) out.set("make", q.make);
  if (q.fuel) out.set("fuel", q.fuel);
  if (q.kind) out.set("kind", q.kind);
  if (q.availability) out.set("availability", q.availability);
  if (q.sort && q.sort !== "relevance") out.set("sort", q.sort);
  if (q.page && q.page > 1) out.set("page", String(q.page));
  if (q.view === "table") out.set("view", "table");
  return out;
}

export const hasFilters = (q: StockQuery) => Boolean(q.q || q.make || q.fuel || q.kind || q.availability);
