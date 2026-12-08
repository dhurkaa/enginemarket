# Unconfirmed data: check before launch

The inventory in `data/inventory.seed.json` holds **no invented values**. Everything not confirmed by the
supplier is empty (`null`) and every shown value carries its source (supplier's statement, manufacturer
figure, verified). This file lists what still needs a person. The same questions appear as **review flags** on
each listing in the admin, where they are resolved one by one; the database is the source of truth after
launch, not this file.

## Listings: open questions

Engine codes, fitment and condition must be checked against the manufacturer catalogue (ETK, EPC/WIS) or the
supplier's documents before they are marked verified.

| Listing | Engine | Status | About | What needs confirming |
|---|---|---|---|---|
| em-0001 | BMW B58B30B | published | code | Engine code is legible on the block stamping (photo 10). Confirm and mark verified. |
| em-0002 | BMW B58B30A | published | listingKind | Photos show cylinder heads and crankshafts only. Confirm what is offered, the quantity and whether heads are bare or assembled. |
| em-0002 | BMW B58B30A | published | photos | Two complete engines in this folder look like Mercedes M139 units and were held back (data/media-manifest.json, unassigned). |
| em-0003 | Mercedes-AMG 139580 | published | fitment | Fitment C 43 / GT 43 / SL 43 comes from the folder name only. Confirm per model and year against EPC. |
| em-0003 | Mercedes-AMG 139580 | published | photos | Crankshaft photos in this folder carry a BMW-style part number and were removed from this listing. |
| em-0004 | Mercedes-Benz 256930 | published | code | Label shows 256930 and part number A 256 010 08 03. Confirm and mark verified. |
| em-0005 | Mercedes-Benz 654920 | published | fitment | Sprinter fitment from the folder name only. Confirm model series, output and years. |
| em-0005 | Mercedes-Benz 654920 | published | photos | Five photos show an intercooler-type part marked 13 like the M139 set; held back until confirmed. |
| em-0017 | BMW B58B30C | published | code | Code from the folder name. Add a photo of the block stamping. |
| em-0018 | BMW B58 | review | listingKind | Short blocks found in the B58B30C folder. Confirm they are for sale, their exact code and the quantity before publishing. |
| em-0019 | BMW N55B30A | published | listingKind | Several part types and many units. Confirm what is offered, quantities, and whether parts are new or reconditioned. |
| em-0020 | BMW N54B30A | published | listingKind | Confirm parts offered and quantities. |
| em-0021 | BMW N52B30A | published | fitment | Folder note 'we install them like N55' is unclear. Do not state any N55 compatibility until the supplier explains it. |
| em-0024 | BMW S58B30A | published | code | Code from the folder name. Add a photo of the block stamping. |
| em-0025 | BMW W20K06U0 | review | code | W20K06U0 is the usual code for the i3 range extender but no code is legible in the photos. Confirm from the engine label before publishing. |

Specifically on **em-0002 (B58B30A)**: its photo folder holds cylinder heads, crankshafts and blocks, not a
complete engine. It is published as *components* (never as an engine assembly), its photographs show only those
parts, and two Mercedes-looking engines from the same folder were held back. Confirm with the supplier exactly
what is offered and in what quantity.

**em-0006 to em-0016** are invented example records from the first brief (VW, Skoda, Audi, Seat, BMW and
Mercedes diesels). They are drafts marked *example*, can never be published as they are, and have no
photographs. Replace them with real stock or delete them in the admin.

## Prices, mileage, condition

- **Prices:** none set. Every listing is "price on request" until an administrator enters a fixed price and
  marks it, and its VAT treatment, verified. Only then can it be ordered online.
- **Mileage and condition:** confirmed by the business on 2026-12-04: every unit in stock is new, 0 km. Set on
  all real listings (mileage 0 km, condition new, both verified).
- **Test results, compression, donor vehicle, included parts:** none recorded; confirmed in writing with the quote.
- **Engine family information** (`content/engines.en.ts`): published reference figures per engine family,
  researched 2026-12-04 with sources on each page. It describes the engine type, never this unit, and names
  where sources disagree (chiefly which BMW type code belongs to which car and output). Check it against ETK /
  EPC when the part numbers are confirmed.
- **Grades:** not shown on listings until `GRADES_CONFIRMED=true`. The grade descriptions on /standards are
  general and say they are not a guarantee or warranty policy.

## Photographs

- All listing photographs are the client's own, from the delivered photo folders (`media/originals`), assigned
  only on evidence (folder name, a visible code or label, matching timestamps); see `media/assignments.json`.
  Photos that could not be tied to a listing are held back with the reason (`unassigned` in the manifest).
- `public/cutouts/` holds the same photographs with the white backdrop removed for the dark stages
  (`npm run media:cutouts`). Workshop and pallet photos are shown as they are.
- Page heroes use five more of the client's photographs (`media/assignments.json` → `site`): N55 blocks
  (Sourcing), the i3 range extender in the workshop (Workshops), pistons (Standards), blocks on pallets
  (Delivery), block stacks (About). Confirm they may be shown publicly.
- The photos are WhatsApp exports (about 1024 px wide). For sharper large screens, send the originals.
- **Renders (AI-generated, home page only).** `public/renders/` holds studio renders of the N74B66C, S58B30A and
  139.580 and a 2.8 s film of the B58B30B, made with Higgsfield on 2026-12-05 from the listing photographs above
  (prompts, job records and the untrimmed files are in `owner-pack/` beside the repo). The home page labels them
  as renders ("From the studio"), each links to its listing, and each disappears if its listing is unpublished or
  sold (`lib/renders.ts`). Listing pages, galleries and page heroes keep the photographs. Confirm the owner is
  happy for renders to be shown, and remove a render when the unit it shows is sold.

## Business facts

Edited in `/admin/settings`; empty means "not shown".

| What | Status |
|---|---|
| Email `sales@enginemarket.eu` | Shown. Confirm the mailbox exists. |
| Phone, WhatsApp, opening hours, address | Empty, not shown. |
| Company name, address, register number, VAT ID, managing director | **Empty.** Needed for the imprint and invoices. |
| Bank details | Empty. Bank transfer is offered only once the IBAN is set. |
| Delivery prices per country | Empty. Delivery is priced by hand per order until rates are entered. |
| VAT on delivery | 23 % (Slovak standard rate) by default. Confirm with the accountant, and the treatment of cross-border B2B orders. |

## Policy text to confirm

- Terms of sale, privacy policy, cookie notice, imprint (`content/legal.en.ts`): drafts for a lawyer, marked as
  drafts on the site. The terms describe online ordering, holds and payment; the withdrawal right for distance
  sales must be checked.
- Response times are not promised anywhere ("we reply by email"). Add a time only when the business commits to one.
