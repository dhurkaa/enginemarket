# Launch checklist

What is built and tested, and what still needs a person, an account or a decision before EngineMarket takes
real orders. Nothing below marked **open** may be shown to customers as done.

Status on 2026-12-01: **not ready for commercial launch** — the platform is complete in code and tested, but
the business facts, legal texts and external accounts are not yet confirmed.

## Built and verified in this repository

| Area | What exists | How it is verified |
|---|---|---|
| Public site | Home, inventory, engine pages, sourcing, workshops, standards, delivery, about, contact, legal, 404 | Playwright (`tests/acceptance.spec.ts`), browser passes at 360–1920 px |
| Motion | One system (`app/motion.css`, `components/reveal.tsx`, `components/use-dialog.ts`), reduced-motion aware | Playwright motion tests with and without `prefers-reduced-motion` |
| Enquiries | Quote, compatibility, sourcing, trade, delivery, contact: stored first, then mailed; rate-limited, spam-trapped | Playwright journeys; API tests |
| Ordering | Cart, checkout, server-side totals, VAT from verified prices, confirmation workflow, order page with private link | `tests/journeys.spec.ts` "Direct ordering" |
| Stock | One unit = one row in `allocations` (primary key): two buyers can never hold the same engine | Race test with two simultaneous buyers |
| Payments | Stripe Checkout integration (hosted, signed webhooks, idempotent), bank transfer, refunds | Sandbox journey; unit tests for signatures; **live Stripe not exercised** |
| Admin | Inventory with per-field verification, photos, publishing rules; orders (confirm, paid, ship, deliver, cancel, refund); enquiries; settings | Playwright admin journeys |
| Audit | Every inventory change, order transition and settings change in `audit_log` / `order_events` | Visible in the admin order history |
| Backups | `npm run db:backup` / `db:restore` | Run manually; **schedule open** |
| Errors | JSON error lines + optional `ERROR_WEBHOOK_URL` (`instrumentation.ts`) | — |

## Open: needs the business

- [ ] **Company identity** for the imprint, invoices and the About page: registered name, address, register
      number, VAT ID, managing director → `/admin/settings` → Company. The imprint is incomplete without it.
- [ ] **Contact details**: confirm `sales@enginemarket.eu` exists; add phone and opening hours if they should show.
- [ ] **Prices**: for every listing that may be sold online, a fixed price marked *verified*, with VAT included
      or not and the rate, also marked *verified*. Until then listings are quoted by hand (correct behaviour).
- [ ] **VAT handling**: Slovak standard rate (23 %) is used for delivery; confirm. Cross-border B2B orders with
      an EU VAT ID are held for manual confirmation (reverse charge is **not** applied automatically) — confirm the
      accountant's rule and whether the margin scheme applies to used engines.
- [ ] **Delivery prices** per country, confirmed with the carrier → `/admin/settings` → Ordering. Countries
      without a price are confirmed by hand per order.
- [ ] **Warranty, returns and grading**: the grade texts on /standards are descriptive only; the page says so.
      Confirm the real policy before setting `GRADES_CONFIRMED=true` or promising any cover.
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
- [ ] **Backups**: schedule `npm run db:backup` daily (cron or host scheduler) to storage outside the server, and
      switch on the database provider's point-in-time recovery. Do one test restore.
- [ ] **Monitoring**: point `ERROR_WEBHOOK_URL` (or the host's log drain) at an alerting service.
- [ ] **Admin**: create real accounts with `npm run admin:create`, remove `ADMIN_BOOTSTRAP_*`.
- [ ] Domain, HTTPS, and `NEXT_PUBLIC_NOINDEX=true` on staging only.

## Before the first real order

1. One listing with a verified price and VAT, published, in stock.
2. Ordering on, a delivery price for at least the home country.
3. Place an order on the live site with a real card for a small amount, check the webhook marks it paid, the
   emails arrive, then refund it from the admin and check the provider shows the refund.
