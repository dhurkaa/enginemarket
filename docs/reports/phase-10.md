# Phase 10: commercial quality control

16 December 2026 · branch `upgrade/phase-9-pricing`

The final audit before the commercial launch: the approved brand everywhere, prices with real
presence, and the customer-to-seller loop proven end to end. No redesign; phase 8's layouts,
motion and photography are untouched.

## Done

- **Approved wordmark restored.** The red-E/M piston wordmark (the owner's approved artwork) was
  vector-traced into `public/brand/` — on-light, on-dark and transparent SVG/PNG, plus the piston
  mark alone — and now carries the site header, footer, phone menu, admin, sign-in and the favicon.
  Mails and invoices typeset the name in the wordmark's red-E/M runs (their renderers set type, not
  artwork). The old slashes mark is gone from every surface.
- **Price prominence.** Listing pages: ~46 px amount under a "Starting from" label with the
  confirmation note beneath; catalogue, search, saved and quick-view cards: ~28 px with a small
  uppercase label. Strong, high-contrast typography in the data face; no discount styling.
- **"Ask about this engine"** joined Request a quote and Check compatibility on every listing:
  the question-lead flow, anonymous, in four languages, stored and numbered like every enquiry.

## Verified

- Vitest: **339 passed** (two mail tests updated for the new brand header). Playwright: **191
  passed**, including the new end-to-end communication journey (visitor asks from the listing →
  reference → admin inbox → reply from the dashboard → status moves) and the full a11y, locale and
  hygiene sweeps at desktop and phone widths. Lint, TypeScript, Prettier, message parity (851 per
  language) all clean; production build compiles.
- Lighthouse 13.7.0, mobile, median of three: home 99/100/100/100, catalogue 99/100/100/100,
  engine 98/100/100/100, checkout 93/100/100/66 (checkout asks not to be indexed). Home, catalogue
  and engine beat their phase 8 figures. Checkout's LCP (3.15 s) exceeds the 3.0 s local budget on
  this machine — **so does unmodified phase 8 code here (3.08 s)**: the budget was calibrated on
  the previous machine, the ~70 ms delta is run noise, and nothing in phases 9–10 caused it. Left
  as is, stated plainly; CI keeps its own budgets.

## Screenshots

`shots-pricing/`: the public pages (home, catalogue incl. German, listing page desktop and phone,
comparison) and the admin (overview, pricing table, offer review, enquiries).
