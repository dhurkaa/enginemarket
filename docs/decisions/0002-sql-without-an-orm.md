# 2. Plain SQL on PostgreSQL, with an embedded database for development and tests

**Status:** in force.

## Situation

The rules that matter here are expressed most directly in the database: a row lock on an order, a primary
key that makes double-selling impossible, a unique index that allows one open checkout per order, a counter
row locked while an invoice number is taken. An ORM would sit between the code and exactly those features.

A new developer should also be able to run the shop, and the whole test suite, without installing a database
server.

## Decision

- **No ORM.** Services write SQL through one small interface (`query`, `transaction`) in `lib/db.ts`. Rows
  are typed by hand next to the query that reads them.
- **PostgreSQL in production** through the `pg` driver.
- **PGlite elsewhere**: PostgreSQL compiled to WebAssembly, running inside the Node process. Development
  uses a folder (`.data/pglite`); tests and the demo use memory.
- **Migrations are plain SQL files**, numbered, append-only, applied in order under an advisory lock. Every
  migration must run on both databases. An existing migration is never edited.

## What it costs

- **PGlite runs one transaction at a time.** A test of two buyers racing for one engine passes on it without
  proving anything about locks. Those tests only mean something on PostgreSQL: CI runs the integration tests
  and the browser journeys a second time against a PostgreSQL service, and
  `TEST_DATABASE_URL=… npx vitest run --project integration` does the same locally. On PostgreSQL the test
  files share one database, in memory each starts from the seed: a test must set up what it relies on. The
  first CI run (2026-12-10) found two tests that did not.
- SQL has to stay inside what both engines accept.
- Column names are repeated in queries and row types; a renamed column is found by the tests, not the
  compiler.
- PGlite is refused in production and staging unless `ALLOW_PGLITE=true` is set on purpose.
