# EngineMarket: upgrade brief for Claude Code

**How to run this.** Save this file in the repo as `docs/UPGRADE.md`. Start Claude Code in the repo and say:
"Read docs/UPGRADE.md. Do Phase 0 only, then stop and report." Use a fresh session for each phase, in order.
One phase per session keeps the work reviewable and the context clean.

---

## What you are working on

EngineMarket sells BMW and Mercedes engines and engine parts to workshops and private buyers in Europe.
Next.js 16 (App Router), React 19, TypeScript, PostgreSQL with PGlite locally, next-intl, zod, plain CSS with
design tokens on the public site, a Tailwind theme in the admin, Playwright and Vitest.

It is already a careful build: per-field verification on every listing value, enquiries stored before they are
mailed, an `allocations` primary key that stops two orders holding one engine, signed webhooks, an audit log,
axe tests. Keep all of that. The job is to take it from a strong solo build to something a buyer's technical
reviewer signs off: correct when things fail, secure by default, fast, multilingual, polished and documented.
Improve in place. Do not rewrite what works.

## Ground rules (every phase)

1. **Read first:** `AGENTS.md`, `PRODUCT.md`, `README.md`, `LAUNCH_CHECKLIST.md`, `PLACEHOLDER_DATA.md`.
   Next.js 16 differs from what you remember: read the matching guide in `node_modules/next/dist/docs/` before
   you use any Next API, and check library APIs with Context7 or the find-docs skill instead of memory.
2. **Nothing unverified is shown as fact.** This is the product's core promise. Never invent reviews,
   testimonials, prices, stock counts, company details, warranties, response times or partner logos. When a
   section needs a business fact that is not set, build it so it stays hidden until the fact is entered in
   `/admin/settings`.
3. **Keep the stack.** No UI framework on the public site, no ORM. Add a dependency only when it removes real
   risk, and say why in the commit.
4. **Migrations are append-only.** New files from `0004` up; never edit `0001`–`0003`. Each must run on PGlite
   and on PostgreSQL.
5. **Every behaviour change ships with a test.** Concurrency fixes need a test that runs against real
   PostgreSQL, because PGlite runs one write at a time and hides races.
6. **Gates before every commit:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`. Report
   the real output. If something fails or could not run, say so plainly; never describe unrun checks as passing.
7. **Small conventional commits** on one branch per phase. Do not rewrite history. Do not change
   `media/originals`, the values in `data/inventory.seed.json`, or the meaning of `content/legal.en.ts`.
8. **Ask before anything irreversible** or anything that changes what a customer is charged.
9. **End each phase with a report:** what changed, test output, what is still open, decisions the owner must make.

## Skills to use (if installed; carry on without any that are missing)

| When | Skill |
|---|---|
| Any Next.js, Stripe, next-intl, zod API | `find-docs` / `context7-mcp` |
| Design direction, critique, polish, DESIGN.md | `impeccable` (PRODUCT.md is already in its format) |
| Catching generic or templated UI, final finish gate in a browser | `design-taste-frontend`, `unslop-anything` |
| Behaviour of forms, tables, dialogs, loading/empty/error states | `ui-ux-behaves`: `ui-ux`, `ui-ux-form`, `ui-ux-table`, `ui-ux-dialog`, `ui-ux-passive`, `ui-ux-active`, then `audit`, `walkthrough`, `copy-check` |
| Motion review | `design-motion-principles` |
| Admin charts | `dataviz`, `ui-ux-chart` |
| Performance, accessibility, cookies in a real browser | `chrome-devtools`, `debug-optimize-lcp`, `a11y-debugging`, `cookie-debugging` |

---

## Phase 0: baseline and engineering hygiene

- Record the baseline: run all four gates and note results.
- `npm run typecheck` fails on a fresh clone (`RouteContext` and `LayoutProps` are generated types). Make the
  script generate route types first so it passes without a prior build.
- The build downloads Manrope, Geist and Geist Mono from Google at build time. Self-host them with
  `next/font/local` so builds are reproducible and work offline and in CI.
- Validate environment variables once at boot with zod. In production, refuse to start when `SESSION_SECRET`
  is missing or short, or when `PAYMENTS_SANDBOX` is on. Remove the hard-coded fallback secrets in
  `lib/orders/service.ts`, `lib/payments/index.ts`, `lib/leads/service.ts`, `app/api/orders/route.ts`.
- Add GitHub Actions: lint, typecheck, unit, build, then the e2e suite twice (PGlite, and a PostgreSQL service
  container). Add `.nvmrc`, Prettier, a `Dockerfile` and a `docker-compose.yml` with PostgreSQL, and a
  proprietary `LICENSE`.

## Phase 1: money and order correctness (highest risk, do it carefully)

All in `lib/orders/service.ts` and `lib/payments/` unless noted. Write the failing test first for each.

1. **Lost payments.** `applyPaymentEvent` records the event in `webhook_events` before it processes it, outside
   the transaction. If processing throws, the retry is answered "duplicate" and the payment is never applied.
   Record the event and apply it in one transaction.
2. **Races.** `transition` and `applyPaymentEvent` read `orders.status` without a lock, and the "paid" update
   has no status guard. An expiry sweep can release the engine while a webhook marks the same order paid,
   leaving a paid order with no allocation. Lock the order row (`select … for update`) and guard every update
   by the expected status.
3. **Paid after close.** A customer can pay a Stripe session after the order was cancelled or expired; today
   that only writes a `paid_after_close` event. Expire the Stripe Checkout session when an order closes, and
   when money still arrives, raise it in the admin as an item needing a refund decision and mail the team.
4. **Refunds.** Send an idempotency key with the Stripe refund, make the database update and status change
   atomic, support partial refunds, and stop a partial `charge.refunded` from marking the payment fully refunded.
5. **Bank transfers.** `markPaidByTransfer` changes the order, inserts the payment and marks units sold in
   three separate steps. Make it one transaction.
6. **Money type.** Amounts are `numeric(12,2)` read into JavaScript floats. Move to integer cents end to end
   with a new migration and keep `lib/orders/pricing.ts` as the only place that does arithmetic.
7. **Mail outbox.** Order and lead mails are sent inline after the transaction; a crash loses them. Write mails
   to an outbox table in the same transaction and send from a worker with retries. Keep the "what really
   happened to each mail" view in the admin.
8. **Expiry.** Holds are released lazily when someone loads a page, with an in-memory timer per instance. Add
   a protected cron endpoint that runs the sweep and prunes `rate_events` and old `webhook_events`.
9. `newRef()` has 32 bits and no retry on a unique-key collision. Retry.

Done when: a PostgreSQL test proves each race is closed, a killed-mid-webhook test shows the payment still
lands on retry, and the existing 900-order race test still has exactly one winner per round.

## Phase 2: security

- A Content-Security-Policy with nonces (there is none today), set in `proxy.ts`; no inline script without a nonce.
- Client IP for rate limits comes straight from `x-forwarded-for`, which a caller can forge on a host that does
  not overwrite it. Add a trusted-proxy setting and use it in `lib/auth.ts`, `app/api/leads`, `app/api/orders`.
- `readBody` trusts the `Content-Length` header and the webhook route reads an unbounded body. Enforce real byte limits.
- `db/runtime.mjs` sets `rejectUnauthorized: false` for hosted databases. Verify certificates, with a CA option.
- State-changing API routes accept requests with no `Origin` header. Require `Origin` or `Sec-Fetch-Site`.
- The private order link carries its token in the query string. On first visit, exchange it for an HttpOnly
  cookie scoped to that order and redirect to a clean URL; send `Referrer-Policy: no-referrer` on order pages.
- The `staff` role exists in the schema and nothing enforces it. Define what staff may not do (settings,
  refunds, deleting listings, managing users) and enforce it in every server action.
- Admin accounts: a users screen, password change, TOTP two-factor, session list with revoke, idle timeout,
  sign-in events in the audit log.
- Privacy: a retention job for leads and hashed IPs, and an admin tool to export or erase one customer's data.
- Add `SECURITY.md`, `/.well-known/security.txt`, and `npm audit` in CI.
- Finish with a written threat model in `docs/` covering payments, the order link, admin and uploads.

## Phase 3: speed, SEO and languages

- Every public page is `force-dynamic`, so nothing is cached. Cache the catalogue, engine pages and static
  pages using the caching model in the bundled Next 16 docs, and invalidate by tag from the admin actions.
  Cart, checkout and order pages stay dynamic.
- Add Slovak, Czech and German next to English: locale routing, translated `messages/*.json`, `hreflang`,
  a sitemap per locale, localised mails. Engine reference data and legal texts stay English until a person
  translates them; mark them so. Do not machine-translate legal text.
- Structured data: an `ItemList` on the catalogue; a price in the `Offer` only when it is verified; an Open
  Graph image per engine.
- Listing photos are served from the database through Node. Keep that as the default and add an S3-compatible
  storage adapter behind the same interface.
- Privacy-friendly analytics with consent (Plausible or Umami), tracking search, enquiry sent, add to cart, order placed.
- Lighthouse budgets in CI for home, catalogue, engine page and checkout on mobile.

## Phase 4: storefront to a finished standard

Run `impeccable` critique first, then build, then finish with `design-taste-frontend` and `ui-ux-behaves:audit`.
Check every page at 360, 768, 1280 and 1920 px in a real browser.

- **Home** ends after the hero, three renders and a code list. Add how buying works, what is checked before
  dispatch, delivery, and questions and answers, all from facts already in the product. Fix the red edge halo
  on the studio renders.
- **Catalogue cards** show only maker, code and family. Add the verified facts a buyer decides on: condition,
  mileage, availability, price or "price on request". Give every photo the same stage so cut-outs and full
  photographs stop alternating. Add filters for engine family and availability.
- **Engine page:** close the empty band under the gallery on desktop, keep the main action reachable on
  phones, show related engines, show the price block when a price is verified.
- **Footer:** navigation, contact and payment methods, each shown only when set.
- **Emails** are plain text. Add branded HTML versions with a plain-text part, tested in the outbox.
- **Documents:** a PDF order confirmation and invoice, generated only once company details and VAT ID are set.
- **States:** every list, form and action has a designed empty, loading, error and success state.

## Phase 5: admin to product grade

- **Overview:** real figures over time (enquiries, enquiry-to-order rate, revenue, time to first reply, stock
  age), drawn with the `dataviz` skill. No figure that the database cannot back.
- **Inventory:** sorting, pagination, saved filters, bulk publish and archive, CSV import and export in the
  admin (today prices go in by command line only).
- **Orders and enquiries:** one timeline per record, assignment to a staff member, reply templates.
- An audit-log viewer, and the paid-after-close queue from Phase 1.
- The admin must work on a phone.

## Phase 6: trade portal (ask the owner before starting)

Workshop accounts approved from trade enquiries: magic-link sign-in, order history, saved vehicles and VINs,
trade price tiers per account, reorder. Validate EU VAT IDs against VIES. Put reverse-charge handling behind a
setting that stays off until the owner's accountant confirms the rule.

## Phase 7: handover pack

`docs/ARCHITECTURE.md` with diagrams of the order and payment state machines, decision records for the main
choices, a runbook (deploy, backup, restore, rotate secrets, incident steps), the threat model, a test report
generated from real runs, `CHANGELOG.md`, a one-command local start, and a demo mode with clearly fictional
listings that can never be published or mixed into real data. Update `LAUNCH_CHECKLIST.md` so it is true.
