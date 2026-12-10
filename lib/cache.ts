import "server-only";
import fs from "node:fs";
import path from "node:path";
import { revalidateTag, unstable_cache } from "next/cache";
import { demoMode } from "@/lib/demo";

/**
 * Caching for what anonymous visitors read: the catalogue, engine pages, reviews, contact details.
 *
 * Pages themselves are rendered for every request, because each response carries its own script nonce
 * (lib/csp.ts) and a nonce cannot be stored in a prebuilt page. What is expensive, though, is the database
 * work behind a page, and that is what is kept here: a cached read is answered from memory until something
 * it depends on changes.
 *
 * Two rules keep it honest:
 *   1. Whatever changes public data calls invalidate() with the matching tag, after its transaction has
 *      committed. The next reader then asks the database again.
 *   2. Every entry also ends after CACHE_SECONDS. That covers what no code path announces (a hold running
 *      out by the clock) and other servers when several run side by side: their caches are separate, and
 *      this is how long one of them can lag behind.
 * Nothing a decision depends on is read through the cache: cart, checkout, order pages and every write
 * check the database itself.
 */

export type CacheTag = "inventory" | "reviews" | "settings";
export const CACHE_SECONDS = 60;

// Outside the Next.js server (tests, scripts) there is no data cache: reads go straight through.
const INSIDE_NEXT = process.env.NEXT_RUNTIME === "nodejs";
// On in a production build. Off in development, where a changed function would keep answering with what its
// previous version stored; DATA_CACHE=on or off overrides either way.
//
// Never in demo mode (lib/demo.ts). The cache is kept on disk beside the build, so a demo started from the
// same build as a shop would read the shop's cached listings and, worse, leave its invented ones where the
// shop would read them. A demo neither reads nor writes the cache, and never clears the shop's entries.
const DEMO = demoMode();
const ENABLED = INSIDE_NEXT && !DEMO && (process.env.DATA_CACHE ? process.env.DATA_CACHE === "on" : process.env.NODE_ENV === "production");

/**
 * Entries outlive the server process (they are also written to disk), so a new release could be handed what
 * the previous one stored, in a shape it no longer expects. Every key therefore carries the build's id: a new
 * build starts with an empty cache. Without a readable id, each start of the server does.
 */
function release(): string {
  try {
    return fs.readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim() || String(Date.now());
  } catch {
    return String(Date.now());
  }
}
const RELEASE = ENABLED ? release() : "";

/**
 * Wraps a read. Arguments are part of the key, so they must be plain values from a bounded set: never
 * free text from a visitor, or every search someone types would be kept. Results must survive JSON.
 */
export function cached<A extends unknown[], R>(name: string, tags: CacheTag[], read: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  if (!ENABLED) return read;
  return unstable_cache(read, [name, RELEASE], { tags, revalidate: CACHE_SECONDS });
}

/** Call after a change is committed. Safe anywhere: it does nothing where there is no cache to clear. */
export function invalidate(...tags: CacheTag[]) {
  if (!INSIDE_NEXT || DEMO) return;
  for (const tag of new Set(tags)) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      // Not allowed while a page is being rendered (a lazy clean-up can run there). Rule 2 covers it.
    }
  }
}
