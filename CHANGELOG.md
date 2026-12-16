# Changelog

What changed in EngineMarket, newest first, for people who run or maintain it. The commit history has the
detail; each upgrade phase also has a report in `docs/reports/` with the output of its checks and what it
left unverified.

No version has been released or deployed yet: everything below is the state of the code, not of a running
shop. `package.json` stays at 0.1.0 until the first deployment.

## Unreleased

### Phase 10: commercial quality control (2026-12-16)

Added

- **The approved wordmark, everywhere.** The owner's approved logo — red E and M, the piston-and-conrod
  in place of the i's dot — replaced the old slashes mark across the site header, footer, phone menu,
  admin and sign-in, the favicon, mail headers and invoice headers (the last two as red-E/M type runs,
  since mails and the PDF writer set type, not artwork). The artwork was vector-traced from the approved
  file into `public/brand/` as on-light, on-dark and transparent SVG and PNG versions plus the piston
  mark alone; `components/brand.tsx` serves it.
- **Prices with real presence.** The advertised amount now leads its surface: ~46 px with the "Starting
  from" label above and the confirmation note below on listing pages, ~28 px on catalogue, search, saved
  and quick-view cards — strong typography in the data face, no promotional dressing.
- **"Ask about this engine."** Every listing now carries a third action beside the quote and
  compatibility requests: a question form (name, email, question) on the existing question-lead
  machinery, in all four languages — stored, numbered, mailed and answered like every other enquiry.

Verified

- A new end-to-end journey test: anonymous visitor asks from the listing page, receives a reference,
  the enquiry appears in the admin inbox tied to the listing, the team replies from the dashboard (the
  reply joins the timeline and the enquiry moves to contacted), then the status is moved by hand. Full
  sweep at desktop and phone widths; two mail tests updated for the new brand header.

### Phase 9: public starting prices and flexible commercial pricing (2026-12-15)

Added

- **Public starting prices.** Every visitor sees an administrator-approved "Starting from €X" on every
  surface a priced listing appears — homepage featured engine and profiles, catalogue, search and finder
  results, listing pages, quick view, comparison, saved engines, the printable sheet, share images and
  structured data (as an AggregateOffer `lowPrice`) — with no account, quotation or contact. Where no
  amount is approved the site still says "price on request"; nothing is invented, and the exact verified
  price, where one exists, replaces the starting price and remains the only amount checkout charges.
- **Pricing stewardship in the admin** (`/admin/pricing`): the pricing table with inline editing, search
  by code and part number, manufacturer, configuration, condition and supplier filters, price and
  recency sorting, a missing-price filter with a dashboard warning and navigation badge, and CSV export.
  Bulk changes (percent or euro amounts up or down, set exact, copy supplier cost plus a chosen markup)
  always preview before a confirmation applies them, recomputed under lock. Migration 0012.
- **Suppliers and offers.** Supplier records, CSV price-list import that files each row as an offer
  awaiting review (ambiguous code matches flagged, configurations never merged, new figures supersede the
  same supplier's earlier offer), side-by-side cost comparison, preferred supplier per listing, and an
  adopt step that copies a reviewed offer's amount — unchanged, no automatic margin — into the public
  starting price. Supplier identities, costs and notes never reach a public page, feed or export. The
  figures quoted from `Engines_Price_List ENG16.09.2026` seed as offers awaiting review.
- **Quotations.** A quote enquiry stores what the site advertised at that moment; the admin records the
  confirmed final price, delivery cost, VAT treatment, supplier and validity on the enquiry, which is
  marked quoted. Accepted orders, quotations and invoices are never rewritten by a price change.
- **Wording, in all four languages:** "Starting from" with "Final price subject to confirmation.", the
  delivery line "Delivery cost available on request, depending on the delivery address." on listing,
  cart, checkout and quote pages, and the standing price disclaimer on listing and ordering pages — both
  sentences editable per language under Settings → Pricing wording.
- **Records.** Every price change lands in the audit log with the amount before and after, who, when and
  the source; the listing editor shows the trail. New listings cannot be published without a starting or
  verified exact price. `docs/PRICING_GUIDE.md` (how the team runs prices) and
  `docs/LEGAL_REVIEW_REQUIREMENTS.md` (the open questions for the owner's lawyer; no terms were
  published) are new.

### Phase 7: handover (2026-12-10)

Added

- **Demo mode** (`npm run demo`): the shop on six invented listings in an in-memory database, with a banner
  on every page. It refuses to start next to a real database, a payment or mail provider, a storage bucket,
  or in production or staging. Migration 0011 (`engines.is_demo`, and a rule that every demo listing is an
  example record).
- **One-command local start** (`npm run local`): installs, writes `.env.local`, starts the server.
- **Test report from real runs** (`npm run test:report` → `docs/TEST_REPORT.md`).
- `docs/ARCHITECTURE.md` with the order and payment state machines, eleven decision records in
  `docs/decisions/`, `docs/RUNBOOK.md` (deploy, back up, restore, rotate secrets, incidents), this file.

Changed

- `robots.txt` is answered per request instead of being built once.
- A demo neither reads nor writes the on-disk data cache.
- `LAUNCH_CHECKLIST.md` and `docs/THREAT_MODEL.md` brought up to date with phases 3 to 7; the checklist has
  a new section for what nobody has verified for real yet.

Verified

- The upgrade branches ran in CI for the first time. On `upgrade/phase-7` all six jobs are green, among them
  the integration tests and the browser journeys on PostgreSQL 17. Getting there took three corrections to
  tests and one to the CI set-up (Lighthouse could not start Chrome there, so the speed budgets had never
  been measured in CI); the shop's code needed none. Budgets for the three measures that depend on the
  machine's speed are looser on CI than locally, and only there.

Fixed

- After `SESSION_SECRET` was changed, an order placed before the change could no longer be marked paid,
  shipped, delivered, cancelled or refunded. Its mails are now written without the private key in the link.
- The backup script's restore error pointed at instructions that did not exist; they are in the runbook.

Not built, on the owner's decision: phase 6, the trade portal.

### Phase 5: the admin as a team tool (2026-12-10)

Added

- Overview figures and charts; bulk actions on listings; price sheet export and import in the admin, with
  every row's effect shown before anything is written.
- Assignment of orders and enquiries to a person; a timeline per enquiry with replies, notes and the
  delivery outcome of each mail; saved filters; reply templates (none shipped: the team writes its own).
- Audit log viewer with a new permission, `audit.read` (owner, administrator, finance).
- Migration 0010.

Changed

- The command-line price tool and the admin share one set of price-sheet rules. Exported cells that begin
  like a spreadsheet formula are neutralised.
- Erasing a customer's data also removes message subjects and texts from an order's history.

### Phase 4: design and documents (2026-12-09 to 2026-12-10)

Added

- **Order confirmation and invoice as PDF** in four languages, from a PDF writer of the project's own with
  an embedded font. An invoice is stored as issued and numbered without gaps (`<year>-0001`). Migration 0009.
  Neither document exists until the company's legal name, address and VAT ID are entered.
- An HTML part for every mail, built from the plain text.
- Catalogue filter by engine family; "How an order goes" on the home page; a footer that leads on.
- Buttons that show they are working, a way on after a form is sent, errors where the eye is.

Changed

- Engine page: actions in reach at every width, gallery controls for touch.
- Links and controls are at least 44 px on touch screens.

Fixed

- A red rim around the studio renders.

### Phase 3: speed, search engines, languages (2026-12-09)

Added

- **Slovak, Czech and German** next to English: addresses (`/sk`, `/cs`, `/de`), texts, mails, search-engine
  alternates, one sitemap per language. Migration 0008. The translations are the developer's and have not
  been read by native speakers.
- A data cache for what public pages read, invalidated when it changes.
- A share image per engine.
- Optional S3-compatible storage for listing photos (`MEDIA_STORE=s3`). Migration 0007.
- Optional usage statistics (Plausible or Umami) only after the visitor agrees; no provider script, no cookie.
- Lighthouse budgets for four pages, enforced by `npm run lighthouse` and a CI job.

### Phase 2: security (2026-12-09)

Added

- A Content Security Policy with a per-request nonce, set in `proxy.ts`.
- State-changing API routes require the request to come from this site.
- The secret in a mailed order link is exchanged for an `HttpOnly` cookie and leaves the address bar.
- The database server's certificate is verified, with an option for the provider's own authority.
- Sign-in events in the audit log, shown on the Security and Team pages.
- Admin tool to export or erase one customer's data. Migration 0006.
- `SECURITY.md`, `/.well-known/security.txt`, `docs/THREAT_MODEL.md`.

### Phase 1: orders and money (2026-12-08)

Changed

- **Money is integer cents** in every order, payment and refund. Migration 0005.
- Every mail goes through an outbox written in the transaction of the change it reports, and is retried.
- Order transitions are guarded: each locks the order and checks the state it starts from.

### Phase 0: foundations (2026-12-08)

Added

- The environment is validated when the server starts; in production and staging a wrong or missing value
  stops it.
- CI: format, lint, types, unit tests, build; integration tests and the browser suite on PostgreSQL;
  dependency audit.
- `Dockerfile` and `docker-compose.yml` (never built: Docker did not start on the development machine).
- Prettier, `.nvmrc`, self-hosted fonts, a proprietary `LICENSE`.

### Before the upgrade brief (2026-12-08)

- Security foundations: configuration check, trusted client address, bounded request bodies, logs that mask
  personal data and secrets.
- Payments, refunds and stock allocation made safe under concurrency. Migration 0004.
- Admin roles and permissions, two-factor sign-in, session control, protection of the bank details.
- The storefront redesigned around the engine's data plate; a design system document; the admin's grouped
  navigation, command palette and overview.
