# Phase 4 report: storefront to a finished standard

Brief: [docs/UPGRADE.md](../UPGRADE.md), Phase 4. Branch `upgrade/phase-4`, cut from `upgrade/phase-3`.
Dates: 2026-12-09 to 2026-12-10. Machine: Windows 11, Node 26.13, Chrome. Nothing has been pushed.

Nine commits, 63 files, +4,221 / −189 lines against `upgrade/phase-3`.

## What the brief said, and what was found

The brief describes the storefront as it was some time ago. The design critique it asks for first (below)
found that several of its points were already built in earlier work, and where the real gaps were.

| Brief | Found | Done in this phase |
|---|---|---|
| Home "ends after the hero, three renders and a code list" | Not so: it already had the car finder, proof panel, services, questions and a closing band. Missing: how an order goes, and what is confirmed before dispatch | Added "How an order goes" (four steps) with "Confirmed in writing before dispatch"; car finder moved directly under the hero, renders below the proof panel |
| Red edge halo on the studio renders | Real: 0.27–0.41 % of each render was a pure-red outline | Removed (0.013–0.032 % left, scattered pixels); guarded by a test |
| Cards show only maker, code and family | Not so: they already show displacement, condition, mileage, availability and price or "on request" | Nothing to add |
| Same stage for every photo | Real: 3 of 12 cards were uncut photographs cropped on white | One stage for every card; a photograph stands on it whole, never cropped |
| Filters for engine family and availability | Family: missing. Availability: built, shown when it splits the stock | Family filter added |
| Engine page: empty band under the gallery | Real on screens under 720 px tall | Gallery stays beside the data from 480 px up, stage capped to the window |
| Main action reachable on phones | Already there (a bar at the foot). Missing on **desktop**, where the offer scrolls away | The bar now appears at every width |
| Related engines, price block | Already there | Reassurance lines moved into the offer panel, under the buttons |
| Footer: navigation, contact, payment methods | All three missing | Built; each fact shown only when set |
| Emails are plain text | True | Branded HTML part next to the text |
| PDF order confirmation and invoice | Missing | Built; exist only once company details and VAT ID are set |
| States | Empty and error states were good; gaps in pending, success and error visibility | Closed (below); route loading screens deliberately not added |

## The critique

Run with the `impeccable` skill before any change, as two independent reviews (a design review in a real
browser at 360, 768, 1280 and 1920 px, and the skill's detector on source and rendered pages).

**Score: 28 / 40** on Nielsen's ten heuristics ("good; address weak areas"). No blocker, 1 major, 32 medium, 39
minor findings. The detector found 10 minor items on the engine page (one text block wider than 80 characters;
nine single-word last lines) and nothing in the source.

The reviewer's verdict in one sentence: the data model and the voice are this business's own (every value with
its source, a car finder that refuses to claim fit), while the visual composition could belong to any dark
parts shop; the weakest moment of every page was the footer, where a buyer looking for who they would pay
found a logo and a tagline.

Questions skipped: the brief fixes this phase's scope, so the critique's closing questions to the owner were
not asked; what needs the owner is listed under "Decisions for the owner".

### Findings and what happened to each

Fixed (21, including the one major):

| ID | Finding | Fix |
|---|---|---|
| F60 (major) | Footer has no contact details or company identity | Contact details, stock location, and the company's registered details once entered |
| F61, F62, F63, F64 | Footer has no navigation, no payment methods, links to an empty reviews page, small targets | Three navigation columns; payment methods when ordering is on; reviews link only when a review exists; 44 px |
| F1 | No "how an order goes" on the home page | New section |
| F4 | Red rim on the renders | Removed |
| F9 | Renders ahead of the car finder | Reordered |
| F17 | Uncut photographs cropped on a white ground | One stage, never cropped |
| F18 | No engine-family filter | Added |
| F21 | "Mercedes-AMG" on cards, only "Mercedes-Benz" in the filter | Group labelled "Mercedes-Benz / AMG" while it holds AMG listings |
| F28, F59 | Touch targets under 44 px | 44 px on touch screens, measured by a test on seven pages |
| F36 | Empty column beside the data on short screens | Gallery stays, stage capped |
| F37 (in part) | Actions scroll away on desktop | Action bar at every width. Still open: the header's "Request a quote" does not carry the engine |
| F44, F45 | Gallery arrows cover the engine on phones; a zoomed photo cannot be moved by finger | Controls at the foot of the stage; drag to pan |
| F49 | Reassurance 1,250–1,700 px below the button | Inside the offer panel |
| F54 | "Sent" panel has no way on | "Close" in a dialog, "Back to the engine list" on a page |
| F55 | "Please check the form" when nothing is wrong | Says what happened and what to do |
| F56 | Error count for screen readers only | Shown above the send button too |
| F58 | Add to cart has no pending state | Says "Adding to the cart", takes no second press; same for pay and cancel |

Declined, with the reason:

- **F33, route loading screens.** The storefront navigates with ordinary links, so the browser keeps the old
  page until the new one arrives. A streamed loading screen would also turn "not found" pages and redirects
  into `200` answers, which is wrong for search engines and for the tests that check them.
- **F20, the facts row on cards.** The reviewer would drop condition and mileage because all current stock is
  new at 0 km. The brief asks for exactly these facts on the card, and they will differ once stock does.

Open (not done in this phase):

- **Copy that needs facts from the business:** F2 (the home questions tell the buyer what to ask instead of
  saying what is done), F3 (used-engine wording such as "donor vehicle" and "mileage evidence" while every
  listing is new), F42 ("Photos from the EngineMarket archive" reads as library images), F50 (nothing on
  returns or cover at the point of asking), F57 (the country list is the EU-27 while the site says "across
  Europe").
- **Data only the business can set:** F19 and F39 (no listing has a stock state or a price, so every card says
  "price and stock on request"), F11 (the proof panel's example shows an unverified engine code), F12 (the
  pallets photograph is a low-resolution export), F5 and F10 (cut-out fringe, a render cropped by its card).
- **Interaction:** F38 (two different forms for "Request a quote"), F41 (the car picked in the finder is not
  carried to the engine page and the form), F22 and F23 (no car finder on the catalogue; car results do not say
  which engine suits which generation), F24–F27 (filter drawer details), F34, F35, F67 (search suggestions are
  not links; forced capitals; the header search leaves the page), F40 (five actions in the offer panel), F65
  (the language switch is only in the footer), F66 (ten targets in the header).
- **Layout and type:** F6–F8 (hero on a phone, the featured tag's alignment above 1440 px, twelve targets in
  the hero), F13–F16, F29–F31, F43, F47, F48, F51–F53, F68–F71.
- **Not rechecked:** F32 (a 6 px gutter difference on car-result pages at 360 px), F46 (thumbnail rail height
  between 981 and 1100 px wide), F72 (a development-only badge).

## What the new pieces do, in plain words

**Mails.** Each mail is still written and stored as plain text. When it is sent it now has a second part: the
same content laid out with the brand's header, amounts in a table with the total last, facts such as bank
details in a table, and links as buttons. Nothing is added that the text does not say. No images, nothing
fetched from elsewhere, so it looks right where images are blocked.

**Documents.** An order has an order confirmation (the order as it stands; says it is not a tax document) and,
once paid, an invoice numbered `<year>-0001`, `-0002`, … without gaps. An invoice is stored as issued and never
changes afterwards, even if the company's address or the order does. Both are in the language of the order.
The buyer downloads them from the order page; staff from the order in the admin. Neither exists until the
company's legal name, full address and VAT ID are entered in Settings.

**Footer.** Navigation in three groups, the contact address, the stock location; the company's registered
details and the payment methods appear by themselves once they are set.

**Home.** "How an order goes": find the engine, send the VIN, get it in writing, pay and dispatch; and the five
things confirmed in writing before dispatch. Every sentence restates something the site already said on the
engine, standards or delivery pages.

**Catalogue.** A filter by engine family ("everything B58"), and one photo stage for all cards.

**Engine page.** The two actions follow the buyer down the page on every screen size; the gallery no longer
leaves an empty column on a short laptop screen; on a phone the gallery controls are finger-sized and a zoomed
photograph can be dragged.

## Dependencies

None added. The PDF files are written by a small writer in `lib/pdf` (about 400 lines) rather than a PDF
library; the brief allows a dependency only where it removes real risk, and the risk here (letters such as
Č, ž, ľ, ő printing wrongly) is removed by embedding a font, which the writer does. The font is Geist Regular
under the SIL Open Font Licence, shipped in `assets/fonts`, copied unchanged from the copy inside the `next`
package. `npm audit --omit=dev`: 0 vulnerabilities.

## Gates

All on the final commit (`0d0e8e9`), on this machine, on the embedded database.

| Gate | Result |
|---|---|
| `npm run format:check` | All matched files use Prettier code style |
| `npm run messages:check` | cs, de, sk match English (828 texts each) |
| `npm run lint` | exit 0, no warnings |
| `npm run typecheck` | exit 0 |
| `npm test` | 17 files, **283 passed** (245 at the end of Phase 3) |
| `npm run test:e2e` | **166 passed** (6.8 min), one run, no retries, none skipped (151 at the end of Phase 3) |
| `npm run lighthouse` | every page within its budget (table below) |
| Every page at 360, 768, 1280, 1920 px | 20 pages × 4 widths = 80 views: no sideways scroll, no console errors |

Lighthouse 13.7.0, mobile emulation, median of 3 runs, with nothing else running:

| page | performance | accessibility | best practices | SEO | LCP | TBT | CLS | transfer |
|---|---|---|---|---|---|---|---|---|
| home | 99 | 100 | 100 | 100 | 1.25 s | 111 ms | 0.001 | 328 KB |
| catalogue | 99 | 100 | 100 | 100 | 2.04 s | 69 ms | 0 | 527 KB |
| engine page | 99 | 100 | 100 | 100 | 1.96 s | 72 ms | 0 | 410 KB |
| checkout | 97 | 100 | 100 | 63 | 1.25 s | 176 ms | 0 | 305 KB |

### What was not green on the way, exactly

- **Browser suite, first full run:** 165 passed, 1 failed. The new family-filter test named the S58 family, and
  an earlier journey in the same run sells the only S58 engine. The filter was right; the test now takes its
  families from what is in stock. Second full run: 166 passed.
- **Lighthouse, three runs before the green one.** Two stopped with Chrome's "no trace recorded" error; the
  runner now retries a failed measurement up to three times (a measurement that succeeds is never repeated).
  The third completed but missed budgets: blocking time 375 ms on home and 468 ms on checkout (budget 300),
  checkout performance 88 (budget 90). The development server and other programs were running at the time;
  with the development server stopped the same build gave the table above. Blocking time is still two to
  three times the Phase 3 figures (36–84 ms), on a machine that was not idle. I did not find a cause in the
  code, and I cannot rule one out from these runs alone: the first run on a GitHub runner will show it.

## Behaviour changes someone could trip over

- Migration `0009_invoices.sql` adds two tables (`invoices`, `invoice_counters`); nothing existing changes.
- Entering the company's legal name, address and VAT ID in Settings now has effects: order pages show
  documents, every later payment issues a numbered invoice, and the footer shows the registered details.
- Mails now have an HTML part. The text part is unchanged.
- The studio render files in `public/renders` were rewritten (the red rim removed).
- Home page section order changed; `/engines` accepts `?family=`.
- A new file ships with the application: `assets/fonts/Geist-Regular.ttf` (126 KB).

## Not verified

- **PostgreSQL.** Everything ran on the embedded database. Docker does not start on this machine and nothing
  is pushed, so the PostgreSQL jobs have not run for Phases 2, 3 or 4. This matters most for the invoice
  numbering: the test that issues six invoices at once passes here, where writes run one at a time; the row
  locks that keep numbers free of gaps under real concurrency are exercised only on PostgreSQL.
- **Mails in real mail programs** (Outlook, Gmail, Apple Mail). The HTML was looked at in Chrome at 680 and
  375 px and read back from a stand-in mail server; no real mail program has shown it.
- **The invoice as a legal document.** It carries what an EU invoice is required to state as far as I know
  (seller and buyer with VAT IDs, number, dates, each line with net, rate, VAT and gross, totals by rate). No
  accountant has read it.
- **PDFs in Adobe Reader and in print.** Checked with poppler (text extracts letter for letter) and by
  rendering the pages; not opened in Adobe Reader, not printed.
- **Translations.** The new Slovak, Czech and German texts (footer, home section, documents, states) are mine,
  like the earlier ones.
- **The `design-taste-frontend` finish gate did not run.** Its checker scripts are not installed on this
  machine (only its instruction file is). Its checklist item I could verify myself, 44 px touch targets, is
  now a test. Its house rules (one section per screen, light pages, no VAT numbers on a page) conflict with
  this product and were not applied.
- **`ui-ux-behaves:audit`** ran as a pattern count over the storefront's components and messages (no
  configuration file was written): no "OK" buttons, no "are you sure", no disabled submit, no click handlers
  on non-controls except the zoom area of the photo viewer, which has a button for the same action. A clean
  count finds patterns, not missing states.

## Still open

- Credit notes for refunds, reverse-charge invoices and a separate billing address are not built.
- The header's "Request a quote" on an engine page opens the general contact form without the engine.
- Three listings (256.930, 654.920, N55B30A) have no cut-out; they stand on the stage as whole photographs.
- The home questions and parts of the standards page are written for used engines, while every listing is new.
- The open findings listed above.

## Decisions for the owner

1. **Invoices.** Should the shop issue invoices at all, or the accounting system? If the shop: have the
   accountant read a sample, and confirm the numbering series (`2026-0001` onwards) does not collide with one
   already in use. Until the company details are entered in Settings nothing is issued.
2. **Company details.** Enter the legal name, address, register number and VAT ID in Admin → Settings. That
   switches on documents and fills the footer and imprint.
3. **Stock and price per listing.** No listing has a stock state or a verified price, so every card and every
   engine page says "on request". This is the largest gap a buyer meets, and only the business can close it.
4. **Wording for new stock.** Decide what the site may say is done for every unit by default (checks,
   documents, cover, returns), so the questions section can answer instead of telling the buyer what to ask.
5. **Countries.** The forms accept the EU-27 only. Add the United Kingdom, Switzerland, Norway and others, or
   change "across Europe" to "across the EU".
6. **Renders.** They remain generated images on a site that promises its own photographs. Keep them (now
   without the red rim, and below the proof panel), or replace them with photographs.
7. **Pushing.** `upgrade/phase-0` to `upgrade/phase-4` exist only on this machine. Pushing is what lets CI run
   the PostgreSQL jobs and the Lighthouse budgets for the first time.
