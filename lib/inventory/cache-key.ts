import { FUELS, LISTING_KINDS, SORT_KEYS, type StockQuery } from "./types";

const MAX_CACHED_PAGE = 40;

/**
 * The cache key of a catalogue question, or null when the answer must not be kept. A question is kept only
 * if every part of it comes from a known list: no free-text search, makes and engine families that exist in
 * the catalogue (`knownMakes`, `knownFamilies`), a page number within reach. Otherwise anyone could fill the cache by typing.
 * Pure, so it can be tested without a database.
 */
export function catalogueCacheKey(q: StockQuery, knownMakes: string[], knownFamilies: string[] = []): string | null {
  if (q.q || !Number.isInteger(q.page ?? 1) || (q.page ?? 1) > MAX_CACHED_PAGE) return null;
  const makes = [...(q.makes ?? []), ...(q.make ? [q.make] : [])];
  // "—" is how the catalogue page asks for "a brand with no listings": no match, on purpose.
  if (!makes.every((m) => knownMakes.includes(m) || m === "—")) return null;
  const families = q.families ?? [];
  if (!families.every((f) => knownFamilies.includes(f))) return null;
  const fuels = [...(q.fuels ?? []), ...(q.fuel ? [q.fuel] : [])];
  const kinds = [...(q.kinds ?? []), ...(q.kind ? [q.kind] : [])];
  if (!fuels.every((f) => FUELS.includes(f)) || !kinds.every((k) => LISTING_KINDS.includes(k))) return null;
  if (q.sort && !SORT_KEYS.includes(q.sort)) return null;
  if (q.availability && q.availability !== "in_stock") return null;
  // One spelling per question, so the same filters ticked in another order share an entry.
  const key: StockQuery = {
    ...(makes.length ? { makes: [...new Set(makes)].sort() } : {}),
    ...(families.length ? { families: [...new Set(families)].sort() } : {}),
    ...(fuels.length ? { fuels: [...new Set(fuels)].sort() } : {}),
    ...(kinds.length ? { kinds: [...new Set(kinds)].sort() } : {}),
    ...(q.availability === "in_stock" ? { availability: "in_stock" } : {}),
    sort: q.sort ?? "relevance",
    page: Math.max(1, q.page ?? 1),
  };
  return JSON.stringify(key);
}
