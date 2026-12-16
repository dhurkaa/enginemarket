# Phase 9: public starting prices and flexible commercial pricing

15–16 December 2026 · branch `upgrade/phase-9-pricing` (on top of `upgrade/phase-8-editorial`)

The owner's instruction: every visitor sees a genuine "Starting from" price on every publicly listed
engine — no registration, no quotation, no contact — while pricing itself stays flexible, because final
amounts move with suppliers, demand and individual negotiations. A quotation confirms the final offer; it
does not reveal the initial price. This phase implements that across the storefront and the admin without
touching the phase 8 design, the order and payment machinery, or any accepted commercial record.

## What a visitor sees

A listing now has one of three public price states, decided in one place (`lib/inventory/rules.ts`):

1. **Exact verified price** — unchanged from before: shown with VAT, orderable where ordering is on, and
   still the only amount checkout will ever charge.
2. **Public starting price** — new: "Starting from €9,200 · Final price subject to confirmation." Shown to
   every visitor on the homepage featured engine and the engine profiles, catalogue and search cards, the
   finder preview, the listing page, quick view, comparison, saved engines, the printable sheet, the share
   image and structured data (an `AggregateOffer` with `lowPrice`). The listing page adds the owner's exact
   delivery sentence and the full pricing disclaimer; cart, checkout and the quote form carry them too, in
   all four languages (settings-editable per language). The quote path is the call to action: a starting
   price is indicative and cannot be charged.
3. **Price on request** — only where no administrator has approved an amount. Nothing is ever invented: no
   €0, no guessed figure, no price copied from a different configuration.

Engine families never flatten: a bare and a complete engine with the same code are separate offers with
separate amounts, and a listing shows only the amount for its own configuration.

## What the team got

- **/admin/pricing** — the pricing table: every listing with configuration and condition, the private
  supplier cost beside the public starting price and the exact price, who last set it and when, search by
  code or part number, filters (manufacturer, configuration, condition, supplier, missing price), price
  and recency sorting, CSV export, inline editing per row, and bulk operations (±%, ±€, set exact, copy
  supplier cost with a chosen markup) that always show a preview — current amount, proposed amount,
  difference, refusals with reasons — before a confirmation applies them, recomputed under lock.
- **Suppliers and offers** — supplier records with internal notes; CSV price-list import that files each
  row as an offer awaiting review (code and part-number matching, ambiguous matches flagged instead of
  guessed, unreadable rows refused with the reason, new figures superseding that supplier's earlier offer
  for the same listing, configuration and condition); a review queue where offers are approved, rejected
  or **adopted** — copying the supplier's amount unchanged into the public starting price, no automatic
  margin, with "replace existing" as a deliberate tick. A second, cheaper supplier can be added at any
  time; its figures never overwrite a public price on their own.
- **Quotations** — a quote enquiry records what the site advertised at that moment (server-read, never
  from the form); the enquiry page shows it, and a quotation panel stores the confirmed final price,
  delivery cost, VAT treatment, supplier and validity, marking the enquiry quoted. Sending remains the
  existing message flow; charging remains the existing order flow.
- **Guard rails** — a dashboard warning, navigation badge and filter for published listings still showing
  "price on request"; publication of a never-before-published listing refused until it carries an approved
  amount; every price change in the audit log with before, after, who, when and source, surfaced as the
  listing's price history. Supplier identities, costs and margins appear in no public page, feed, image,
  structured data or export (tested).
- `docs/PRICING_GUIDE.md` — the five workflows, step by step. `docs/LEGAL_REVIEW_REQUIREMENTS.md` — the
  open questions for the owner's lawyer; no terms were drafted or published, and nothing claims the
  intermediary question is settled.

## Data

Migration `0012_pricing.sql`, additive only: `suppliers`, `supplier_offers`, and seven stewardship columns
on `engines` (starting price in whole cents like every amount since 0005, its source, when and by whom it
was set, the private supplier cost, preferred supplier, private notes). No existing column changed; orders,
payments, invoices and quotes are untouched by design and by test. The supplier figures quoted in the
owner's brief from `Engines_Price_List ENG16.09.2026` seed as **offers awaiting review** for the listings
that exist (B58B30B, S58B30A, N63B44D — bare and complete each); the four rows with no matching listing
(N20/N26, B57D30A) are recorded as unmatched in `data/supplier-prices.seed.json` and invent nothing. The
full PDF was not available on this machine; the import page takes it as CSV the moment it is.

## Verification

- Production build, ESLint (with the known upstream JSX parser diagnostic, exit 0), TypeScript, Prettier,
  message parity (844 strings per language) all pass. `npm audit --omit=dev`: zero vulnerabilities.
- Vitest: **339 passed** (321 existing plus 15 new pricing units — visibility rules, publish gate, bulk
  arithmetic and rounding, refusals, supplier-sheet matching and ambiguity, JSON-LD privacy — and three
  existing suites grew).
- Playwright: **190 passed** — all 182 existing cases plus 8 new (`tests/pricing.spec.ts`): anonymous
  visibility on card, listing page, comparison and share data with no sign-in; the exact delivery and
  disclaimer sentences; inline admin edit appearing publicly at once; offer review and adoption; bulk
  preview-then-apply; all four languages; the advertised-price snapshot on a quotation and a differing
  confirmed offer; the publish refusal for an unpriced new listing; no supplier data in public output; no
  add-to-cart on an indicative price.
- Two regressions surfaced by the full suite were fixed, not worked around: the new publish rule first
  also blocked **re**-publishing existing stock (now only never-published listings are gated), and the
  third fact on the homepage profiles overflowed phone width by a pixel (the facts row wraps now, and the
  hero section clips the photo lens's decorative bleed, which the test's new diagnostics pinpointed).
- Screenshots in `shots-pricing/`: the public listing page, catalogue, homepage, comparison, German
  catalogue and phone layout; the admin pricing table before and after adoption, the offer review queue,
  a bulk preview deliberately left unapplied, and the editor's pricing panel.

## Limits, stated plainly

- The amounts now in the system are the six figures the owner's brief quoted. The complete supplier price
  list still needs to be imported (as CSV) and reviewed; until then most listings correctly show "price on
  request", and the admin warns about exactly those.
- VAT presentation on starting prices, and the business's legal role, await the lawyer —
  `docs/LEGAL_REVIEW_REQUIREMENTS.md` is the agenda. Wording is settings-editable so neither needs code.
- Local verification only: PGlite and the in-memory test database, sandbox payments, no live deployment,
  no merge. The PostgreSQL-only suites were not rerun on a real PostgreSQL in this phase.
