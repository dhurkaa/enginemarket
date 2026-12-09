# Phase 2 report: security

Brief: [docs/UPGRADE.md](../UPGRADE.md), Phase 2. Branch `upgrade/phase-2`, cut from `upgrade/phase-1`.
Date: 2026-12-09. Machine: Windows 11, Node 26.13, Chrome. Nothing has been pushed.

## The eleven items

| # | Item | State | Where | Test |
|---|---|---|---|---|
| 1 | Content Security Policy with nonces, set in `proxy.ts` | **Done now** | `proxy.ts` makes a nonce per request and sends the policy from `lib/csp.ts`: `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `'unsafe-inline'` or `'unsafe-eval'` for scripts in production. The one inline script (`app/layout.tsx`) carries the nonce. API responses and uploaded photos get `default-src 'none'` | `headers.spec.ts` (4 of its 6 tests): one policy per page, fresh nonce, a client cannot choose it, zero violations across storefront and admin, injected markup cannot run script. `security.test.ts` › content security policy |
| 2 | Client address from a trusted proxy position | Done earlier (`crystallization`), kept | `lib/net.ts` `clientIpFrom`, `TRUSTED_PROXY_HOPS` | `security.test.ts` › client address behind proxies |
| 3 | Real byte limits on request bodies | Done earlier, kept. **One gap closed now:** the proxy buffers bodies and would cut an admin photo upload at 10 MB; its limit now matches the upload limit | `lib/net.ts` `readLimited`; `next.config.ts` `proxyClientMaxBodySize` | `security.test.ts` › request bodies. The 10 MB case has **no automated test** |
| 4 | Verify database certificates, with a CA option | **Done now** | `db/runtime.mjs` `databaseTls()`: encrypted connections always verify chain and host name; CA from `DATABASE_CA_CERT`, `DATABASE_CA_FILE` or `sslrootcert`; `rejectUnauthorized: false` removed; skipping the check refused in production and staging | `database-tls.test.ts` (9 tests), three of them with the real driver against a stand-in server whose certificate nothing vouches for |
| 5 | Require `Origin` or `Sec-Fetch-Site` on state-changing API routes | **Done now** | `lib/api.ts` `sameOrigin()`: a request that says neither is refused (before, a missing `Origin` passed). Applied to cart, leads, orders, order actions and the sandbox payment endpoint | `security.test.ts` › cross-site check (2 tests); `acceptance.spec.ts` › "a post from another site…" |
| 6 | Order link → HttpOnly cookie, clean address, `no-referrer` | **Done now** | `proxy.ts` hands `/orders/EM-…?t=` to `orders/[ref]/open`, which checks the secret, sets `em_order` (HttpOnly, SameSite=Lax, path `/orders/<ref>`, 30 days) and redirects without it. Placing an order sets the cookie directly. Order actions moved from `/api/orders/[ref]` to `/orders/[ref]/action` so the path-scoped cookie reaches them. Payment return addresses carry no secret | `journeys.spec.ts` › "the mailed link opens the order once, leaving a cookie and an address without the secret"; the whole ordering journey runs on cookies |
| 7 | Enforce role limits in every server action | Done earlier, kept; one permission added (`customers.privacy`) | `lib/permissions.ts`, `requirePermission` in every action | `security.spec.ts` › warehouse and finance journeys |
| 8 | Admin accounts: users screen, password change, TOTP, sessions with revoke, idle timeout — and **sign-in events in the audit log** | First five done earlier. **Sign-in events done now** | `lib/auth.ts` `authEvent()`: sign-in (with method), refusal (with reason, never what was typed), second-factor failure, two-factor set up, sign-out. Shown under Security (own account) and Team (all accounts) | `security.spec.ts` › "sign-in attempts are recorded…"; `privacy.test.ts` › sign-in history |
| 9 | Privacy: retention job — and **a tool to export or erase one customer's data** | Retention done earlier; now also strips address hashes from sign-in history. **Tool done now** | `lib/privacy.ts`, Admin → Customer data, migration `0006_privacy.sql` | `privacy.test.ts` (8 tests); `security.spec.ts` › "customer data: export, then erase…" |
| 10 | `SECURITY.md`, `/.well-known/security.txt`, `npm audit` in CI | **First two done now**; audit in CI since phase 0 | `SECURITY.md`; `app/.well-known/security.txt/route.ts`; `.github/workflows/ci.yml` | `headers.spec.ts` › security.txt |
| 11 | Written threat model | **Done now** | [docs/THREAT_MODEL.md](../THREAT_MODEL.md): payments, the order link, the admin, uploads, with controls, tests and what is left | — |

## What the new pieces do, in plain words

**The page policy.** The browser now refuses any script the server did not mark for that one response. Two
things came out of switching it on:

- Every page is now rendered on request: a nonce cannot be baked into a file built in advance, so this is
  the cost of the item as specified. The legal pages were prebuilt before (`generateStaticParams`); I did
  not measure how many others were. Nothing was measured for speed in this phase; that is Phase 3.
- The validation library (zod) probes for `eval` in the browser. The probe is caught, but the browser reports
  it as a violation; `lib/validation.ts` now tells zod not to try. Found by the new zero-violations test.

In development the policy additionally allows `eval`, websockets and unmarked style elements, which the
framework's own tooling needs. Production does not.

**The order link.** The secret in the mailed link is used once. After that the address bar, the history and
anything the customer copies or screenshots show `/orders/EM-…` and nothing else. A browser without the
cookie gets a page that says to open the link from the mail, with a 404 status and no order data. A link
with a wrong secret cannot replace a cookie that works.

**Erasing a customer.** Three rules, shown on the screen before the admin confirms:

1. An order still in progress blocks erasing: finish or cancel it first.
2. A paid order stays as an accounting record (name, delivery address, items, payments, refunds). Its email,
   phone, vehicle, notes and private link are removed, and it is never mailed again.
3. Everything else is emptied or deleted: enquiries, unpaid orders, reviews, staff notes, stored mails. Quote
   holds are released.

It runs in one transaction, needs the permission, the password again and the address typed twice, and leaves
an audit entry with a fingerprint of the address, not the address. The export is one JSON file; link secrets
inside copied mail texts are taken out (a test caught that they were not, at first).

## Gates

| Gate | Result |
|---|---|
| `npm run format:check` | All matched files use Prettier code style |
| `npm run lint` | exit 0, no warnings |
| `npm run typecheck` | exit 0 |
| `npm test` | 188 passed (7 files); 21 new tests in this phase. The three tests that need `openssl` ran (not skipped) |
| `npm run build` | succeeds |
| `npm run test:e2e` | 125 tests, 9 new. **No single run shows 125 of 125**; see below |
| `npm audit` | 0 vulnerabilities |

### The end-to-end runs, exactly

Other programs on this machine (two headless browsers from another project, and a file search left running
since yesterday that I stopped) took all processor cores for much of the session. A build took 5½ minutes
instead of 16 seconds, and tests with time limits failed for that reason alone.

| Run | Code | Result |
|---|---|---|
| Full run, machine free (7.5 min) | Final application code | 117 passed, 1 failed, 7 not run. All eight in the admin security file: the one failure was a test locator that matched the same email twice once the new activity table was on the page, and the other seven wait on it |
| Admin security file alone, after fixing two test locators | Same | 8 passed |
| Full run, machine saturated (24.5 min) | Final code and final tests | 123 passed, 2 failed: the two accessibility sweeps hit their 60-second limit |
| Accessibility file alone | Same | 4 passed |

So every one of the 125 tests has passed against the final code, but in two sittings. Between the first full
run and the last, only test files changed.

Gates were run on the finished tree, not before each of the seven commits. The commits are grouped by topic;
three files that belong to two topics were committed in two steps. Intermediate commits were not tested on
their own.

Two things the tests found that I would not have seen otherwise: the `eval` probe in the validation library
(reported as a policy violation), and the order link's secret surviving inside mail texts in the export file.

One change to existing tests is worth knowing about: form tests now take "form opened" from the moment the
page is interactive rather than from page load. The form starts its minimum-fill-time clock when it becomes
interactive; on a slow machine the two moments are seconds apart and the spam guard refused the test's own
submission.

## Behaviour changes someone could trip over

- **Hosted databases with their own certificate authority.** A `DATABASE_URL` for Supabase (and any provider
  not signed by a public authority) used to connect without checking the certificate. It will now be refused
  until the provider's CA certificate is in `DATABASE_CA_CERT`. Neon uses public certificates and needs
  nothing. This is the point of the item, but it will stop a server that relied on the old behaviour.
- **Scripts and tools that post to the API** must now send `Origin: <the site>`. Browsers always do.
- **`/api/orders/[ref]` is gone**; the order page posts to `/orders/[ref]/action`. Nothing outside the order
  page used it.
- **Old order links keep working**: the format in mails is unchanged.
- **A buyer who returns from card payment in a different browser** than the one they started in sees "open
  this page from the link in your email" instead of their order. The payment is recorded all the same and
  the confirmation mail has the link.

## Not verified

- **PostgreSQL.** As in phase 1: Docker on this machine does not start containers, and the branch is not
  pushed, so CI has not run. All database tests ran on the embedded database. `0006_privacy.sql` and the
  erasure (which uses `for update`, `any($1::text[])`, `jsonb - text`) are standard PostgreSQL but have not
  run on it.
- **A real hosted database certificate.** Verification was tested against a local stand-in server.
- **Stripe.** Unchanged from phase 1: never called. The return addresses given to Stripe changed in this
  phase (no secret in them); that was exercised with the sandbox provider only.
- **Old browsers.** The order page's forms on browsers from before 2023 (no `Sec-Fetch-Site` header) rely on
  the path I reasoned through in `lib/api.ts`; no such browser was run.
- **An upload over 10 MB** through the admin after the proxy limit change.
- **A warning in development only.** A page that answers "not found" from inside the site layout (an unknown
  engine, an order without its cookie) logs React's "script tag while rendering" warning in `npm run dev`. It
  is there with and without this phase's changes (I checked by removing the nonce), does not appear in a
  production build, and I did not chase its cause.

## Still open

- No hostile-file test for uploads (the control exists; nothing fails if it is weakened).
- Nobody is mailed about suspicious sign-ins; they are recorded and shown.
- Order links do not expire with age.
- The audit log has no general viewer; sign-in and team events are shown, order and listing events are on
  their own pages, the rest is in the table only.
- The search endpoint (`/api/suggest`) still has no rate limit (cached 30 s), as noted in the audit.

## Decisions for the owner

1. **How long to keep paid orders as accounting records**, and whether "delete my data" should then remove
   them too. The tool keeps them without a time limit; this needs your accountant.
2. **`RETENTION_LEAD_MONTHS`**: after how many months closed enquiries are anonymised automatically. Still
   unset, so nothing is anonymised by age.
3. **Who answers security reports and how fast.** `SECURITY.md` promises an acknowledgement but no time. Set
   `SECURITY_CONTACT` to a mailbox someone reads and switch on GitHub private vulnerability reporting.
4. **Should order links expire** some months after an order is finished? Today they work as long as the
   order exists. Expiring them is safer; it also means a customer looking for an old order has to write in.
5. **Two-factor for every admin** is already required in production. Confirm you want it that way; it can be
   switched off with `ADMIN_MFA_REQUIRED=false`, which I do not recommend.
6. **Push.** CI is the only place the PostgreSQL jobs can run right now. Three phase branches are waiting
   locally: `upgrade/phase-0`, `upgrade/phase-1`, `upgrade/phase-2`.
