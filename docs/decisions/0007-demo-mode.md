# 7. Demo mode is sealed off in three independent ways

**Status:** in force.

## Situation

The shop has to be shown to people (a partner, a bank, a new colleague) with prices, a working cart and a
payment that completes, before the real stock has confirmed prices. The project's first rule is that nothing
invented is ever shown as fact. A demo is, by definition, invented listings that look sellable.

## Decision

`npm run demo` starts the shop on six fictional listings (`data/demo.seed.json`: makers "Demo Motors" and
"Sample Werke", codes beginning `DEMO-`, placeholder cards instead of photographs) with a banner on every
page. Keeping those listings away from real data does not rest on one check:

1. **The mode only runs sealed.** With a PostgreSQL database, a payment provider, a mail provider or a
   storage bucket configured, or in production or staging, the server refuses to start
   (`lib/demo.ts`, checked in `instrumentation.ts` and again before the database is opened).
2. **The demo database is its own.** It lives in memory and is gone when the server stops. The demo seeder
   refuses a database that holds a real listing; demo mode refuses to run on one.
3. **The schema keeps a demo listing harmless anywhere.** Migration 0011 adds `engines.is_demo` and a
   constraint that every demo listing is also an example record. Example records are never public and
   cannot be ordered outside demo mode. A demo row copied into a real database by hand stays invisible
   there, and the editor cannot remove the mark.

Also: search engines are told to stay out, and a demo neither reads nor writes the on-disk data cache
([decision 4](0004-nonce-csp-and-data-cache.md)).

## What it costs

- A demo cannot show real photographs or real engine data: that is the point.
- Demo orders and enquiries vanish when the server stops.
- A demo cannot be put on the public internet as "staging": it refuses that environment. Showing it means
  running it on a laptop.
