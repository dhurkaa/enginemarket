# EngineMarket crystallization

Working log for the transformation brief (December 2026). Branch: `crystallization` (local, **not pushed**:
the owner asked to confirm before anything goes to GitHub).

## 1. Assessment of the starting point

EngineMarket was already a serious codebase, not a template: Next.js 16 App Router, React 19, TypeScript,
PostgreSQL (PGlite locally), next-intl (English only), zod, plain CSS with tokens, Playwright and Vitest.
About 33,000 lines. Baseline on 2026-12-08:

| Check | Result |
|---|---|
| `npm run lint` | clean |
| `npm run typecheck` | clean |
| `npm test` (Vitest) | 101 / 101 |
| `npm run test:e2e` (Playwright, production build) | 85 / 85 in 2.7 min |
| `npm audit` | 2 advisories (1 critical: cross-spawn, 1 low: minimatch), both dev tooling |
| Lighthouse (from LAUNCH_CHECKLIST, 2026-12-03) | home 91, inventory 94, engine page 93; CLS 0 |

Strengths worth keeping: per-field verification status on every listing (verified / supplier / reference /
pending), "store before mail" enquiries, server-side pricing in cents, an `allocations` table whose primary key
stops double-selling, honest copy (no invented counts, reviews or guarantees), a single motion system with
reduced-motion support, axe-clean pages.

Weaknesses found: the payment and refund lifecycle had real money-losing races (section 3), the admin was
all-or-nothing (one role, no second factor), secrets and the payment sandbox had unsafe fallbacks, IP-based
limits trusted a client-written header, and there was no CI.

## 2. Tooling the brief asked for

- **UI UX Pro Max**: not installed on this machine (no local plugin, not in the claude.ai skill catalogue).
  Not used. The installed design skills (impeccable, ui-ux-behaves, design-taste-frontend,
  design-motion-principles) are available instead; the repository already carries an impeccable product
  record (`PRODUCT.md`, `.impeccable/`).
- **21st.dev**: the MCP server is installed but needs authorising (`/mcp` in Claude Code). Not used until then.
- **PostgreSQL**: not installed locally and Docker is not running, so the new integration tests ran on PGlite
  here. CI runs them on PostgreSQL 17.

## 3. Phase 2: security and payment foundations (done)

Full table of the 28 audit findings, what changed and which test covers each: [docs/SECURITY.md](docs/SECURITY.md).

Main changes:

- `db/migrations/0004_hardening.sql`: one open checkout per order, refunds ledger, attention flags, bank
  snapshot per order, unified allocations for orders and quote holds, roles, two-factor columns, session
  idle tracking, job ledger. Written to migrate a database that already holds orders.
- `lib/orders/service.ts` rewritten around row locks and a fixed lock order; webhook events recorded in the
  same transaction as their effect; late, duplicate and mismatched payments flagged for a person; partial and
  failed refunds; price and availability re-checked under lock at checkout.
- `lib/jobs.ts` + `POST /api/jobs/:job`: reconciliation, expiry, data retention; `GET /api/health`.
- `lib/env.ts`: production configuration check (server refuses to start when unsafe), live-payment gate
  (`PAYMENTS_LIVE`), sandbox never in production.
- `lib/auth.ts`, `lib/permissions.ts`, `lib/totp.ts`: roles and permissions on every admin page and action,
  TOTP two-factor sign-in with recovery codes, idle expiry, session revocation, password re-entry for bank and
  team changes. New admin pages: Security, Team; sign-in steps for the code and for set-up.
- `lib/net.ts`, `lib/log.ts`: trusted-proxy client address, streamed body limits, safe cookie decoding,
  redacting JSON logger. CSP and private-page headers in `next.config.ts`.
- CI: `.github/workflows/ci.yml` (lint, types, unit + integration on PGlite, integration on PostgreSQL 17,
  Playwright on a production build, dependency audit).

Tests added: `tests/unit/security.test.ts` (configuration, proxies, bodies, cookies, redaction, roles, TOTP),
`tests/integration/orders.test.ts` (20 scenarios against the real service and database).

## 4. Business decisions that need the owner

1. **Roles**: existing admin accounts became *owners* (full access, as before). Decide who should have the
   narrower roles and create their accounts under Admin → Team.
2. **Two-factor sign-in** is required in production by default. Every admin sets it up at their next sign-in.
3. **Refund policy for unexpected money**: payments that arrive after cancellation or twice are flagged, not
   refunded automatically. Decide whether automatic refunds are wanted.
4. **VAT**: home country (default SK) and whether private buyers abroad are charged the home rate or confirmed
   by hand (OSS). Ask the accountant.
5. **Data retention**: how long enquiries from people who never bought are kept (`RETENTION_LEAD_MONTHS`).
6. **Live payments**: stay off until `PAYMENTS_LIVE=true` is set after a test-mode run on staging.
7. Everything already listed in `LAUNCH_CHECKLIST.md` (company identity, prices, delivery rates, legal texts)
   is unchanged and still open.

## 5. Storefront redesign (done in this pass)

Design system and rationale: [docs/DESIGN.md](docs/DESIGN.md). Screenshots: `docs/screenshots/before` and
`docs/screenshots/after`.

Direction: every listing is a data plate. Identifiers and figures in a monospaced face with a slashed zero,
one dark stage for every cut-out, every value naming its source, red kept for the brand, the primary action
and the current item.

| Area | What changed |
|---|---|
| Listing card | Key facts (displacement, condition, mileage), availability and price on every card; cut-outs on the dark stage instead of light boxes |
| Catalogue | List view (`?view=list`), filter counts, fuel and in-stock filters shown only when they split the stock, real listing count in the header |
| Saved, compare, recently viewed | Kept in the browser, no account; `/saved`, shareable `/compare?ids=`, compare tray, header link |
| Engine page | Offer panel with availability, price and actions above the fold; sticky gallery; SKU; source legend; related listings; print stylesheet for a specification sheet |
| Homepage | Car finder (make → series → model → engine and stock), a real listing's values with their sources, services, questions before ordering, closing call to action |
| Cart, checkout, order | Codes and money in the data face |
| Inner pages | Sourcing, workshops, standards, delivery and about now explain how each service works (steps), with delivery countries from the checkout configuration and links to neighbouring pages |
| Admin | Grouped, permission-aware navigation with counts; command palette (Ctrl K) with search across listings, orders and enquiries; overview rebuilt around what is waiting, with real figures for 7/30/90 days; brand accent instead of the old bronze; fits a phone |

Tools: the redesign was done without UI UX Pro Max (not installed) and without 21st.dev (the connector is
not authorised), using the project's own CSS system. No UI library was added.

## 6. Roadmap and remaining work

| Phase | Item | State |
|---|---|---|
| 6 | Admin: gross profit and inventory cost (needs purchase costs in the data), saved filters, bulk actions, CSV export | not started |
| 5 | Quotation workflow (admin quote → PDF → customer acceptance → payment) | not started |
| 5 | Customer accounts and workshop (B2B) portal | not started |
| 6 | CRM pipeline, invoices, CSV import/export | not started |
| 7 | Languages (de, sk, cs, pl) with locale routes and hreflang; SEO landing pages | not started |
| 7 | AI-assisted workflows (provider-agnostic, optional) | not started |
| 8 | Configuration for resale, demo mode with fictional data, handover documents | not started |
| — | Lighthouse run on the redesigned pages | not run |
| — | Customer order link exchanged for a cookie on first visit | open (security #19) |
| — | Nonce-based CSP | open (security #23) |

## 7. Test results

After the security work and the storefront redesign (2026-12-08, Windows, Node 26, Chrome):

| Check | Baseline | Now |
|---|---|---|
| `npm run lint` | clean | clean |
| `npm run typecheck` | clean | clean |
| Vitest unit | 101 | 124 |
| Vitest integration (PGlite) | — | 20 |
| Playwright, production build | 85 / 85 | 114 / 114 (6 admin-security, 16 storefront, 7 admin and inner-page journeys added) |
| axe, WCAG 2.2 AA, phone and desktop | 14 pages | 17 pages (list view, Saved, Compare added), no violations |
| `npm audit` | 1 critical, 1 low (dev tooling) | 0 |

Not run here: the integration tests on PostgreSQL (CI job `postgres`, runs on the first push), anything
against Stripe's real API, and Lighthouse on the redesigned pages.
