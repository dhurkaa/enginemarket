# 3. A held unit is a row whose primary key is the engine

**Status:** in force.

## Situation

Every listing is a single physical unit (or one lot sold whole). The worst thing the shop can do is take two
buyers' money for the same engine. A stock counter checked and decremented in application code can be wrong
in ways that are hard to see: two requests read "1" before either writes "0".

## Decision

A unit that is held, by an order or by a quote hold, is one row in `allocations`, and that table's primary
key is `engine_id`. Holding an engine is an insert; a second insert for the same engine fails in the
database, whatever the timing and whatever the application code does.

Around that guarantee:

- An order locks the listings it wants in id order before inserting, so two carts that overlap wait for each
  other instead of deadlocking, and the loser gets a clean "no longer available".
- Cancelling, expiring and a refund with "restock" delete the row. Paying marks the listing sold.
- A payment that arrives after the hold ran out completes the order only if the row can be taken again;
  otherwise the order is flagged for a refund.

## What it costs

- A listing cannot have a quantity above one. Several identical engines are several listings. This matches
  the stock today; a shop selling many identical parts would need a different table.
- A lot of several parts is bought whole.
- The guarantee is the database's. It is exercised under real concurrency only on PostgreSQL
  ([decision 2](0002-sql-without-an-orm.md)).
