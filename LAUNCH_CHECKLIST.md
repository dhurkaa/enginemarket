# Launch checklist

What is built and tested, and what still needs a person, an account or a decision before EngineMarket takes
real orders. Nothing below marked **open** may be shown to customers as done.

Status on 2026-12-10: **not ready for commercial launch**. The platform is complete in code. Its tests pass
on the embedded database (`docs/TEST_REPORT.md` is written by a real run) and, since 2026-12-10, on
PostgreSQL 17 in CI: all six jobs were green on `upgrade/phase-7` at `9f6e0e7` (81 integration tests and the
182 browser tests on PostgreSQL, the same browser tests on the embedded database, the speed budgets, the
dependency audit). Nothing has run on a hosting provider, and the business facts, legal texts and external
accounts are not confirmed.

How to operate it: [docs/RUNBOOK.md](docs/RUNBOOK.md). How it is built: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
What was skipped on the owner's decision: the trade portal (phase 6 of `docs/UPGRADE.md`).

## Built and verified in this repository

| Area | What exists | How it is verified |
|---|---|---|
| Public site | Home, inventory, engine pages, sourcing, workshops, standards, delivery, about, contact, legal, 404 | Playwright (`tests/acceptance.spec.ts`), browser passes at 360–1920 px |
| Motion | One system (`app/motion.css`, `components/reveal.tsx`, `components/use-dialog.ts`), reduced-motion aware | Playwright motion tests with and without `prefers-reduced-motion` |
| Engine information | Every published listing shows its engine family: description, technical data, output by version, factory applications, notes for fitters, sources (`content/engines.en.ts`, researched 2026-12-04). Labelled as published figures for the engine type, never as this unit's measurements; where sources disagree on a BMW type code, the page says so | Browser check of all 12 public engine pages, phone and desktop |
| Enquiries | Quote, compatibility, sourcing, trade, delivery, contact: stored first, then mailed; rate-limited, spam-trapped | Playwright journeys; API tests |
| Ordering | Cart, checkout, server-side totals, VAT from verified prices, confirmation workflow, order page with private link | `tests/journeys.spec.ts` "Direct ordering" |
| Stock | One unit = one row in `allocations` (primary key): two buyers can never hold the same engine; units locked in id order, so overlapping carts queue instead of deadlocking | Race tests in `tests/journeys.spec.ts`; on PostgreSQL 18 also 900 simultaneous orders in 30 rounds (one unit, a shared pair in opposite cart order, a shared triple in random order): exactly one winner per round, every other buyer told, no errors |
| Payments | Stripe Checkout integration (hosted, signed webhooks, idempotent), bank transfer, refunds | Sandbox journey; unit tests for signatures; **live Stripe not exercised** |
| Reviews | Buyers review an order once it is marked delivered, from their private order link (one per order, with consent); the delivered mail invites them. Nothing shows until the team publishes it in `/admin/reviews`; a review not published needs one of four reasons, which the buyer sees. Published reviews on `/reviews`, the home page (only once there is one) and a rating line on engine pages, with the rules they are collected by. Buyers can take theirs down. No invented or imported reviews | Playwright "after delivery the buyer reviews the order…"; unit tests for the review form |
| Admin | Inventory with per-field verification, photos, publishing rules; orders (confirm, paid, ship, deliver, cancel, refund); enquiries; settings | Playwright admin journeys |
| Audit | Every inventory change, order transition, settings and team change in `audit_log` / `order_events`; Admin → Audit shows and filters the log (owner, administrator, finance) | `tests/admin-team.spec.ts`, `tests/integration/admin.test.ts` |
| Backups | `npm run db:backup` / `db:restore` (PGlite), `pg_restore` (PostgreSQL, steps in `docs/RUNBOOK.md`, section 3) | Verified 2026-12-03. PGlite: restore into an empty folder (identical row counts), refusal to overwrite, pruning. PostgreSQL 18 (`pg_dump`): restore into a new database and in place over a deliberately damaged copy, both identical to the original in every table, row for row (content hash); pruning. Schedule **open** |
| Errors | JSON error lines + optional `ERROR_WEBHOOK_URL` (`instrumentation.ts`) | — |
| Speed | Budgets for home, catalogue, an engine page and checkout in `lighthouse-budgets.json`; `npm run lighthouse` fails when a median of three runs misses one | The latest measured figures are in `docs/TEST_REPORT.md` when it was generated with `--lighthouse`, and in `docs/reports/` per phase. Measured on a development machine, never on the hosting |
| Accessibility | axe-core, WCAG 2.2 AA + best practices, phone and desktop, dialogs and drawers open | `tests/a11y.spec.ts`: no violations; Lighthouse accessibility 99–100 |
| Database | PostgreSQL code path (`DATABASE_URL`, `pg` driver, advisory-locked migrations) | Verified 2026-12-03 on a local PostgreSQL 18.7 with password (SCRAM) login: `db:setup` (a second run changes nothing), four migrators at once (fixed: the second crashed), the full e2e suite (79/79), the site served from a restored backup. **Still open**: one run against the hosting provider's own database (TLS, connection pooler, limits) — see README, "run the browser journeys against PostgreSQL" |
| Languages | English, Slovak, Czech, German: addresses, texts, mails, documents, search-engine alternates | `tests/locale.spec.ts` crawls every page in every language; `npm run messages:check`. **The translations are the developer's, unread by native speakers** |
| Mail | Every mail is stored with the change it reports, delivered after it, retried six times, and its outcome shown to staff; text and HTML parts | `tests/integration/orders.test.ts`, `tests/unit/mail-html.test.ts`. **Never sent to a real mailbox or read in a real mail program** |
| Order documents | Order confirmation and invoice as PDF in four languages; invoice stored as issued, numbered without gaps | `tests/integration/documents.test.ts`, `tests/unit/documents.test.ts`. **Not read by an accountant; not opened in Adobe Reader or printed.** No credit notes |
| Admin as a team tool | Figures and charts, bulk actions, price import and export, assignment, timeline with replies and notes, saved filters, reply templates, audit viewer | `tests/admin-team.spec.ts`, `tests/integration/admin.test.ts`. Driven in the browser as owner only; other roles are covered by the permission tests |
| Caching | The data behind public pages is cached and dropped when it changes | `tests/caching.spec.ts` |
| Photo storage | Database by default; S3-compatible storage with `MEDIA_STORE=s3` | `tests/unit/storage.test.ts` against a stand-in. **No real bucket has been used** |
| Usage statistics | Off by default; Plausible or Umami after the visitor agrees, no provider script, no cookie | `tests/analytics.spec.ts` against a stand-in. **No real account has been used** |
| Demo mode | `npm run demo`: six invented listings, in memory, sealed off from real data in three ways | `tests/demo.spec.ts` (including three starts that must be refused), `tests/integration/demo.test.ts` |
| Local start | `npm run local`: from a fresh clone to a running shop | The preparation step was tried in an empty folder, twice. **The whole command has not been run on a second machine** |
| Handover | `docs/ARCHITECTURE.md`, `docs/decisions/`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`, `CHANGELOG.md`, `docs/TEST_REPORT.md` (`npm run test:report`) | The test report is generated from a run; the others are written by hand and were checked against the code on 2026-12-10 |

## Open: needs verification (nobody has done these yet)

Things the code is built for and the tests imitate, but that have not happened for real. None needs a
decision; each needs someone to do it once and write down the result.

- [x] **CI on PostgreSQL.** Done 2026-12-10: migrations 0001 to 0011, the stock races, the invoice numbering
      and the browser journeys ran green on a PostgreSQL 17 service (`upgrade/phase-7`, `9f6e0e7`). The first
      runs found three faults in tests and one in the CI set-up, none in the shop (`docs/reports/phase-7.md`).
      The branches of phases 3 to 5 stay red on GitHub for those reasons; the fixes are on phase 7 only.
- [ ] **A deployment.** Nothing has run on a hosting provider; the Docker image has never been built. Do the
      first one on staging and correct `docs/RUNBOOK.md` where it was wrong.
- [ ] **Stripe in test mode**, end to end with a refund (also listed under accounts below).
- [ ] **A real mail provider**: one order's mails received and read in Outlook, Gmail and Apple Mail.
- [ ] **A real bucket**, if `MEDIA_STORE=s3` is wanted: upload, view and delete one photo.
- [ ] **A real statistics account**, if statistics are wanted.
- [ ] **Other browsers.** The browser tests run in Chromium only: walk one order in Safari and Firefox.
- [ ] **`npm run local` on a second machine**, from a fresh clone.
- [ ] **Roles in the browser.** Sign in once as each of sales, warehouse and finance and try the daily work.
- [ ] **A rehearsal of the runbook**: one restore, one secret rotation (`JOBS_SECRET` is the harmless one).

## Open: needs the business

- [ ] **Company identity** for the imprint, invoices and the About page: registered name, address, register
      number, VAT ID, managing director → `/admin/settings` → Company. The imprint is incomplete without it.
- [ ] **Contact details**: confirm `sales@enginemarket.eu` exists; add phone and opening hours if they should show.
- [ ] **Prices**: for every listing that may be sold online, a fixed price marked *verified*, with VAT included
      or not and the rate, also marked *verified*. Until then listings are quoted by hand (correct behaviour).
      Fastest way: fill `stock-prices.csv` (one row per published listing; regenerate with
      `npm run inventory:prices -- --template stock-prices.csv`), then `npm run inventory:prices -- stock-prices.csv`
      to check and `--apply` to write. The same sheet can be exported and imported in the admin (Inventory →
      Export CSV / Import prices), where every row's effect is shown before anything is written. Four listings are lots of several parts (B58B30A, N55B30A, N54B30A, N52B30A
      crankshafts): one order buys the whole lot, so price them as a lot or leave them on quote.
- [ ] **VAT handling**: Slovak standard rate (23 %) is used for delivery; confirm. Cross-border B2B orders with
      an EU VAT ID are held for manual confirmation (reverse charge is **not** applied automatically) — confirm the
      accountant's rule. All stock is new, 0 km (confirmed by the business 2026-12-04), so the second-hand margin
      scheme should not apply; confirm.
- [ ] **Delivery prices** per country, confirmed with the carrier → `/admin/settings` → Ordering. Countries
      without a price are confirmed by hand per order.
- [ ] **Warranty, returns and grading**: the grade texts on /standards are descriptive only; the page says so.
      Confirm the real policy before setting `GRADES_CONFIRMED=true` or promising any cover.
- [ ] **Engine information**: the family figures come from published sources, several of them secondary. Check
      each listing's type code and part number against ETK / EPC, especially which BMW B58 code (A/B/C) and N63
      generation each unit is, and correct `content/engines.en.ts` where the documents differ.
- [ ] **Listing review**: `PLACEHOLDER_DATA.md` lists what is unconfirmed per listing. In particular
      **em-0002 (B58B30A)** is listed as *components* (cylinder heads, crankshafts, blocks in the photographs), not
      as an engine — confirm with the supplier. em-0018 and em-0025 are held in *review*.
- [ ] Decide to switch **direct ordering** on (`/admin/settings` → Ordering). It is off by default.

## Open: needs legal review

- [ ] Terms of sale, privacy policy, cookie notice, imprint (`content/legal.en.ts`, all marked draft on the site).
      The terms now describe online ordering, holds, card and transfer payment; a lawyer must confirm them,
      including the consumer withdrawal right for distance sales of used engines.

## Open: needs accounts and configuration (production)

- [ ] **Hosting** with Node 20.9+ and a **PostgreSQL** database (`DATABASE_URL`). PGlite is for development or a
      single server only. Run `npm run db:setup` once.
- [ ] `SESSION_SECRET` (long random), `NEXT_PUBLIC_SITE_URL`.
- [ ] **Mail**: Resend or SMTP, verified sender domain (SPF, DKIM), `MAIL_FROM`, `MAIL_TO`. Until then every mail
      is printed to the log and the admin shows "not sent".
- [ ] **Stripe** (accepts Slovak merchants, subject to their own onboarding): account activation,
      `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, webhook endpoint `/api/payments/webhook/stripe` with the events
      listed in `.env.example`. Then one real low-value test payment and refund end to end. Alternatives if
      preferred: Comgate, GoPay, Tatra banka — they would need their own adapter in `lib/payments/index.ts`.
- [ ] **Bank account** for transfers → `/admin/settings` → Bank transfer.
- [ ] Make sure `PAYMENTS_SANDBOX` is **not** set in production.
- [ ] **Database encryption**: for a database reached over the internet add `?sslmode=verify-full` to
      `DATABASE_URL`. The server's certificate is always verified; if the provider signs with its own authority
      (Supabase, RDS, a self-hosted server) put its CA certificate in `DATABASE_CA_CERT`. A connection that used
      to work without verification will now be refused until this is done.
- [ ] **Security contact**: set `SECURITY_CONTACT` to a mailbox someone reads, switch on GitHub private
      vulnerability reporting, and decide who answers reports (`SECURITY.md`).
- [ ] **Invoices**: enter the company's legal name, full address and VAT ID in Admin → Settings (documents do
      not exist without them), then have the accountant read a sample invoice and order confirmation: layout,
      wording in each language, the numbering series (`<year>-0001` onwards), and whether the shop or the
      accounting system issues invoices. A refund needs a credit note, which the shop does not produce.
- [ ] **Mails in real mail programs**: place a test order and read the mails in Outlook, Gmail and Apple Mail.
- [ ] **Translations**: have the Slovak, Czech and German texts (`messages/sk.json`, `cs.json`, `de.json`) and
      the customer mails (`content/mails.ts`) read by a native speaker each. They were written by the developer.
      Legal texts and engine reference information are English only and marked so on the site; a legal text
      needs a qualified translator.
- [ ] **Cookie notice**: `content/legal.en.ts` lists what the site stores in the browser and must be brought up
      to date by whoever reviews the legal texts. Since it was written the site also sets `em_order` (strictly
      necessary: lets the browser that opened an order link keep seeing that order, 30 days, HttpOnly). If
      usage statistics are switched on it must also describe them: the notice promises this ("If analytics are
      added, we will ask for your consent first… and list each cookie here"). The statistics set no cookie;
      the visitor's yes or no is kept in the browser's local storage (`em_consent`) for a year.
- [ ] **Usage statistics** (optional): choose Plausible or Umami, create the site there, set
      `ANALYTICS_PROVIDER`, `ANALYTICS_HOST`, `ANALYTICS_SITE`. Update the cookie notice first (above).
- [ ] **Customer data requests**: decide who handles "what do you hold about me" and "delete my data" requests
      (Admin → Customer data), and with the accountant how long paid orders are kept as accounting records.
- [ ] **Scheduler**: every 10 minutes `POST /api/jobs/all` with `JOBS_SECRET` (or `npm run jobs`). Without it
      holds are not released, lost payment notifications are not recovered and failed mails are not retried.
- [ ] **Backups**: schedule `npm run db:backup` daily (cron or host scheduler) to storage outside the server, and
      switch on the database provider's point-in-time recovery. Do one test restore (`docs/RUNBOOK.md`).
- [ ] **Monitoring**: point `ERROR_WEBHOOK_URL` (or the host's log drain) at an alerting service.
- [ ] **Admin**: create real accounts with `npm run admin:create`, remove `ADMIN_BOOTSTRAP_*`.
- [ ] Domain, HTTPS, and `NEXT_PUBLIC_NOINDEX=true` on staging only.

## Before the first real order

1. One listing with a verified price and VAT, published, in stock.
2. Ordering on, a delivery price for at least the home country.
3. Place an order on the live site with a real card for a small amount, check the webhook marks it paid, the
   emails arrive, then refund it from the admin and check the provider shows the refund.
