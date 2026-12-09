import "server-only";
import { cached } from "@/lib/cache";
import { catalogueCacheKey } from "./cache-key";
import type { PublicEngine, StockPage, StockQuery } from "./types";
import * as repo from "./repo";

/**
 * The catalogue as anonymous pages read it: the same queries as repo.ts, answered from the cache
 * (lib/cache.ts, tag "inventory") when the question comes from a bounded set. Cart, checkout, the stock API
 * and everything in the admin read repo.ts directly.
 */

/** Every public listing: id, address, last change, first photo. Small, and the gatekeeper for the rest. */
export const publicIndex = cached("inventory.index", ["inventory"], () => repo.publicSlugs());

const engine = cached("inventory.engine", ["inventory"], (id: string) => repo.getPublicEngineById(id));

/** One public listing. An id that is not in the index is answered without a lookup, so guessing ids stores nothing. */
export async function engineById(id: string): Promise<PublicEngine | null> {
  if (!(await publicIndex()).some((e) => e.id === id)) return null;
  return engine(id);
}

export async function engineBySlug(slug: string): Promise<PublicEngine | null> {
  const m = slug.match(/(em-\d{4,9})$/);
  return m ? engineById(m[1]) : null;
}

export const facets = cached("inventory.facets", ["inventory"], () => repo.getFacets());
export const featured = cached("inventory.featured", ["inventory"], (limit: number) => repo.getFeatured(Math.min(Math.max(1, limit), 12)));
export const counts = cached("inventory.counts", ["inventory"], () => repo.countPublic());

const relatedTo = cached("inventory.related", ["inventory"], async (id: string, limit: number) => {
  const e = await repo.getPublicEngineById(id);
  return e ? repo.getRelated(e, limit) : [];
});
export const related = (e: PublicEngine, limit = 3) => relatedTo(e.id, Math.min(Math.max(1, limit), 6));

const page = cached("inventory.page", ["inventory"], (key: string) => repo.queryPublicStock(JSON.parse(key) as StockQuery));

export async function catalogue(q: StockQuery): Promise<StockPage> {
  const known = q.make || q.makes?.length || q.families?.length ? await facets() : null;
  const key = catalogueCacheKey(q, known?.makes.map((m) => m.value) ?? [], known?.families.map((f) => f.value) ?? []);
  return key ? page(key) : repo.queryPublicStock(q);
}
