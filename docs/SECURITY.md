# Security audit and fixes

Status of the 28 findings from the repository audit, as of the `crystallization` branch (2026-12-08).
"Test" names the automated test that fails if the problem comes back; where a finding is only partly
covered by tests, that is said.

Legend: **Fixed** (changed and covered by a test) · **Fixed, not e2e** (changed, unit/integration-tested, not yet
exercised in a browser journey) · **Mitigated** (risk reduced, residual risk stated) · **Owner** (needs a
business or legal decision; the configuration exists).

| # | Finding | Status | What changed | Test |
|---|---|---|---|---|
| 1 | Duplicate Stripe Checkout sessions and payments | Fixed | One open checkout per order, enforced by a partial unique index (`payments_one_open_checkout`). A second "Pay" reuses the open page; a stale one is superseded and closed at the provider before a new one is made. A second payment that still arrives is flagged `duplicate_payment` | `tests/integration/orders.test.ts` › checkout sessions; "flags a second payment" |
| 2 | Webhook deduplication outside the payment transaction | Fixed | The `webhook_events` row is written in the same transaction as its effect; a delivery that fails half way is not remembered, so the provider's retry is applied | "applies a retried delivery after the first attempt failed half way" |
| 3 | Races between payment, cancellation and expiry | Fixed | Every transition locks the order row (`select … for update`); locks are always taken order → payments → refunds → engines | "cancel and payment at the same moment end in one consistent state" |
| 4 | Concurrent order-state transitions | Fixed | Same lock in `transition()`, `startPayment`, `applyPaymentEvent`, `markPaidByTransfer`, refunds, expiry | as 3 |
| 5 | Late payments after expiry | Fixed | If the engine is still free it is taken again and the order is paid (`paid_after_expiry`); otherwise the order is flagged `refund_due` | "accepts a late payment…", "flags a late payment…" |
| 6 | Payments after cancellation | Fixed | Cancelling closes the open checkout page at the provider; a payment that still arrives flags `refund_due` | "flags a payment that arrives after cancellation" |
| 7 | Failed and partial refunds | Fixed | `refunds` ledger: partial amounts, one refund in flight per payment (unique index), the refund id is the provider idempotency key, a refused refund is recorded and flags `refund_failed` without booking anything | "refunds in parts…", "records a refused refund…", "two refund clicks at once…" |
| 8 | Payment reconciliation | Fixed, not live-tested | `POST /api/jobs/reconcile` asks Stripe about checkouts with no answer after 15 min and finishes refunds a crash left pending (retried with the same idempotency key for up to 20 h, then flagged `refund_unknown`) | Logic shared with the webhook path (tested); the Stripe calls themselves are **not verified** without a Stripe test account |
| 9 | Separate reservation and stock-allocation mechanisms | Fixed | Quote holds now take their unit in `allocations` like orders do (`allocations.reservation_id`), always under the engine row lock | "a quote hold and an order share one allocation" (failed before the fix) |
| 10 | No granular role-based authorisation | Fixed | Six roles (owner, admin, sales, warehouse, finance, staff), 16 permissions (`lib/permissions.ts`); every admin page and server action calls `requirePermission`; navigation shows only what the role may open. Existing admins became owners | `tests/unit/security.test.ts` › roles. Restricted roles are not yet covered by a browser journey |
| 11 | Unsafe fallback secrets in production | Fixed | `sessionSecret()` throws in production and staging; the server refuses to start with a missing or weak `SESSION_SECRET` | configuration tests |
| 12 | Sandbox payments reachable in production | Fixed | The sandbox provider is never returned in production, whatever the environment says; the configuration check refuses to start | configuration tests |
| 13 | Request-body size not enforced | Fixed | Bodies are read as a stream and cut off at the limit (64 KB JSON/forms, 512 KB webhooks), with or without Content-Length | request body tests |
| 14 | Trusted proxy handling | Fixed | The client address is the Nth entry from the right of X-Forwarded-For (`TRUSTED_PROXY_HOPS`, default 1), never the client-written left end | client address tests |
| 15 | Rate-limit reliability | Mitigated | Limits key on the trusted address; sign-in, two-factor and password re-entry are throttled; counters live in the database so several servers share them; old counters are pruned. Residual: the read-only search endpoint has no limit (cached 30 s) | client address tests |
| 16 | Invalid cookie parsing | Fixed | Malformed percent-escapes in the cart cookie are dropped instead of throwing; the cookie is length-capped | `safeDecode` test |
| 17 | No admin MFA | Fixed, not e2e | TOTP (RFC 6238, no dependency) with ten single-use recovery codes, replay refused; required for every admin in production (`ADMIN_MFA_REQUIRED`); owners can reset a member's second factor; `npm run admin:reset-mfa` for lock-outs | RFC 6238 vectors, replay, drift |
| 18 | Session expiry and revocation | Fixed, not e2e | Sessions end 3 days after sign-in or after 8 hours idle; password, role and two-factor changes and disabling end the user's sessions; Security page lists and ends sessions | — |
| 19 | Customer order-link confidentiality | Mitigated | Order pages: `no-store`, `noindex`, `Referrer-Policy: same-origin` (nothing is passed to other sites such as carrier tracking pages); tokens masked in every log line; token length checked before lookup. Residual: the token is still in the link, as email links need it. Next step: exchange it for a cookie on first visit | log redaction test |
| 20 | Customer data retention | Owner | `POST /api/jobs/retention` prunes counters, sessions and webhook ids, removes IP hashes after 90 days and spam after 30. Anonymising old enquiries runs only once `RETENTION_LEAD_MONTHS` is set, because the period is a legal decision. Orders are kept (accounting law) | — |
| 21 | Secure file uploads | Fixed | Unchanged strengths (re-encoded by sharp, format allowlist, 12 MB, metadata stripped) plus a 50-megapixel decode limit and the `inventory.write` permission | — |
| 22 | Sensitive information in server logs | Fixed | `lib/log.ts` writes JSON lines with emails, IBANs, order tokens, keys and passwords masked; unsent mails print only recipient domain and subject outside development | log redaction test |
| 23 | No Content Security Policy | Mitigated | CSP on every response: scripts, styles, images, media, connections only from this origin; no frames, plugins or foreign form targets (Stripe Checkout excepted); cannot be framed. Residual: `script-src 'unsafe-inline'` until nonces are introduced (would make every page dynamic) | e2e suite runs under the policy |
| 24 | Dependency vulnerabilities | Fixed | `npm audit fix`: cross-spawn (critical, dev tooling) and minimatch (low, dev tooling). CI fails on high or critical production advisories | CI `audit` job |
| 25 | Cross-border VAT configuration | Owner | Home country and the treatment of private buyers abroad are settings; business buyers abroad with a VAT ID are always confirmed by hand. The accountant must confirm the rule and the OSS position | — |
| 26 | Stock changes during checkout | Fixed | Engine rows are locked while the order is written; an edit since pricing, or a total different from the one the buyer saw (`expectedItemsCents`), refuses the order and shows the new total | "refuses an order whose prices changed", "two buyers … exactly one gets it" |
| 27 | Accounting consistency during refunds | Fixed | Refunds are booked on the payment, the ledger and the order total in one transaction; an order closes only when all money is back | refund tests |
| 28 | Unauthorised bank-detail changes | Fixed, not e2e | Owner-only (`settings.bank`), password re-entered within 10 minutes, every owner and the sales inbox emailed with masked before/after, audit entry; every order keeps the account it was given (`orders.bank_snapshot`) | "keeps the account a customer was given" |

## Production configuration check

`lib/env.ts` → `checkConfig()` runs when the server starts (`instrumentation.ts`). In production and staging
any error stops the server. Errors: missing or weak `SESSION_SECRET`; missing or non-https
`NEXT_PUBLIC_SITE_URL`; `PAYMENTS_SANDBOX=true` in production; no `DATABASE_URL` (unless `ALLOW_PGLITE=true`);
a Stripe key without its webhook secret; a live Stripe key without `PAYMENTS_LIVE=true`, or used outside
production/staging; an invalid `TRUSTED_PROXY_HOPS`. Warnings: bootstrap password still set, no mail provider,
no `JOBS_SECRET`, two-factor switched off, Stripe in test mode.

`GET /api/health` answers up/down publicly and, with `Authorization: Bearer $JOBS_SECRET`, the configuration
warnings and the last run of each job.

## Live payments stay off

Live card payments need all of: a live Stripe key, its webhook secret, `PAYMENTS_LIVE=true`, and a clean
configuration check. Before setting `PAYMENTS_LIVE`, run the "Before the first real order" steps in
`LAUNCH_CHECKLIST.md` with a Stripe **test** key on staging, including a refund and a reconciliation run.

## What is not verified here

- Stripe itself: no Stripe account was available, so checkout creation, session expiry, refunds and
  reconciliation against Stripe's API are covered by the provider-independent tests and the sandbox only.
- The integration tests ran on PGlite (one connection, transactions in turn). The same tests run on
  PostgreSQL 17 in CI (`postgres` job), where the row locks are exercised for real; that run has not happened
  yet because nothing has been pushed.
- Two-factor sign-in, restricted roles and the bank step-up have unit tests but no browser journey yet.
