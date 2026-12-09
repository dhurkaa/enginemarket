# Phase 3 report: speed, SEO and languages

Brief: [docs/UPGRADE.md](../UPGRADE.md), Phase 3. Branch `upgrade/phase-3`, cut from `upgrade/phase-2`.
Date: 2026-12-09. Machine: Windows 11, Node 26.13, Chrome. Nothing has been pushed.

Six commits, 120 files, +7,732 / −459 lines against `upgrade/phase-2`.

## The six items

| # | Item | State | Where | Test |
|---|---|---|---|---|
| 1 | Cache catalogue, engine pages and static pages; invalidate by tag from the admin actions; cart, checkout and order pages stay dynamic | **Done, with one deviation (below)** | `lib/cache.ts` (`cached`, `invalidate`), cached reads in `lib/inventory/public.ts`, `lib/inventory/car-tree.ts`, `lib/reviews/service.ts`, `lib/settings.ts`; invalidation wrapped around every function that changes public data (`lib/inventory/repo.ts`, `lib/orders/service.ts`, `lib/reservations.ts`, `lib/leads/service.ts`, `lib/privacy.ts`, settings, reviews) | `tests/caching.spec.ts`: a repeat view of home, catalogue, engine page and sitemap costs **zero** database statements; an admin change is visible on the next view; cart, checkout and order pages always read the database |
| 2 | Slovak, Czech and German: locale routing, translated messages, `hreflang`, a sitemap per locale, localised mails; reference data and legal texts stay English and are marked so | **Done; translations need a native read (below)** | `i18n/config.ts`, `i18n/request.ts`, `i18n/server.ts`, `i18n/link.ts`, `proxy.ts`, `messages/{sk,cs,de}.json` (788 texts each), `content/mails.ts`, `lib/seo/alternates.ts`, `lib/seo/sitemap.ts`, `app/sitemap.xml/route.ts`, `app/sitemaps/[file]/route.ts`, migration `0008_locale.sql` | `tests/unit/i18n.test.ts` (15), `tests/locale.spec.ts` (10, incl. a crawl of every page in every language for links that leave the language), Slovak order journey in `tests/journeys.spec.ts`, five translated pages in `tests/a11y.spec.ts` |
| 3 | `ItemList` on the catalogue; a price in the `Offer` only when verified; an Open Graph image per engine | **Done** | `lib/seo/structured.ts`, `lib/seo/share-image.ts`, `app/(site)/engines/[slug]/opengraph-image.tsx` | `tests/unit/seo.test.ts`, `tests/seo.spec.ts` |
| 4 | Keep database photos as the default; add an S3-compatible storage adapter behind the same interface | **Done; not run against a real provider** | `lib/storage/s3.ts` (own SigV4 signer), `lib/media.ts`, migration `0007_media_store.sql` | `tests/unit/storage.test.ts` (reproduces the four signatures in the AWS documentation), `tests/integration/media.test.ts` (against a local stand-in server) |
| 5 | Privacy-friendly analytics with consent, tracking search, enquiry sent, add to cart, order placed | **Done; not run against a real account** | `lib/analytics/core.ts`, `components/analytics.tsx`; Plausible or Umami, chosen by `ANALYTICS_PROVIDER` | `tests/unit/analytics.test.ts`, `tests/analytics.spec.ts` |
| 6 | Lighthouse budgets in CI for home, catalogue, engine page and checkout on mobile | **Done; has not yet run on a GitHub runner** | `scripts/lighthouse.mjs`, `scripts/lighthouse-budget.mjs`, `lighthouse-budgets.json`, CI job "Lighthouse budgets (mobile)" | `tests/unit/lighthouse-budget.test.ts` (7); the runner was also run with a deliberately too-tight budget and failed as it should |

## The deviation on item 1, and why

The brief asks for pages to be cached "using the caching model in the bundled Next 16 docs". That model
(Cache Components, `'use cache'`, prerendered shells) cannot be combined with what Phase 2 built: the bundled
docs say a nonce-based Content Security Policy needs every page rendered per request, and that prerendering is
incompatible with it. One of the two had to give.

I kept the Phase 2 policy and cached the **data** behind the pages instead of the pages themselves
(`unstable_cache` with tags, which the same docs describe). The HTML is still produced per request, but for
home, catalogue, engine pages, the car finder, reviews and the sitemaps a repeat view no longer touches the
database at all. Every function that changes public data invalidates the tag it affects in the same call, so a
change in the admin is on the site at the next view; as a safety net every entry also ends after 60 seconds.
Cache keys carry the build id, so a deploy never reads the previous build's entries. The cache is off in
development unless `DATA_CACHE=on`.

What this does not give: pages served from a CDN without reaching Node. If that matters more than the nonce
policy, the alternative is a hash-based policy with prerendered pages; that is an owner decision (below).

## What the new pieces do, in plain words

**Languages.** English keeps its addresses (`/engines`); the others live under their code (`/sk/engines`,
`/cs/engines`, `/de/engines`); `/en/…` redirects to the plain address. `proxy.ts` reads the language from the
address and hands the application the address without the prefix, so no route file moved and there is no
`[locale]` folder. Every internal link, form and redirect goes through one helper that keeps the visitor in
their language. Numbers, money and dates are written the way each language writes them. The language of the
page an order or enquiry came from is stored with it; mails to that customer are written in it and link into
the site in that language. Mails to the team and the admin stay English. A buyer can switch language on their
order page and stay signed in to it. The footer has the language switch.

**English only, marked so.** The legal texts and the engine reference information are shown in English on
every language, with a translated note saying so and `lang="en"` for screen readers. No legal text was
machine-translated; `content/legal.en.ts` is unchanged.

**Search engines.** Every page names its own address and its counterparts in the other languages
(`hreflang` with `x-default`). `/sitemap.xml` is an index of one sitemap per language. The catalogue carries
an `ItemList`. An engine's `Offer` has a price only when the price is verified (an unverified fixed price
cannot be public at all: saving one unpublishes the listing). Each engine has its own 1200×630 share image.

**Photos.** Stored in the database by default, as before. With `MEDIA_STORE=s3` and the `S3_*` settings, new
uploads go to an S3-compatible bucket; each photo remembers where it lives, so both kinds can coexist.

**Statistics.** Off unless configured. No provider script is loaded: the page sends the four events itself,
and only after the visitor says yes. Global Privacy Control and Do Not Track count as no. The choice can be
changed from the footer. Addresses sent never contain an order reference or a search for a part number.

**Lighthouse.** `npm run build && npm run lighthouse` measures the four pages on an emulated phone, three runs
each, and fails when a median misses its budget. Lighthouse is fetched by `npx` at a pinned version and is not
a dependency of the application.

## Dependencies

None added. The S3 signer, the analytics client and the message checker are written in the project;
Lighthouse runs through `npx` at `13.7.0`. `npm audit --omit=dev`: 0 vulnerabilities.

## Gates

All run on the final tree (`efa0630`), on this machine, on the embedded database.

| Gate | Result |
|---|---|
| `npm run format:check` | All matched files use Prettier code style |
| `npm run messages:check` | cs, de, sk match English (788 texts each) |
| `npm run lint` | exit 0, no warnings |
| `npm run typecheck` | exit 0 |
| `npm test` | 13 files, **245 passed** |
| `npm run test:e2e` | **151 passed** (4.7 min), one run, no retries, none skipped |
| `npm run lighthouse` | every page within its budget (table below) |

Lighthouse 13.7.0, mobile emulation, median of 3 runs:

| page | performance | accessibility | best practices | SEO | LCP | TBT | CLS | transfer |
|---|---|---|---|---|---|---|---|---|
| home | 100 | 100 | 100 | 100 | 1.25 s | 36 ms | 0 | 379 KB |
| catalogue | 99 | 100 | 100 | 100 | 2.03 s | 30 ms | 0 | 524 KB |
| engine page | 99 | 100 | 100 | 100 | 1.96 s | 36 ms | 0 | 407 KB |
| checkout | 100 | 100 | 100 | 63 | 1.24 s | 84 ms | 0 | 302 KB |

Checkout's SEO score is 63 because it is `noindex` on purpose; that is the one audit it fails, and it has no
SEO budget. Budgets: performance ≥ 90, the other scores ≥ 95, LCP ≤ 3.0 s, TBT ≤ 300 ms, CLS ≤ 0.05, and a
transfer limit per page of roughly 30% above today's size.

On the way to the green run, the first full run after the languages work had 150 passed and 1 failed: the
footer's language names ("Slovenčina", "Čeština") made English pages fetch the extended-Latin font file. Fixed
by setting those two words in the system font; the test that caught it is unchanged.

## Behaviour changes someone could trip over

- `/sitemap.xml` is now a sitemap **index**; the pages are in `/sitemaps/en.xml`, `sk.xml`, `cs.xml`, `de.xml`.
  Resubmit it in the search consoles.
- Addresses beginning `/sk`, `/cs`, `/de` and `/en` are now languages. No existing page used them.
- The order cookie is set four times, once per language path. Existing order links keep working.
- A change made directly in the database (not through the application) can take up to 60 seconds to show.
- Migrations `0007` (where a photo is stored) and `0008` (language of an order or enquiry) must be applied;
  both only add columns with defaults.
- New optional settings in `.env.example`: `DATA_CACHE`, `MEDIA_STORE` and `S3_*`, `ANALYTICS_*`.

## Not verified

- **PostgreSQL.** Everything above ran on the embedded database (PGlite). Docker does not start on this
  machine and the branches are not pushed, so the CI jobs for PostgreSQL have never run on Phase 2 or 3,
  including migrations `0007` and `0008`.
- **CI itself**, including the new Lighthouse job on a GitHub runner. The budgets come from this machine;
  Lighthouse simulates the network and CPU, but a slower runner may still land differently.
- **The translations.** I wrote the Slovak, Czech and German texts and mails. The checker proves they are
  complete and structurally correct (keys, placeholders, plural forms), not that they read well to a native
  speaker or use the trade's usual terms.
- **A real S3 provider** (AWS, Cloudflare R2, MinIO, Backblaze). The signer reproduces the published AWS
  examples and works against a local stand-in.
- **A real Plausible or Umami account.** The requests match their documented formats; neither service has
  received one.
- Stripe is still only exercised through the sandbox, as in earlier phases.

## Still open

- Share images are labelled in English on every language (one image per engine, not per language).
- Text typed into the admin (family descriptions, photo descriptions) is shown as entered, in every language.
  There are no per-language fields for listings.
- The admin is English only. The brief did not ask for more.
- `content/legal.en.ts` says the site sets no analytics cookies and does not mention the `em_order` cookie or
  the stored statistics choice. I did not edit it (the brief forbids changing its meaning); it is on
  `LAUNCH_CHECKLIST.md` for the legal reviewer.

## Decisions for the owner

1. **Translations.** Have a native speaker read `messages/sk.json`, `cs.json`, `de.json` and
   `content/mails.ts` before the languages go live, or launch English first and switch each language on after
   its review.
2. **Legal texts.** They stay English. If Slovak, Czech or German customers are to be bound by terms in their
   language, that needs a qualified translator, and the cookie notice needs the update noted above.
3. **Caching trade-off.** Keep the nonce policy with cached data (as built), or move to a hash-based policy so
   that pages can be prerendered and served from a CDN. The first is stricter; the second is faster at scale.
4. **Statistics.** Choose Plausible or Umami (or neither) and create the account; nothing is sent until
   `ANALYTICS_*` is set.
5. **Photo storage.** Stay in the database, or name a bucket. Moving existing photos to a bucket is not
   built; only new uploads go there.
6. **Pushing.** `upgrade/phase-0` to `upgrade/phase-3` exist only on this machine. Pushing them is what lets
   CI run the PostgreSQL and Lighthouse jobs for the first time.
