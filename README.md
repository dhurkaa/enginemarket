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
npm install
cp .env.example .env.local    # optional; see the comments in it
npm run dev                   # http://localhost:3000 — local PGlite database in .data/pglite, seeded on first run
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm run build` / `npm run start` | Production build / serve it |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript |
| `npm test` | Unit tests (Vitest, `tests/unit`): money arithmetic, webhook signatures, schemas |
| `npm run test:e2e` | Browser journeys (Playwright, `tests/*.spec.ts`). Builds and starts its own server on port 3100 with an in-memory database, the payment sandbox and a test admin, so nothing touches your data |
| `npm run db:setup` · `db:migrate` · `db:seed` | Database: migrate and seed / migrate / add missing seed listings |
| `npm run admin:create -- you@company.eu` | Create or reset an admin account |
| `npm run db:backup` · `npm run db:restore -- <file>` | Backups (pg_dump for PostgreSQL, a data-dir archive for PGlite) |
| `npm run media:build` · `npm run media:cutouts` | Rebuild listing photos from `media/originals` · cut photos out of their white backdrop for the dark stages |

Playwright uses the installed Google Chrome (`channel: "chrome"`); without Chrome run
`npx playwright install chromium` once and set `PW_CHANNEL=""`.

## Where things live

```
app/(site)/            public pages: home, engines (+ [slug]), sourcing, workshops, standards, delivery, about,
                       contact, cart, checkout, orders/[ref] (private order page), pay/sandbox, legal/[doc]
app/admin/             admin: overview, inventory editor, orders, enquiries, settings (server actions in
                       actions.ts and order-actions.ts; every one checks the session)
app/api/               leads (all enquiry forms), suggest (code finder), stock, cart, orders, orders/[ref],
                       payments/webhook/[provider], payments/sandbox
app/site.css           design tokens, layout, pages        app/motion.css      the one motion system
app/components.css     finder, dialogs, drawers, forms     app/commerce.css    cart, checkout, orders
components/            UI; client components only where interaction needs them
lib/inventory/         listings: repo (SQL), rules (what the public may see), groups (catalogue filters)
lib/orders/            pricing (pure, in cents), eligibility, service (orders, allocation, payments), mails
lib/payments/          Stripe Checkout + sandbox providers, signature checks, webhook processing
lib/leads/             enquiry intake: store, then mail; rate limit, duplicate fold, spam trap
lib/settings.ts        business settings edited in /admin/settings (contact, company, bank, ordering)
db/migrations/         SQL schema (0001 inventory, leads, admin; 0002 orders, payments, settings)
data/                  seed inventory, media manifest, cut-out index
media/                 the client's original photographs (inputs to media:build)
public/engines, public/cutouts, public/brand    the photographs as served
messages/en.json       every word on the public site (next-intl)
content/legal.en.ts    terms, privacy, cookies, imprint (drafts for legal review)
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

**Payments.** Card payments go through Stripe Checkout (hosted page; no card data here). Webhooks are
verified by signature and applied idempotently (`webhook_events`); an amount that differs from the order is
never treated as paid. Bank transfers are marked received by the team. Refunds go back through Stripe or are
recorded for transfers. `PAYMENTS_SANDBOX=true` swaps Stripe for a local test page with signed webhooks, for
development and the automated tests only.

**Motion.** `app/motion.css` holds every animation, driven by tokens in `site.css`; `components/reveal.tsx`
reveals content once as it scrolls in and never hides anything if scripts fail; `components/use-dialog.ts`
opens dialogs and drawers with focus, Escape, scroll lock and focus return. `prefers-reduced-motion` turns
travel and stagger off and keeps feedback.

## Deploy

Any Node host with PostgreSQL. Set the variables in `.env.example` (at least `DATABASE_URL`,
`SESSION_SECRET`, `NEXT_PUBLIC_SITE_URL`, mail, and Stripe if card payments are wanted), run
`npm run db:setup` once, then `npm run build && npm run start`. On Vercel the same applies; uploaded photos
are stored in the database, so no shared disk is needed. Schedule `npm run db:backup` and point
`ERROR_WEBHOOK_URL` or the host's log drain at alerting. The full list is in
[LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md).

## Languages

English today; every public string is in `messages/en.json`. To add a language, copy it to
`messages/<locale>.json`, translate the values, add the locale to `i18n/config.ts` and choose it in
`i18n/request.ts`. Country names come from the browser's `Intl.DisplayNames`.
