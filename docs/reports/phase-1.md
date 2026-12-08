# Phase 1 report: money and order correctness

Brief: [docs/UPGRADE.md](../UPGRADE.md), Phase 1. Branch `upgrade/phase-1`, cut from `upgrade/phase-0`.
Date: 2026-12-08. Machine: Windows 11, Node 26.13, Chrome.

## The nine items

| # | Item | State | Where | Test |
|---|---|---|---|---|
| 1 | Lost payments: event recorded outside the transaction | Done earlier (branch `crystallization`), kept | `applyPaymentEvent` writes `webhook_events` in the same transaction as its effect | `orders.test.ts` › "applies a retried delivery after the first attempt failed half way" |
| 2 | Races: no lock, no status guard | Lock done earlier; **guard added now** | Every order change locks the row; `setStatus()` also names the expected status in the `where` and fails if no row matched | "cancel and payment at the same moment…", "the expiry sweep and the payment notification at the same moment…", "a transfer recorded and a cancellation at the same moment…" |
| 3 | Paid after close | Checkout page closed at the provider and order flagged: done earlier. **Team mail added now** | `flag()` raises the flag and queues a mail to the sales inbox in the same transaction, once per flag | "mails the team once when a payment arrives after cancellation", "mails the team when a refund is refused" |
| 4 | Refunds: idempotency key, atomic, partial, partial `charge.refunded` | Done earlier, kept; now in cents | `refundOrder`, `settleRefund`, `applyProviderRefund` | "refunds in parts…", "records a refused refund…", "two refund clicks at once…", "books a refund made in the provider's dashboard…" |
| 5 | Bank transfer in three steps | Done earlier, kept | `markPaidByTransfer`: one transaction | "accepts a transfer that arrives after the hold ran out…", the transfer/cancel race |
| 6 | Money as integer cents | **Done now**, with a boundary (below) | Migration `0005_cents_outbox.sql`; `*_cents` integer columns; types and code in cents; arithmetic in `lib/orders/pricing.ts` | `migration.test.ts` (converts 1999.99, 0.07, 0.01, nulls, keeps constraints), "stores and returns integers…", unit tests for `parseEuros`, `formatCents`, `shippingFromCents` |
| 7 | Mail outbox | **Done now** | `mail_outbox` table, `lib/outbox.ts`; order and enquiry mails queued in the transaction that causes them; delivery after commit and from `POST /api/jobs/mail`; six attempts with waits of 1, 4, 16, 64, 256 minutes; outcome written to the order history or the enquiry | "queues the customer and team mails with the order…", "queues nothing when the order itself is not stored", "a mail written in a transaction that fails is not left behind", "retries a mail the provider refused…", "an enquiry and its two mails are stored together…" |
| 8 | Expiry by cron | Done earlier, kept; mail job added | `POST /api/jobs/expire | reconcile | mail | retention | all` behind `JOBS_SECRET`; retention prunes `rate_events`, old `webhook_events` and old mail texts | Not covered by a test of the HTTP endpoint itself |
| 9 | `newRef()` collision | **Done now** | `placeOrder` and `intakeLead` retry the whole transaction with a new reference, up to five times | "draws a new order reference when the first is taken…", "gives up after five collisions and leaves the engine free", "draws a new enquiry reference…" |

Order pages, the admin, the overview figures and mails now show order money with its cents (`€1,230.00`).
The admin order page lists what happened to each mail per recipient and warns while one is still waiting;
the admin overview and `GET /api/health` (with the jobs secret) show the mail queue.

### Boundary on item 6

Order, payment and refund amounts are cents end to end. **Listing prices are not converted**:
`engines.price_eur` stays numeric euros as the business enters it, and becomes cents in exactly one place,
`priceItem()` in `lib/orders/pricing.ts`. Converting it would touch the inventory editor, the price import
script, search sorting and the seed loader for no change in what a customer is charged. Say if you want it
converted too.

## Gates

| Gate | Result |
|---|---|
| `npm run format:check` | All matched files use Prettier code style |
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | 167 passed (5 files); 20 new tests in this phase |
| `npm run test:e2e` | 116 passed in 5.1 min |
| `npm audit` | 0 vulnerabilities |

All four gates were run in full twice during this phase (after the code change, and again after the last
additions). They were not run before each individual commit: the cents change, the outbox and the service
rewrite depend on each other and went in as one commit, followed by this report.

## The "done when" line, honestly

| Criterion | Status |
|---|---|
| A PostgreSQL test proves each race is closed | **Not met on this machine.** The race tests exist and pass on the in-memory database, which runs one write at a time and so cannot show a real race. Docker Desktop was running but every `docker run` and `docker start` hung without starting a container, so no PostgreSQL was available. CI runs the same tests on PostgreSQL 17 (`integration-postgres`, `e2e-postgres`), but this branch has not been pushed, so that has not happened either |
| A killed-mid-webhook test shows the payment still lands on retry | Met (in-memory database): the test makes the order update fail inside the webhook transaction, checks nothing was kept, and delivers the same event again |
| The 900-order race still has exactly one winner per round | Met on the in-memory database: 30 rounds of 30 simultaneous buyers, one winner each, every loser told "unavailable", no errors (`RACE_ROUNDS=30 RACE_BUYERS=30`). Not run on PostgreSQL, for the reason above |

To close the first line: push the branch (CI then runs both PostgreSQL jobs), or get Docker to start a
container and run `TEST_DATABASE_URL=postgres://… RACE_ROUNDS=30 RACE_BUYERS=30 npx vitest run --project integration`.

## Still open

- PostgreSQL proof of the race fixes (above).
- Mail delivery is at least once: if the server dies after the provider accepted a mail and before that is
  recorded, the mail is sent again after five minutes.
- Stripe itself is still unexercised: no Stripe account was available.
- Listing prices in euros (boundary above).
- The scheduled jobs need a scheduler in production; nothing calls them yet.

## Decisions for the owner

1. **Convert listing prices to cents too?** Not needed for correct charging; it would complete "end to end".
2. **Who receives the money alerts?** They go to `MAIL_TO`, the sales inbox. Say if finance should get them
   instead or as well.
3. **Automatic refunds** for money that arrives after an order closed are still not made: the order is
   flagged and the team is mailed. Say if they should be automatic.
