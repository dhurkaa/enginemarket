# 4. A strict, per-request Content Security Policy; cache the data, not the pages

**Status:** in force.

## Situation

The admin shows text written by strangers (enquiries, reviews, order notes), and the shop takes payments. A
Content Security Policy that only runs scripts carrying a fresh, unguessable nonce means injected markup
cannot execute even if an escaping mistake lets it through.

A nonce must be different for every response. A page built ahead of time, or cached whole, would carry the
same nonce to everyone, which is no protection. So a strict policy and prebuilt pages exclude each other.

## Decision

- `proxy.ts` makes a nonce for every page request and sets the policy (`lib/csp.ts`). No `unsafe-inline` for
  scripts.
- **Every page is rendered per request.** Nothing is statically generated.
- What is expensive is the database work behind public pages, so **that** is cached: `lib/cache.ts` wraps the
  catalogue, engine pages, reviews and public settings in a tagged data cache. Whatever changes that data
  invalidates the tag after its transaction commits; every entry also ends after 60 seconds.
- Nothing a decision depends on reads through the cache: cart, checkout, order pages and every write ask the
  database.

## What it costs

- Every visit costs a render on the server; there is no CDN copy of the HTML. The Lighthouse budgets in
  `lighthouse-budgets.json` guard the result.
- The cache lives on disk beside the build. **One build directory must serve one database.** A demo server
  started from a shop's build once read the shop's cached listings; demo mode now neither reads nor writes
  the cache ([decision 7](0007-demo-mode.md)).
- With several servers, one of them can show a change up to 60 seconds late. A change made directly in the
  database is seen after at most the same time.
