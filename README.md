# EngineMarket

Engines and engine components for workshops and private buyers across Europe: a catalogue searchable by
engine code with the client's own photographs, enquiries that are stored before anything is emailed, direct
ordering of verified stock with card or bank-transfer payment, and an admin to run all of it.

Next.js 16 (App Router) · React 19 · TypeScript · PostgreSQL (PGlite locally) · next-intl · zod ·
Playwright · Vitest. No UI framework: plain CSS with design tokens.

> **Not launch-ready until the business facts are confirmed.** See [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md)
> for what is built and what needs a person, an account or a decision, and
> [PLACEHOLDER_DATA.md](PLACEHOLDER_DATA.md) for what in the seed data is unconfirmed.

## Run it

Node 20.9 or newer, npm.

```bash
npm run local                 # http://localhost:3000
```

That one command installs the dependencies if they are missing, writes `.env.local` if there is none (a
random session secret, the payment sandbox, and an admin account whose generated password it prints once)
and starts the development server. The database is an embedded one in `.data/pglite`, created and filled
with the stock list on the first request. It never overwrites an existing `.env.local`. By hand, the same is
`npm install`, `cp .env.example .env.local`, `npm run dev`.

To show the shop without real stock: `npm run demo` (see [Demo mode](#demo-mode)).

| Command | What it does |
|---|---|
| `npm run local` · `-- --port 3001` · `-- --prepare` | Everything needed, then the development server · on another port · stop before starting it |
| `npm run demo` | The shop on six invented listings, in memory (see below) |
| `npm run dev` | Development server on port 3000 |
| `npm run build` / `npm run start` | Production build / serve it |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript (generates the route types first, so it passes on a fresh clone) |
| `npm run format` · `npm run format:check` | Prettier: write · check (CI runs the check) |
| `npm test` | Vitest: unit tests (`tests/unit`) and the order and payment integration tests (`tests/integration`, in-memory database; set `TEST_DATABASE_URL` to run them on PostgreSQL) |
| `npm run test:report` · `-- --lighthouse` · `-- --no-e2e` | Runs every check and writes `docs/TEST_REPORT.md` from the results · with the speed budgets · without the browser tests |
| `npm run test:e2e` | Browser journeys (Playwright, `tests/*.spec.ts`). Builds and starts its own server on port 3100 with an in-memory database, the payment sandbox and a test admin, so nothing touches your data |
| `npm run db:setup` · `db:migrate` · `db:seed` | Database: migrate and seed / migrate / add missing seed listings |
| `npm run admin:create -- you@company.eu` | Create or reset an admin account |
| `npm run inventory:prices -- --template sheet.csv` · `-- sheet.csv [--apply]` | Write a price sheet (one row per published listing) · read it back: a complete row sets a verified price and VAT and puts the unit in stock. Dry run unless `--apply` |
| `npm run db:backup` · `npm run db:restore -- <file>` | Backups (pg_dump for PostgreSQL, a data-dir archive for PGlite) |
| `npm run media:build` · `npm run media:cutouts` | Rebuild listing photos from `media/originals` · cut photos out of their white backdrop for the dark stages |

With Docker: `cp .env.example .env`, set `SESSION_SECRET`, then `docker compose up --build` starts PostgreSQL
and the application on http://localhost:3000. Node version: see `.nvmrc`.

Fonts (Manrope, Geist, Geist Mono) are served from `app/fonts`; a build fetches nothing from the network.

Playwright uses the installed Google Chrome (`channel: "chrome"`); without Chrome run
`npx playwright install chromium` once and set `PW_CHANNEL=""`.

To run the browser journeys against PostgreSQL instead (a staging database, never production), point
`DATABASE_URL` at a new empty database, then `npm run db:setup` and `npm run test:e2e`. The suite expects the
seed state, so use a fresh database for every run. PGlite runs one write at a time; only PostgreSQL shows real
concurrency (the stock race tests, the migration lock), so run it this way before a release.

## Where things live

```
app/(site)/            public pages: home, engines (+ [slug]), sourcing, workshops, standards, delivery, about, reviews,
                       contact, cart, checkout, orders/[ref] (private order page, with open/ and action/ routes),
                       pay/sandbox, legal/[doc]
app/admin/             admin: overview, inventory editor, orders, enquiries, reviews, settings, team, security,
                       customer data (server actions in actions.ts, order-actions.ts, review-actions.ts,
                       security-actions.ts and privacy-actions.ts; every one checks a permission)
app/api/               leads (all enquiry forms), suggest (code finder), stock, cart, orders,
                       payments/webhook/[provider], payments/sandbox, jobs, health
proxy.ts               runs before every page: Content Security Policy with a per-request nonce, the admin
                       sign-in redirect, and the hand-over of a mailed order link to its cookie
app/site.css           design tokens, layout, pages        app/motion.css      the one motion system
app/components.css     finder, dialogs, drawers, forms     app/commerce.css    cart, checkout, orders
components/            UI; client components only where interaction needs them
lib/inventory/         listings: repo (SQL), rules (what the public may see), groups (catalogue filters),
                       cars (search by car: "340i", "G30", "C 43" -> the engine it was built with)
lib/orders/            pricing (pure, in cents), eligibility, service (orders, allocation, payments), mails
lib/payments/          Stripe Checkout + sandbox providers, signature checks, webhook processing
lib/leads/             enquiry intake: store, then mail; rate limit, duplicate fold, spam trap
lib/reviews/           buyer reviews: written after delivery from the order link, published by the team
lib/settings.ts        business settings edited in /admin/settings (contact, company, bank, ordering)
lib/media.ts           listing photos: checked, re-encoded, kept in the database or (MEDIA_STORE=s3) in
                       S3-compatible object storage through lib/storage/s3.ts; served from /media/<id>
lib/csp.ts, lib/api.ts browser-side protections: the page policy, the same-origin check for API writes
lib/privacy.ts         one customer's data: find, export, erase (rules at the top of the file)
db/migrations/         SQL schema, append-only (0001 inventory, leads, admin; 0002 orders, payments, settings;
                       0003 reviews; 0004 hardening; 0005 cents and mail outbox; 0006 privacy; 0007 photo
                       storage; 0008 languages; 0009 invoices; 0010 admin team tools; 0011 demo listings)
docs/                  ARCHITECTURE (with the order and payment state machines), decisions/, RUNBOOK,
                       THREAT_MODEL, TEST_REPORT (generated), reports/ (one per upgrade phase)
data/                  seed inventory, media manifest, cut-out index
media/                 the client's original photographs (inputs to media:build)
public/engines, public/cutouts, public/brand    the photographs as served
public/renders         AI studio renders and the hero film (home page only, labelled; see PLACEHOLDER_DATA.md)
messages/en.json       every word on the public site (next-intl)
content/legal.en.ts    terms, privacy, cookies, imprint (drafts for legal review)
content/engines.en.ts  engine family reference shown on each engine page (published figures, with sources)
content/cars.en.ts     the cars each family was fitted to, for the car search; tests/unit/cars.test.ts fails if
                       an entry is not in engines.en.ts, so the search never claims a fit the sources do not
tests/                 Playwright suites; tests/unit for Vitest
```

## How the important parts work

**Inventory and verification.** Every value a buyer could rely on (code, kind, mileage, condition, price,
VAT, fitment…) carries its own status: verified, supplier's statement, manufacturer figure, pending or
flagged. Pending and flagged values never reach a public page; the others are shown with their source. A
listing cannot be published with an unverified code or kind, an example record, or a fixed price that is not
verified, and a published listing that breaks these rules is taken back to review.

**Enquiries.** Quote, compatibility, sourcing, trade account, delivery and contact forms post to `/api/leads`.
Each lead is stored first, then mailed to `MAIL_TO` with a copy to the customer; the admin shows what really
happened to each mail. Six per address per ten minutes, a hidden trap field and a minimum fill time.

**Ordering.** Off until switched on in `/admin/settings`, and only for listings that are published, in stock,
with a verified price and verified VAT. The cart is a cookie of engine ids. At checkout the server prices
everything from the database (in cents, `lib/orders/pricing.ts`) and holds the units in one transaction
through the `allocations` table, whose primary key makes it impossible for two orders to hold the same
engine. If the fit must be checked, delivery to that country has no confirmed price, or a foreign business
gives a VAT ID, the order waits for the team (`pending_confirmation`) and nothing is charged until the admin
confirms it. Unpaid orders release their units when the hold runs out.

**Reviews.** When the team marks an order delivered, the buyer is mailed a thank-you with their order link,
where they can rate the order once (`reviews` table, one row per order). Nothing is public until the team
publishes it in `/admin/reviews`; holding one back needs one of four stated reasons (personal data, offensive,
not about the order, buyer's request), and a low rating is not one of them. `/reviews` shows the published
reviews with the rules they are collected by, as EU consumer law requires. There is no review markup for
search engines: Google ignores a shop's own reviews of itself.

**Money.** Every amount on an order, payment or refund is a whole number of cents, in the database
(`*_cents` integer columns) and in the code. Listing prices are entered in euros and become cents in one
place, `lib/orders/pricing.ts`, which also holds the only arithmetic done on money outside SQL.

**Mail.** Order and enquiry mails are written to `mail_outbox` in the same transaction as the change they
report and delivered straight after it (`lib/outbox.ts`). A mail the provider refuses is retried with a
growing wait, up to six attempts; `POST /api/jobs/mail` (part of `/api/jobs/all`) drives the retries. The
admin shows what happened to each mail on the order or enquiry.

**Payments.** Card payments go through Stripe Checkout (hosted page; no card data here). Webhooks are
verified by signature and applied idempotently (`webhook_events`); an amount that differs from the order is
never treated as paid. Bank transfers are marked received by the team. Refunds go back through Stripe or are
recorded for transfers. `PAYMENTS_SANDBOX=true` swaps Stripe for a local test page with signed webhooks, for
development and the automated tests only.

**The order link.** A buyer has no account; the link in their mail carries a secret. Opening it stores the
secret in a cookie that scripts cannot read and that the browser sends only to that order's addresses, then
redirects to the same address without it (`proxy.ts` → `orders/[ref]/open`). The buyer who places an order
gets the cookie directly. Order pages send no referrer and are never cached or indexed.

**Caching.** Pages are rendered for every request (each carries its own script nonce), but the database
work behind the public ones is kept: the catalogue, engine pages, reviews and contact details are read through
`lib/cache.ts` and answered from memory until something changes them. Every change of public data (an admin
edit, an order taking or releasing a unit, a payment, a review being published) drops the matching entries
straight after its transaction, and every entry ends after 60 seconds regardless. Only questions made of
known values are kept; a typed search never is. Cart, checkout, order pages and every write ask the database
itself. `GET /api/health` with the jobs secret shows how many statements the server has sent, which is how
`tests/caching.spec.ts` proves a repeat view costs none.

**Search engines and link previews.** `lib/seo/structured.ts` writes the structured data: a product per
engine (with an offer only when its price is verified) and the item list of each catalogue page. Every engine
has its own share image (`engines/[slug]/opengraph-image.tsx`).

**Usage statistics.** Off unless `ANALYTICS_PROVIDER` (Plausible or Umami), `ANALYTICS_HOST` and
`ANALYTICS_SITE` are set. Visitors are asked once, with two equal answers; nothing is sent before a yes, and
a browser that signals "do not track" is never asked. No provider script runs on the site and no cookie is
set: the site itself posts page views and four events (search, enquiry sent, add to cart, order placed) to
the provider's endpoint, without query strings, order references or anything typed into a form
(`lib/analytics/core.ts`, `components/analytics.tsx`). The answer is kept in the browser's local storage
for a year and can be changed from the footer.

**Browser protections.** Every page is sent a Content Security Policy with a fresh nonce: only the scripts
the server itself wrote run, so injected markup cannot execute (`lib/csp.ts`). The price is that every page
is rendered per request. API routes that change something accept a request only if it says it comes from
this site (`Origin`, or the browser's `Sec-Fetch-Site`).

**Customer data on request.** Admin → Customer data finds everything held under an e-mail address, downloads
it as one file, or erases it. Paid orders stay as accounting records without contact details; an order in
progress blocks erasing. See `lib/privacy.ts`.

**Security documents.** [SECURITY.md](SECURITY.md) (how to report a problem),
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) (payments, order link, admin, uploads) and
[docs/SECURITY.md](docs/SECURITY.md) (audit findings and the tests that guard them).

**Motion.** `app/motion.css` holds every animation, driven by tokens in `site.css`; `components/reveal.tsx`
reveals content once as it scrolls in and never hides anything if scripts fail; `components/use-dialog.ts`
opens dialogs and drawers with focus, Escape, scroll lock and focus return. `prefers-reduced-motion` turns
travel and stagger off and keeps feedback.

## Demo mode

`npm run demo` starts the shop on six **invented** listings (makers "Demo Motors" and "Sample Werke", codes
beginning `DEMO-`, placeholder cards instead of photographs), with prices, a cart and sandbox payments, and
prints a throwaway admin sign-in. Every page carries a banner saying it is a demonstration. The database is
in memory: orders and enquiries are gone when the server stops, and no mail is sent.

A fictional listing can never pass for stock, and that does not rest on one check: the mode refuses to start
with a PostgreSQL database, a payment or mail provider or a storage bucket configured, or in production or
staging; the demo seeder refuses a database holding a real listing; and the schema makes every demo listing
an example record, which the shop never shows. Details in
[docs/decisions/0007-demo-mode.md](docs/decisions/0007-demo-mode.md). `npm run demo:assets` redraws the
placeholder cards.

## Deploy

The steps, with backup, restore, secret rotation and what to do when something is wrong, are in
[docs/RUNBOOK.md](docs/RUNBOOK.md). In short:

Any Node host with PostgreSQL. Set the variables in `.env.example` (at least `DATABASE_URL`,
`SESSION_SECRET`, `NEXT_PUBLIC_SITE_URL`, mail, and Stripe if card payments are wanted), run
`npm run db:setup` once, then `npm run build && npm run start`. On Vercel the same applies; uploaded photos
are stored in the database, so no shared disk is needed. Schedule `npm run db:backup` and point
`ERROR_WEBHOOK_URL` or the host's log drain at alerting. The full list is in
[LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md).

## The admin as a team tool

- **Overview.** Besides what is waiting and the period's totals: figures over time, each with its definition
  on the page (`lib/admin/figures.ts`). Enquiries and money received per week for the last twelve weeks; the
  share of enquiries that led to an order (marked "won", or the same address ordered afterwards); the median
  time to first response (from arrival until an enquiry is first moved on from "new"); the age of the stock
  on sale. Everything is counted from the database when the page is asked for. Charts are plain SVG
  (`app/admin/(panel)/charts.tsx`), each with its numbers as a table.
- **Inventory.** The list sorts by its columns, pages at 50, filters by publication and stock, and exports
  what is on screen as a CSV price sheet. Ticked listings are published, unpublished or archived together; a
  listing that may not be published is left alone and named. **Import prices** reads the same sheet back in
  two steps: first every row's effect is shown, then it is applied, all good rows or none. The command line
  still works (`npm run inventory:prices`); both use the rules in `lib/inventory/price-sheet.mjs`.
- **Saved views.** On the inventory, orders and enquiries lists a member of staff can save the filters on
  screen under a name (their own, up to twenty per list).
- **Records.** An order and an enquiry each have one timeline (`lib/admin/timeline.ts`): status changes,
  payments, every mail and what became of it, notes, replies, who it was given to. Either can be assigned to
  a member of staff, and the lists filter by "assigned to me / nobody / a person".
- **Writing to customers.** A reply is written on the record, optionally from a **reply template**
  (Sales → Reply templates; the team writes them, none ship with the shop; `{name}`, `{ref}` and `{engine}`
  are filled in). It goes through the mail outbox, stays in the timeline with its delivery outcome, and a
  first reply marks a new enquiry as contacted. A text that still holds a placeholder cannot be sent.
- **Audit log** (Business → Audit log; owner, administrator and finance): who changed what and when, with
  filters. Read only.
- **Money that needs a person** (paid after an order closed, paid twice, a refund that failed): the first
  row of "Waiting for you" on the overview and the notice on the orders list, both leading to
  `/admin/orders?attention=1`; each such order explains what to do on its own page.
- **Phone.** Below 720 px the lists become records (each cell with its column's name), nothing scrolls
  sideways, and the controls are finger-sized.

## Mails

Every mail is written once, as plain text (`lib/orders/mails.ts`, `lib/leads/service.ts`, texts per language in
`content/mails.ts`), and stored in the outbox in the transaction of the change it reports. It is sent with two
parts: that text, and a branded HTML version built from it at delivery (`lib/mail-html.ts`). The HTML adds
nothing the text does not say; it uses no images and loads nothing, so it shows as intended where images are
blocked. Not checked in real mail programs (Outlook, Gmail, Apple Mail): send yourself an order before launch.

## Order documents

An order has two PDF documents, in the language it was placed in (`content/documents.ts`):

- **Order confirmation**: the order as it stands, produced on request. Not a tax document, and says so.
- **Invoice**: issued once, when the order is paid (card or recorded bank transfer), numbered `<year>-0001`,
  `-0002`, … without gaps, and stored as issued (`invoices.data`). The PDF is produced from that stored copy,
  so a later change of the company's address or of the order never alters an issued invoice.

Neither exists until the company's **legal name, full address and VAT ID** are entered in Admin → Settings →
Company. Until then order pages show no documents and the download addresses answer "not found". An order
paid before the details were entered has no invoice; staff who may record payments can issue it from the
order's page.

The buyer downloads them from the order page (same access as the page: the order's cookie); staff from the
order in the admin. Files are written by a small PDF writer in `lib/pdf` (no PDF library) with the Geist font
embedded (`assets/fonts`, SIL Open Font Licence), so Central European names print correctly everywhere.

Before the first real invoice: have the accountant read a sample (layout, wording, the numbering series, and
whether the shop or the accounting system is to be the one issuing invoices). Not built: credit notes for
refunds, reverse-charge invoices, a separate billing address.

## Speed budgets

`npm run build && npm run lighthouse` measures home, catalogue, an engine page and checkout with Lighthouse on a
phone (slow 4G, mid-range CPU), three runs each, and fails when a median misses `lighthouse-budgets.json`:
scores for performance, accessibility, best practices and search, largest contentful paint, blocking time,
layout shift and the transfer size of the page. CI runs it on every push (job "Lighthouse budgets") and keeps
the reports for a week. The script starts the built site itself with an in-memory database, gives one engine a
verified price and puts it in the cart, so that checkout is measured as a real page. Checkout has no search
budget: it is kept out of search engines on purpose. Lighthouse is fetched by `npx` at a pinned version and is
not a dependency of the application; it needs Node 22.19 or newer. Tighten a budget when a page gets faster;
do not loosen one without saying why in the commit. On CI, and only there, performance, LCP and blocking time
have their own looser budgets (`ci` in the file): the shared runner measures the home page and checkout about
2.6 times slower than a development machine. Everything else is held to the same budget everywhere.

## Languages

English, Slovak, Czech and German. English has no prefix in addresses (`/engines`); the others live under
their code (`/sk/engines`, `/cs/engines`, `/de/engines`). The admin is English only.

- **Routing.** `proxy.ts` reads the language from the address, shows the application the address without
  the prefix and passes the language on in a header (`i18n/config.ts` holds the rules, `i18n/request.ts`
  loads the texts). The route files know nothing of languages; there is no `[locale]` folder.
- **Links.** Every internal link, page form and redirect goes through `lp()` (`await linker()` in async
  server components, `useLinker()` elsewhere), which puts the page's language in front. It is safe on any
  href. `tests/locale.spec.ts` crawls every page in every language and fails on a link that leaves it.
- **Texts.** `messages/<locale>.json`, one file per language, same keys as `messages/en.json`. A missing
  text falls back to English. `npm run messages:check` (also a unit test and a CI step) compares keys,
  placeholders, tags and plural forms; Slovak and Czech need a `few` form.
- **Numbers, money, dates.** `lib/format.ts` and `formatCents` take the language; English keeps its
  launch formats.
- **Search engines.** Each page names its own address and its counterparts (`hreflang`,
  `lib/seo/alternates.ts`); `/sitemap.xml` is an index of one sitemap per language (`/sitemaps/sk.xml`).
- **Mails.** A customer is written to in the language of the page they ordered or enquired from
  (`orders.locale`, `leads.locale`, texts in `content/mails.ts`); links in the mail lead to the site in
  that language. Mails to the team are English.
- **English only, and marked so:** the legal texts (`content/legal.en.ts`) and the engine reference
  information (`content/engines.en.ts`). A legal text must be translated by a qualified person, not by a
  program. Listing data typed into the admin (family descriptions, photo descriptions) is shown as entered.
- **Review.** The Slovak, Czech and German texts and mails were written by the developer, not by native
  speakers. Have each read by one before launch.

To add a language: add it to `locales`, `localeNames`, `intlLocales` and `ogLocales` in `i18n/config.ts`,
add `messages/<locale>.json` and its entry in `content/mails.ts` (the compiler asks for it), and its plural
categories in `scripts/messages-check.mjs`. Country names come from `Intl.DisplayNames`.
