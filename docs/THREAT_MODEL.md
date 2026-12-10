# Threat model

What could go wrong with EngineMarket, who could make it go wrong, what stops them, and what is left over.
Written for the person who has to decide whether the shop is safe enough to take money, and for the next
developer who changes payments, the order page, the admin or uploads.

State: branch `upgrade/phase-7`, 2026-12-10. Every control named here exists in the code; where a test
guards it the test is named. Where something is **not verified**, it says so.

## 1. What is worth protecting

| Asset | Why it matters | Where it lives |
|---|---|---|
| Money | A customer pays once, the right amount, to the right account; a refund goes out once | Stripe (cards), the shop's bank account (transfers), `payments`, `refunds` |
| Stock | One engine is sold to one buyer | `engines`, `allocations` |
| Customer data | Name, address, phone, email, vehicle, VIN, order history | `orders`, `leads`, `mail_outbox`, `reviews` |
| The bank details shown to customers | Changing them redirects every transfer | `settings` (`bank`), `orders.bank_snapshot` |
| Admin access | An admin can do all of the above | `admin_users`, `admin_sessions` |
| Secrets | `SESSION_SECRET`, Stripe keys, `JOBS_SECRET`, database and mail credentials | Environment only, never the repository or the database |
| The truth of the listings | A buyer decides on photos, condition and price | `engines`, `media_blobs` |

## 2. Who might attack

| Actor | Can do | Wants |
|---|---|---|
| Anonymous visitor / bot | Any request to public pages and API routes | Free goods, spam, data, a foothold |
| A customer | The above, plus the pages of their own orders | Not paying, paying less, someone else's order |
| Someone with a customer's mail or link | Open that customer's order page | The address, the order, a fraudulent cancel |
| Another website the victim visits | Make the victim's browser send requests here | Actions in the victim's name (CSRF), reading pages (framing, XSS) |
| Someone on the network path | Read or change traffic between browser, server, database, mail | Sessions, data, payment redirection |
| A staff member with a limited role | Their permissions | More than their role allows |
| Someone with a stolen admin password | Sign in, if nothing else stops them | Everything; first of all the bank details |
| A malicious or compromised dependency | Run code in the build or the server | Secrets, data |

Out of scope here: an attacker who already controls the server, the database, the hosting account, the
domain's DNS or the owner's mailbox. Those are prevented by the hosting set-up and the owner's own accounts,
not by this code.

## 3. Trust boundaries

```
 browser ──https──▶ reverse proxy ──▶ Next.js server ──TLS, verified──▶ PostgreSQL
    ▲                                   │      ▲
    │ hosted checkout                   │      │ signed webhooks
    └────────────── Stripe ◀────────────┘──────┘
                                        │
                                        └──▶ mail provider (Resend or SMTP)
              scheduler ──Bearer JOBS_SECRET──▶ /api/jobs/*
```

Nothing that crosses a boundary is trusted because of where it claims to come from: the browser's totals are
recomputed, the proxy's client address is taken from a configured position, a webhook is believed only with a
valid signature, the database server must present a certificate that verifies.

## 4. Payments

| Threat | Control | Guarded by | What is left |
|---|---|---|---|
| Pay less than the price by editing the request | The server prices every line from the stored listing; the browser's total is only compared (`expectedItemsCents`) and a difference refuses the order | `orders.test.ts` › "refuses an order whose prices changed"; `journeys.spec.ts` › "placing an order … with an amount, changes nothing" | — |
| Mark an order paid without paying (forged notification) | Webhooks are accepted only with a valid HMAC signature over the raw body, compared in constant time, and (Stripe) a timestamp within 5 minutes; bodies are cut off at 512 KB | `journeys.spec.ts` › "an unsigned or wrongly signed webhook is refused" | The Stripe path has not been exercised against Stripe itself: **not verified** without a Stripe test account |
| Replay a genuine notification | The event id is stored in the same transaction as its effect; a repeat is acknowledged and ignored | "acknowledges a repeated delivery without applying it twice" | — |
| A genuine notification for a different amount or currency | Never treated as paid: the order is flagged `payment_mismatch` and the team is mailed | "never treats a different amount as paid" | A person must resolve the flag |
| Pay twice (two tabs, double click, stale page) | One open checkout per order, enforced by a unique index; a stale page is closed at the provider first; a second payment that still arrives is flagged `duplicate_payment` | "never holds two open checkouts…", "flags a second payment…" | Refunding the duplicate is a manual step |
| Pay for an engine someone else got (late payment after expiry or cancellation) | If the unit is still free the order is completed; otherwise it is flagged `refund_due` and the team is mailed | "accepts a late payment…", "flags a payment that arrives after cancellation…" | Manual refund |
| Two buyers, one engine | Every order takes its unit in `allocations` under the engine's row lock; quote holds use the same table | "exactly one gets it", "races, many rounds" | The lock behaviour is proven on PostgreSQL only in CI (see the phase reports) |
| Refund twice / refund lost on a crash | A refund row is the idempotency key sent to the provider; one refund in flight per payment (unique index); the reconcile job finishes or flags what a crash left | "two refund clicks at once pay back once", "records a refused refund…" | Provider calls **not verified** against Stripe |
| The sandbox (which marks orders paid for free) reachable in production | The sandbox provider is never returned in production and the server refuses to start with `PAYMENTS_SANDBOX=true` there; the sandbox endpoint also checks the request's origin | `security.test.ts` › configuration | — |
| Live card payments switched on by accident | A live Stripe key works only with `PAYMENTS_LIVE=true` and only in production or staging; otherwise the server refuses to start | configuration tests | — |
| Redirect customers' bank transfers by changing the account in settings | Owner role only, password re-entered within 10 minutes, every owner and the sales inbox mailed with masked before/after, audit entry; each order keeps the account it was given | "keeps the account a customer was given…"; `journeys.spec.ts` › "the admin switches ordering on, with bank details…" | An owner whose password **and** second factor are stolen can still change it; the mail to the other owners is the alarm |
| Card data stolen from the shop | The shop never sees card data: payment happens on Stripe's hosted page; `form-action` allows posting only to this site and `checkout.stripe.com` | `headers.spec.ts` | — |
| The order link's secret leaking to the payment provider | Return addresses carry no secret since phase 2; the buyer's browser already holds the order's cookie | `journeys.spec.ts` › "a buyer pays by card…" (address ends `?paid=1`) | A buyer who returns from payment in a *different* browser sees "open this page from the link in your email" and uses the confirmation mail |
| Money is lost in rounding | Integer cents everywhere from the order onwards; totals are sums of stored parts | "stores and returns integers…" | Listing prices are still stored in euros and converted once, when an order is priced |

## 5. The order link

A buyer has no account. Their order page is opened by a secret (24 random bytes) in a link sent by mail.

| Threat | Control | Guarded by | What is left |
|---|---|---|---|
| Guess a link | 192 bits of randomness; only its SHA-256 is looked up; malformed tokens are refused before any query | — | — |
| The secret stays in the address bar, the history, a screenshot, a shared link | On first visit the link is exchanged: a route checks the secret, stores it in a cookie and redirects to the same address without it. The buyer who places an order gets the cookie directly and never has the secret in an address at all | `journeys.spec.ts` › "the mailed link opens the order once, leaving a cookie and an address without the secret" | The first request still carries it (a mail link has no other way); it is in no log line (`lib/log.ts` masks `t=`), and the response is `no-store` |
| A script on the page reads the secret | The cookie is `HttpOnly`; pages run under a nonce-based Content Security Policy | same test (`document.cookie` does not contain it); `headers.spec.ts` | — |
| The secret travels to other sites (carrier tracking, payment) | `Referrer-Policy: no-referrer` on every order address; the address holds no secret anyway | same test | — |
| One order's cookie opens another order | The cookie's path is `/orders/<ref>`: the browser sends it to that order's page and actions only | same test | — |
| Another site makes the buyer's browser cancel or pay | The cookie is `SameSite=Lax`, so a form on another site reaches no order; the action route also requires the request to say it is same-origin | `journeys.spec.ts` › review test (cross-site post → 403; post without the cookie → 404); `security.test.ts` › cross-site check | Browsers from before 2023 that send neither `Origin` nor `Sec-Fetch-Site` on these forms rely on the cookie rule alone |
| A wrong link overwrites a working cookie, locking the buyer out | The cookie is set only when the secret opens the order | same test ("a link with a wrong secret … does not undo the cookie that works") | — |
| Search engines or caches keep the page | `noindex`, `private, no-store` | header assertions in the same test | — |
| Whoever has the mail has the order | Inherent in mail links. The page allows: see the order, pay it, cancel it before payment, write or withdraw a review. It cannot change the address, the amount or where a refund goes | — | A stolen mailbox exposes the buyer's address and lets the thief cancel an unpaid order |
| A link that works forever | It works while the order exists; the cookie lasts 30 days and is renewed from the mail | — | **Owner decision:** whether links of long-finished orders should stop working (not implemented) |
| After erasure on request | The secret is replaced by a hash nothing produces and the encrypted copy is deleted | `privacy.test.ts` › "the links from their mails no longer open anything" | — |

## 6. The admin

| Threat | Control | Guarded by | What is left |
|---|---|---|---|
| Guess or stuff passwords | scrypt hashes; at most 5 failures per 15 minutes per network address *and* per account, counted in the database so several servers share them; unknown accounts take the same time as known ones | `security.spec.ts`; throttle code in `lib/auth.ts` | A slow, distributed attack on one account locks that account's sign-in for the window (availability, not confidentiality) |
| A stolen password | Two-factor sign-in (TOTP, replay refused, ten single-use recovery codes); required for every admin in production unless `ADMIN_MFA_REQUIRED=false`; changing bank details or the team needs the password again | `security.spec.ts` › two-factor journey; `security.test.ts` › RFC 6238 vectors | An attacker with the password, the phone and the session can do what the role allows |
| A stolen session cookie | `HttpOnly`, `Secure`, `SameSite=Strict`; only its hash is stored; sessions end after 8 hours idle and 3 days at most; password, role and two-factor changes end them; the Security page lists and ends sessions | `security.spec.ts` › "the security page lists this session and can end the others" | Theft from the admin's own machine (malware) is not preventable here |
| Nobody notices a break-in | Every sign-in, refusal, sign-out, second-factor failure and team change is written to the audit log and shown on the Security page (own account) and the Team page (all accounts) | `security.spec.ts` › "sign-in attempts are recorded…" | Nobody is *mailed* about unusual sign-ins; someone has to look |
| A limited role doing more than it may | 18 permissions, 6 roles; every admin page and every server action checks the permission on the server; navigation only hides | `security.spec.ts` › warehouse and finance journeys; `security.test.ts` › roles | New actions must add their own check: reviewers should look for `requirePermission` |
| Another site acting through a signed-in admin (CSRF) | `SameSite=Strict` session cookie; server actions accept only same-origin posts (framework check) | — | — |
| Script injection into admin pages (a customer's message shown to staff) | React escapes all text; the Content Security Policy runs only scripts carrying the request's nonce, so markup that slipped through still cannot execute | `headers.spec.ts` › "injected markup cannot run script", "the admin runs under the same policy without a violation" | Style attributes are allowed (`style-src-attr`): injected markup could restyle, not script |
| The admin shown inside another site's frame (clickjacking) | `frame-ancestors 'none'`, `X-Frame-Options: DENY` | `headers.spec.ts` | — |
| The first owner account | Created from `ADMIN_BOOTSTRAP_*` only when no admin exists; weak passwords refused; a warning stays until the variable is removed | configuration tests | The bootstrap password sits in the environment until someone removes it |
| A locked-out owner | `npm run admin:reset-mfa` on the server | — | Whoever can run commands on the server can reset two-factor: server access is the trust anchor |
| Customer data taken out through the admin | Export and erasure need the `customers.privacy` permission (owner, administrator); erasure also needs the password again and the address typed twice; both are logged with a fingerprint of the address | `security.spec.ts` › "customer data: export, then erase…"; `privacy.test.ts` | Lists of orders and enquiries are visible to roles that work with them; there is no bulk export |

## 7. Uploads

Only signed-in staff with `inventory.write` can upload, and only photographs of engines.

| Threat | Control | Guarded by | What is left |
|---|---|---|---|
| A file that is not a picture (script, HTML, SVG with script, polyglot) | The upload is decoded by `sharp` and must be JPEG, PNG, WebP, HEIC or AVIF; SVG is not accepted. What is stored is a **new JPEG** written by the server, never the uploaded bytes | `tests/integration/media.test.ts` › "refuses what is not a photograph", "keeps nothing that rides along with a real photograph" | A flaw in the image decoder (libvips) itself; kept current through `npm audit` |
| A decompression bomb | 12 MB per file, 50 megapixels per image, checked before decoding; the request is cut off at 40 MB | `media.test.ts` › "refuses an image that would decode to more than 50 megapixels" | Several large uploads in parallel by a signed-in member can use memory |
| Hidden data in photos (GPS position of the yard, camera owner) | Re-encoding drops metadata | `media.test.ts` › "keeps nothing that rides along…" (metadata and location gone) | — |
| A stored file served as a page | Served with its stored type (`image/jpeg`), `X-Content-Type-Options: nosniff`, and a policy that lets the response load and run nothing | `headers.spec.ts` › "an uploaded photo opened on its own may load and run nothing" | — |
| Path tricks (`../`) in file names | File names are never used: a photo is a database row addressed by a random id | — | — |
| Someone else's storage or bandwidth | Uploading needs a session and the permission | `security.spec.ts` › role journeys | — |

With `MEDIA_STORE=s3` the bytes of new uploads are kept in S3-compatible object storage instead of the
database (phase 3). What changes for security: the bucket's credentials are one more secret in the
environment; requests are signed (AWS Signature Version 4) and the endpoint must be https in production;
the bucket should be **private** — photographs are served by this site from `/media/<id>`, never by a public
bucket address, so nothing is gained by making it public. Deleting a photo deletes its object; if that
fails the object is left behind unreferenced and the failure is logged.

Customers cannot upload anything. If that changes (photos with a claim, documents for a trade account),
this section has to be rewritten first: an upload from a stranger is a different problem.

## 8. Everything else, briefly

| Area | Threat | Control | What is left |
|---|---|---|---|
| Public forms | Spam, scripted orders | Honeypot field, minimum fill time, per-address limits in the database, body limits (64 KB) | No CAPTCHA; a determined spammer with many addresses gets through to the "new" queue |
| State-changing API routes | Requests started by another site | Each must carry this site's `Origin` or the browser's `Sec-Fetch-Site: same-origin`; neither means refused | Not a defence against scripts and tools, which can send any header; those have no victim's cookies |
| Client address | Faking `X-Forwarded-For` to dodge limits | The address is read from a configured position from the right (`TRUSTED_PROXY_HOPS`) | A wrong setting for the hosting set-up makes limits too loose or too tight |
| Database connection | Reading or changing traffic to the database | When encrypted, the server's certificate is always verified (chain and host name), with the provider's CA in `DATABASE_CA_CERT` when needed; skipping the check is refused in production | A database on a private network may run unencrypted; the server warns at start |
| Logs | Customer data and secrets in logs | One logger that masks emails, IBANs, order secrets, keys and passwords | A developer bypassing it with `console.log` |
| Scheduled jobs | Anyone triggering expiry, reconciliation, retention | `Authorization: Bearer $JOBS_SECRET` (24+ characters, constant-time compare) | The secret is long-lived; rotate by changing the variable |
| Dependencies | A vulnerable or malicious package | Few runtime dependencies; lockfile; CI fails on high or critical advisories in what ships | A malicious release of a dependency before it is reported |
| Privacy | Keeping data longer than needed | Retention job (counters, sessions, mail texts after 90 days, address hashes after `RETENTION_IP_DAYS`); export and erasure of one customer on request | How long enquiries and accounting records are kept is the owner's decision (`RETENTION_LEAD_MONTHS`, accountant) |
| Usage statistics | Visitors tracked without agreeing; a third party's script running on the shop | Off unless configured. Nothing is sent before the visitor says yes; "do not track" browsers are never asked. No provider script is loaded: the page posts its own events to one configured origin, which is the only addition to the page policy (`connect-src`). Paths lose order references and query strings; search terms that could identify someone are recorded as "other" | The provider sees each visitor's IP address and browser, as any server contacted does. The cookie notice must be updated before this is switched on |
| Order documents | Someone else's invoice (name, address, VAT ID) | The buyer's address opens only with that order's cookie and answers "not found" otherwise, whether or not the order exists; the admin's needs `orders.read`. `private, no-store`, kept out of search engines | Whoever holds the order link can download the invoice, as they can read the order page |
| Order documents | An invoice altered later; a number used twice or skipped | An invoice is stored whole when it is issued and the PDF is produced from that record; the number is unique and taken from a counter row locked in the same transaction (`documents.test.ts`) | Numbering under real concurrency is proven only where the tests run on PostgreSQL: in CI, not locally |
| Replies from the admin | The shop's sender used to write to arbitrary addresses | A reply goes only to the address stored on that enquiry or order; it needs `leads.write` or `orders.manage`; length limits; a template placeholder left unfilled is refused; the text, the author and the delivery outcome stay in the timeline; an erased record cannot be written to (`admin.test.ts`) | What a member of staff promises a real customer in a reply is a matter of trust and of the record |
| Price import | A wrong or hostile sheet changes what customers are charged | `inventory.write`; at most 512 KB and 2000 rows; nothing is written on upload: every row's effect is shown first and applying is a second step; a row sets a verified price only when it is complete; every change is in the audit log | A plausible wrong price that a person confirms is applied |
| Inventory export | Text from a listing executing as a formula in a spreadsheet program | Cells that begin with `=`, `+`, `-` or `@` are written with a leading apostrophe; the download needs a session and `inventory.read` and is not cached | The file is outside the admin's protection once downloaded |
| Audit log viewer | Staff reading what colleagues did; personal data in log entries | `audit.read` (owner, administrator, finance). Privacy actions log a fingerprint of the address, not the address; address hashes are removed after `RETENTION_IP_DAYS` | The admin cannot edit the log; someone with database access can |
| Demo mode | Invented listings taken for stock, or mixed into real data | The mode refuses to start with a real database, a payment or mail provider, a storage bucket, or in production or staging; its database is in memory; the schema makes every demo listing an example record, which is never public in the shop (`demo.test.ts`, `demo.spec.ts`: three refused starts) | A demo shown on a laptop still looks like a shop: the banner on every page is what says it is not |
| Changing `SESSION_SECRET` | Orders or admins locked out by a rotation | Orders stay workable (their mails then carry the order page without the key; `orders.test.ts` › "after the session secret is changed") | Admins' two-factor secrets become unreadable and must be reset one by one (`RUNBOOK.md`, section 4); until then a code fails with an error, not a clear message |
| Transport | Plain http | HSTS header; cookies are `Secure` in production; `upgrade-insecure-requests` on https sites | TLS itself is the hosting's job |

## 9. Known gaps, in order of how much they should worry you

1. **Stripe has never been called.** Every payment rule is tested against the sandbox provider, which
   implements the same interface. Signature checking, checkout creation, expiry, refunds and reconciliation
   against the real API are unproven until someone runs them with a Stripe test account.
2. **Row locks are proven on PostgreSQL only in CI.** Local runs use the embedded database, which runs one
   transaction at a time. CI ran the integration tests (stock races, refunds, invoice numbering) and the
   browser journeys on PostgreSQL 17 for the first time on 2026-12-10, green (`upgrade/phase-7` at `9f6e0e7`). A local green run still
   proves nothing about locks: look at the CI run of the commit you are shipping.
3. **Nothing has run on real hosting.** No deployment, no hosted database (TLS, pooler, limits), no real mail
   provider, no real storage bucket. The Docker image has never been built.
4. **Nobody is alerted to suspicious sign-ins.** They are recorded and shown; no mail goes out.
5. **No CAPTCHA and no web application firewall.** Limits are per address.
6. **Order links do not expire.**
7. **There is no way to re-encrypt stored secrets under a new `SESSION_SECRET`.** Rotation works (see the row
   in section 8) but costs every admin a new two-factor set-up.

## 10. When to update this document

Change it in the same pull request as any change to: how money is taken or refunded, what the order link can
do, who can sign in or what a role may do, what can be uploaded and by whom, or any new place where data
leaves the system (a new mail, a new integration, an export).
