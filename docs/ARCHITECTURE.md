# Architecture

How EngineMarket is put together, for whoever maintains it next. It describes the code as it is; where a
statement here and the code disagree, the code is right and this file needs fixing. The reasons behind the
main choices are in [decisions/](decisions/); how to run it is in [RUNBOOK.md](RUNBOOK.md); what can go wrong
on purpose is in [THREAT_MODEL.md](THREAT_MODEL.md).

## 1. One application

EngineMarket is a single Next.js 16 application (App Router, React 19, TypeScript). There is no separate API
service, queue or worker: one Node process serves the storefront, the admin, the JSON endpoints and the
scheduled jobs, and talks to one PostgreSQL database.

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| P[proxy.ts]
  P --> S["Storefront<br/>app/(site)"]
  P --> A["Admin<br/>app/admin"]
  B -->|JSON, forms| API["app/api"]
  S & A & API --> L["Services<br/>lib/"]
  L --> DB[("PostgreSQL<br/>or embedded PGlite")]
  L -.->|outbox| M["Mail provider<br/>Resend or SMTP"]
  L -.->|checkout, refunds| PAY["Stripe<br/>or the sandbox"]
  PAY -.->|signed webhook| API
  CRON["Scheduler"] -.->|"POST /api/jobs/…<br/>with JOBS_SECRET"| API
  L -.->|optional| S3["S3-compatible bucket"]
```

Solid lines are in-process calls; dotted lines leave the machine and are optional or configurable.

| Layer | Where | What it may do |
|---|---|---|
| Edge of every request | `proxy.ts` | Sends signed-out admin requests to the sign-in page; reads the language from the address (`/sk/…`) and rewrites to the route without it; makes the per-request script nonce and the Content Security Policy; turns a mailed order link (`?t=…`) into a cookie |
| Pages | `app/(site)`, `app/admin/(panel)` | Server components. Read through services, render. No SQL, no business rules |
| Endpoints and actions | `app/api/*`, `app/admin/*-actions.ts`, route handlers under pages | Check origin and permission, validate input (zod), call one service function, answer |
| Services | `lib/` | All rules and all SQL. `lib/orders/service.ts` (orders, payments, refunds), `lib/inventory/*` (listings), `lib/leads/service.ts` (enquiries), `lib/reviews`, `lib/documents`, `lib/admin/*`, `lib/privacy.ts` |
| Database access | `lib/db.ts`, `db/runtime.mjs` | One `query` / `transaction` interface over `pg` (PostgreSQL) or PGlite (embedded, for development, tests and the demo). No ORM |
| Schema | `db/migrations/0001…0011` | Plain SQL, append-only, applied in order under an advisory lock; each must run on both databases |

Two things are deliberately **not** in the stack: a UI framework on the storefront (hand-written CSS in
`app/*.css`; the admin uses Tailwind utilities) and an ORM.

## 2. Data

Twenty-seven tables. The ones that matter for understanding the flows:

```mermaid
erDiagram
  engines ||--o{ engine_photos : has
  engines ||--o{ engine_fitments : "fits"
  engines ||--o| allocations : "held by at most one"
  orders ||--|{ order_items : contains
  orders ||--o{ allocations : holds
  orders ||--o{ payments : "paid by"
  payments ||--o{ refunds : "refunded by"
  orders ||--o{ order_events : history
  orders ||--o| invoices : "invoiced once"
  orders ||--o| reviews : "reviewed once"
  leads ||--o{ lead_notes : "notes and replies"
  leads ||--o{ lead_events : "status changes"
  leads ||--o{ reservations : "quote holds"
  reservations ||--o| allocations : holds
  admin_users ||--o{ admin_sessions : "signed in as"
  admin_users ||--o{ saved_filters : saved
```

- **`engines`** is a listing: one sellable unit (or one lot of parts). Every fact a visitor may see has a
  verification state in `field_status` (`verified`, `client_stated`, `reference`, `pending`, `flagged`); only
  the first three are shown. `is_example` marks invented records that are never public; `is_demo` marks the
  demo's listings (section 9).
- **`allocations`** has `engine_id` as its primary key. A row means "this unit is held", by an order or by a
  quote hold. The primary key is the whole stock guarantee: two buyers cannot both hold one engine, whatever
  the timing.
- **Money is integer cents** everywhere (`*_cents`), since migration 0005.
- **`mail_outbox`** holds every mail before it is sent (section 6). **`audit_log`** holds who changed what in
  the admin; **`order_events`** is an order's own history.
- **`settings`** is a small key-value table for what the owner edits: contact details, company details, bank
  account, ordering switches and delivery prices.

## 3. The order state machine

`orders.status` has eight values. Every change goes through `lib/orders/service.ts`, inside a transaction that
first locks the order's row, and writes an `order_events` row and the mails in that same transaction.

```mermaid
stateDiagram-v2
  [*] --> pending_confirmation: placed, something needs a person
  [*] --> awaiting_payment: placed, nothing to confirm
  pending_confirmation --> awaiting_payment: staff confirm fit and delivery price
  awaiting_payment --> paid: payment succeeded / transfer recorded
  paid --> shipped: handed to the carrier
  shipped --> delivered: marked delivered
  pending_confirmation --> cancelled: buyer or staff cancel
  awaiting_payment --> cancelled: buyer or staff cancel
  pending_confirmation --> expired: hold ran out
  awaiting_payment --> expired: hold ran out
  expired --> paid: paid late and the units are still free
  paid --> refunded: refunded in full
  shipped --> refunded: refunded in full
  delivered --> refunded: refunded in full
  cancelled --> [*]
  expired --> [*]
  delivered --> [*]
  refunded --> [*]
```

What the diagram cannot show:

- **Why an order starts in `pending_confirmation`.** `orders.confirm_reasons` lists them: the shop is set to
  confirm every order by hand (`ordering.confirmBeforePayment`), there is no confirmed delivery price for the
  country, or the VAT treatment needs a decision (a business abroad with a VAT ID, or a private buyer abroad
  when the shop is set to confirm those). Until staff confirm, no total exists and
  nothing can be paid.
- **Holds.** Placing an order takes an `allocations` row for each unit and sets `expires_at`
  (`ordering.holdHours`, 72 by default). Cancelling, expiring and a full refund with "restock" release them.
  Paying marks the units `sold`.
- **A partial refund does not change the status.** The order stays `paid`, `shipped` or `delivered`, and
  `refunded_total_cents` grows.
- **Money that arrives when it should not.** A payment for a cancelled order, a second payment, an amount
  that does not match: the order's status is left alone and the order is **flagged** in `orders.attention`
  (`refund_due`, `duplicate_payment`, `payment_mismatch`, `refund_failed`, `refund_unknown`). Flagged orders
  are the first row of the admin overview, and the team is mailed. A person decides; nothing is refunded
  automatically.
- **Who may do what** is in `lib/permissions.ts`: confirming and cancelling need `orders.manage`, recording a
  transfer `payments.record`, refunding `payments.refund`, shipping and delivering `orders.fulfil`.

## 4. The payment state machine

One order can have several `payments` rows (a buyer can open the card page more than once), but at most one
that is open, and at most one that succeeds without a flag being raised.

```mermaid
stateDiagram-v2
  [*] --> pending: card page opened
  [*] --> succeeded: bank transfer recorded by staff
  pending --> succeeded: provider says paid, amount and currency match
  pending --> failed: provider says failed / could not be opened
  pending --> expired: the order expired
  pending --> cancelled: the order was cancelled
  pending --> superseded: a newer card page replaced it
  succeeded --> partially_refunded: part refunded
  partially_refunded --> partially_refunded: more refunded
  succeeded --> refunded: all refunded
  partially_refunded --> refunded: the rest refunded
```

- **The provider is behind an interface** (`lib/payments/index.ts`): `stripe` (hosted Checkout) and `sandbox`
  (a local page that takes no money, refused in production). Both sign their webhooks; the handler verifies
  the signature before reading the body.
- **Each provider event is applied exactly once.** Its id is inserted into `webhook_events` in the same
  transaction as its effect; a repeat finds the row and does nothing. If the transaction fails, neither is
  kept and the provider's retry is applied in full.
- **A webhook is not trusted for the amount.** "Paid" counts only if the amount and currency match what the
  order costs; otherwise the order is flagged `payment_mismatch` and stays unpaid.
- **Refunds** (`refunds` table: `pending`, `succeeded`, `failed`) are claimed in the database first, then sent
  to the provider with an idempotency key, then settled. A refund whose answer was lost is flagged
  `refund_unknown` rather than retried blindly.
- **Reconciliation.** The scheduled `reconcile` job asks the provider about payments that have been `pending`
  for a while, so a lost webhook cannot leave a paid order looking unpaid.
- **Live card payments stay off** until a live key **and** `PAYMENTS_LIVE=true` are both set.

## 5. A request, end to end

Placing an order (`POST /api/orders`):

1. `proxy.ts` is not involved (API paths are excluded); `next.config.ts` gives `/api` a `default-src 'none'`
   policy.
2. The route checks the request is same-origin, the spam trap and the per-address limit, and validates the body.
3. `placeOrder` reads the settings, then in **one transaction**: locks the listings in id order (so two carts
   holding the same two units cannot deadlock), re-checks each is public, in stock and priced, computes the
   totals on the server from the stored prices (the total the browser showed is only compared: a difference
   refuses the order), inserts the
   order, its items and the allocations, writes the event and queues the mails.
4. After the commit the mails are delivered (section 6), public caches are invalidated (section 7) and the
   response sets the order's cookie.

Everything a decision depends on is read from the database inside the transaction, never from a cache or the
request.

## 6. Mail

A mail is written into `mail_outbox` **in the transaction of the change it reports**, so it cannot be lost
between the two. Delivery happens after the commit and again from the `mail` job until it succeeds or runs out
of attempts (6, with growing waits). The final outcome is written back to the order's history or the enquiry.

- Texts per language are in `content/mails.ts`; a customer is written to in the language they ordered in.
- The plain text is the mail. The HTML part is built from it at delivery (`lib/mail-html.ts`) and adds
  nothing.
- Without a provider configured nothing is sent: the mail is recorded as "not sent" and the admin says so.

## 7. Rendering and caching

Every page is rendered per request, because each response carries its own script nonce for the Content
Security Policy and a nonce cannot be stored in a prebuilt page ([decision 4](decisions/0004-nonce-csp-and-data-cache.md)).
What is cached is the **data** behind public pages (`lib/cache.ts`: `unstable_cache` with tags `inventory`,
`reviews`, `settings`), invalidated by the function that changes it and, as a safety net, after 60 seconds.

Two consequences to keep in mind:

- The cache is on disk beside the build. **One build directory serves one database.** Do not start two
  servers with different databases from the same `.next` folder (demo mode switches the cache off for exactly
  this reason).
- A change made directly in the database, not through the application, can take up to 60 seconds to show.

## 8. Languages

English has no prefix (`/engines`); Slovak, Czech and German live under `/sk`, `/cs`, `/de`. `proxy.ts` strips
the prefix and passes the language in a request header; there is no `[locale]` folder. Every internal link
goes through `lp()` (`i18n/server.ts`, `i18n/link.ts`). Texts are in `messages/<locale>.json`; the legal texts
and the engine reference data are English only and marked so on the page.

## 9. Demo mode

`npm run demo` runs the shop on six invented listings (`data/demo.seed.json`) in an in-memory database. Three
independent things keep fictional listings away from real data ([decision 7](decisions/0007-demo-mode.md)):
the mode refuses to start with a PostgreSQL database, a payment or mail provider, or in production; the demo
seeder refuses a database that holds a real listing; and the schema requires every demo listing to be an
example record, which is never public outside demo mode.

## 10. Scheduled work

`POST /api/jobs/<name>` with `Authorization: Bearer $JOBS_SECRET` (`lib/jobs.ts`; `npm run jobs` calls it).
Every job is safe to run twice at once.

| Job | What it does |
|---|---|
| `expire` | Closes orders whose hold ran out and releases their units |
| `reconcile` | Asks the payment provider about payments still pending |
| `mail` | Retries mails that have not been delivered |
| `retention` | Deletes what is no longer needed: old rate-limit rows, expired sessions, handled webhook ids and delivered mails after 90 days, spam enquiries after 30; blanks stored address hashes |
| `all` | The four above |

## 11. Where to look

| To change… | Start in |
|---|---|
| What a listing shows and when it may be public | `lib/inventory/rules.ts`, `lib/inventory/repo.ts` |
| Prices, VAT, totals | `lib/orders/pricing.ts`, `lib/orders/eligibility.ts` |
| An order transition or a mail it sends | `lib/orders/service.ts`, `lib/orders/mails.ts` |
| A payment provider | `lib/payments/index.ts` (one object per provider) |
| Who may do what in the admin | `lib/permissions.ts` |
| Security headers | `lib/csp.ts`, `proxy.ts`, `next.config.ts` |
| A text on the site | `messages/en.json` and its three siblings (`npm run messages:check`) |
| What the environment must contain | `lib/env.ts`, `.env.example` |
| The schema | a new file in `db/migrations/` (never edit an existing one) |

## 12. Tests

| Kind | Where | Runs on |
|---|---|---|
| Unit | `tests/unit` | Pure functions: prices, permissions, security helpers, texts, PDF writer, charts |
| Integration | `tests/integration` | The real services against a real database engine: PGlite in memory, or PostgreSQL with `TEST_DATABASE_URL` |
| Browser | `tests/*.spec.ts` | A production build with an in-memory database and the payment sandbox, in Chromium |
| Budgets | `scripts/lighthouse.mjs` | Lighthouse on four pages, mobile emulation |

`npm run test:report` runs them and writes [TEST_REPORT.md](TEST_REPORT.md) from the results.
