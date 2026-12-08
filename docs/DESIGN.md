# EngineMarket design system

How the storefront looks and behaves, and why. Tokens live in `app/site.css` (`:root`); components in
`app/site.css`, `app/components.css`, `app/commerce.css` and `app/storefront.css`; all motion rules in
`app/motion.css`. The admin has its own stylesheet (`app/admin/admin.css`) built on the same tokens.

Before and after: `docs/screenshots/before`, `docs/screenshots/after` (`node scripts/screenshots.mjs <label>`).

## The idea: the data plate

Every engine carries a plate with its code, serial and part number. The site treats a listing the same way:

1. **Identifiers and figures are data, and look like it.** Engine codes, SKUs, part numbers and measured
   values are set in a monospaced face with a slashed zero. Codes mix 0/O and 8/B and are copied by hand
   into parts catalogues; the face is there so `B58B30B` cannot be misread.
2. **Every value names its source.** Verified on the unit, supplier's statement, or manufacturer figure.
   What describes the unit is kept apart from what describes the engine type.
3. **One stage for every engine.** Cut-out photographs stand on the same dark stage in cards, galleries,
   comparison and the hero, with a soft floor shadow. Photographs that are not cut out are shown as
   photographs, edge to edge.
4. **Red is rare.** It marks the brand, the one primary action on a screen, and the current item. It never
   means error, sold or warning; status has its own colours.
5. **Nothing invented.** No counts, reviews, delivery times or guarantees that the business has not
   confirmed. Where a fact is missing the interface says "on request".

## Colour

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0b0e10` | page ground |
| `--bg-2`, `--band` | `#101417`, `#12171a` | full-width bands, table section rows |
| `--panel`, `--panel-2` | `#14191d`, `#1c2328` | cards and panels; selected rows, floating layers |
| `--line`, `--line-2` | `#232a2f`, `#323a40` | hairlines inside a surface; a surface's own edge |
| `--ink`, `--ink-2` | `#f5f6f7`, `#d4d9dc` | text; secondary text |
| `--muted`, `--muted-2` | `#a7afb6`, `#838c93` | supporting text (passes AA on every dark surface); decoration only |
| `--red`, `--red-hi`, `--red-lo`, `--red-text` | `#d71935` … | primary button; focus ring and current marker; hover; red text on dark |
| `--ok`, `--warn` | `#5fc391`, `#e3ad55` | in stock / verified; reserved |
| `--light`, `--light-ink`, `--light-muted` | `#e3e7e9` … | the closing call to action, the only light ground |
| `--stage` | radial graphite gradient | behind every cut-out |

Surfaces are separated by hairlines, not shadows. The only shadow is under layers that float over the page
(the compare tray, the sticky header once scrolled).

## Type

| Role | Face | Size / weight | Class |
|---|---|---|---|
| Page title | Manrope 800, tracking −0.058em | `clamp(2.75rem, 5.6vw, 4.75rem)` | `.display.display--md` |
| Section statement | Manrope 800 | `clamp(2rem, 3.6vw, 3.25rem)` | `.display.display--sm` |
| Section title | Manrope 800 | `clamp(1.5rem, 2.2vw, 1.875rem)` | `.h2` |
| Lead | Manrope 400 | `clamp(1rem, 1.25vw, 1.1875rem)` / 1.6 | `.lead` |
| Body | Manrope | 0.9375–1rem / 1.6 | |
| Identifier, figure | Geist Mono 500–600, slashed zero, tabular | inherits | `.data` |
| Field name | Geist Mono 500, 0.6875rem, upper case, +0.08em | | `.label` |

Rules: words are never set in the data face (a condition "New" is text; "0 km" is data). `.label` names a
field or a section of data; it is not a decorative eyebrow above headings. One `h1` per page; engine codes
are the `h1` of their page.

## Space and shape

Spacing scale `--s-1 … --s-9`: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 72 · 112. Sections are separated by
`--section` (`clamp(56px, 8vw, 112px)`). Content width 1296 px plus a fluid gutter (`--gutter`).
Radii: 6 px controls (`--r-control`), 10 px cards and panels (`--r-card`), 4 px small tags. Fully rounded
shapes are limited to chips: search shortcuts in the hero, active filters, and the product-type tag.

Breakpoints in use: 1180 (cards 3 → 2), 980 (two columns → one, buy bar appears), 820 (filters → drawer),
760 (car finder and compare adapt), 540 (cards → 1), 420 (Saved moves into the menu).

## Components

| Component | Where | Notes |
|---|---|---|
| Listing card `.card` | `components/engine-card.tsx` | Maker, code, family, three facts, availability and price. The whole card is the link; save and compare sit above it. With a pointer they appear on hover or focus; on touch they are always shown |
| List view `.cards--list` | catalogue | The same markup as rows. `?view=list`, so a shared link opens the same view |
| Status `.status[data-status]` | cards, offer | hollow dot: on request · green: in stock · amber: reserved · grey: sold |
| Filters | `components/catalog-live.tsx` | Tick boxes that apply at once and live in the URL; each shows its count. A group appears only when it would split the stock. Drawer below 820 px. Works as plain forms without JavaScript |
| Offer panel `.offer` | engine page | Availability, price, the note, the actions, then save · compare · print |
| Spec list `dl.spec` | engine page, About section | Name, value, and the source when it is not "verified" |
| Plate `.plate` | home | A real listing's values with their real sources |
| Car finder `.car-finder` | home | Make → series → model in three columns; names the engine fitted at the factory and links to stock or to a sourcing request. Never claims a fit |
| Compare `.compare` | `/compare?ids=` | Up to three; units and engine-family figures in separate sections; rows that differ are marked on their name |
| Compare tray, Saved | `components/shortlist.tsx`, `lib/shortlist.ts` | Kept in the browser (localStorage), no account |
| Buy bar `.buy-bar` | engine page, ≤ 980 px | Quote and compatibility stay at hand while the actions are off screen |
| Buttons | `.btn--red` primary (one per view), `.btn--outline`, `.btn--ink` on light, `.tool-btn` for tools | 50 px, 40 px small |
| Empty states `.empty` | catalogue, saved, compare | Say what happened and offer the next step (clear filters, request sourcing) |
| Dialogs and drawers | `components/use-dialog.ts` | Native `<dialog>`: focus moves in, Escape closes, focus returns |

## Inner pages

Sourcing, workshops, standards, delivery and about share three sections (`components/site-sections.tsx`):

| Section | Class | Use |
|---|---|---|
| Steps | `.steps` | How a service works, in the order it happens. Numerals in the data face; a band by default |
| Fact grid | `.factgrid` | Two or three plain facts or tools, divided by hairlines, never boxed |
| Related | `.nextlinks` | Rows linking to the neighbouring services at the foot of the page |

Delivery lists the countries the checkout accepts straight from `config/site.ts`, so the page cannot drift
from what can actually be ordered.

## Admin

Light, for long sessions with tables (`app/admin/admin.css`, Geist and Geist Mono). The same rules apply:
figures and identifiers in the data face, hairlines instead of shadows, and the brand red only for the
current navigation item, the focus ring, and counts that mean money needs a person. The primary button is
ink, because red on an admin button reads as destructive.

| Part | Where | Notes |
|---|---|---|
| Navigation | `app/admin/(panel)/layout.tsx`, `admin-nav.tsx` | Grouped (Sales, Stock, Business); only what the role may open; counts of what is waiting. Below 960 px it becomes a strip that scrolls sideways |
| Command palette | `command-palette.tsx`, `GET /admin/search` | Ctrl K / ⌘ K. Pages filter as you type; from two characters it searches listings, orders and enquiries the role may read. Arrow keys, Enter, Escape |
| Overview | `app/admin/(panel)/page.tsx`, `lib/admin/overview.ts` | "Waiting for you" first (rows with nothing waiting are left out), then money and activity for 7, 30 or 90 days against the period before, latest orders and enquiries, inventory, system. Every figure is counted from the database; an empty shop shows zeros |
| Activity chart | `.bars` | One bar per day, orders on enquiries, with a text summary for screen readers |
| Cards and tables | `.admin-card`, `.data-table` | A wide table scrolls inside its card; the page never scrolls sideways |

## Motion

One system, driven by tokens (`--t-press` 160 ms … `--t-hero` 820 ms, `--ease`). Only `transform` and
`opacity` are animated.

- **Arrival**: hero lines rise in sequence (`.line-reveal`, `.seq [data-seq]`); content below the fold fades
  up once as it enters (`[data-reveal]`, `components/reveal.tsx`). Nothing is hidden if scripts fail.
- **Feedback**: buttons press 1 px; tools scale to 0.94; arrows nudge 2 px; the cut-out in a card eases to
  1.035 on hover; the compare tray slides in from below; dialogs rise 10 px.
- **Never**: scroll hijacking, looping decoration, motion that delays search, navigation or buying.
- `prefers-reduced-motion`: travel and stagger are removed; state changes stay.

## Accessibility

axe (WCAG 2.2 AA plus best practices) passes on every public page at phone and desktop width, including the
list view, Saved and Compare (`tests/a11y.spec.ts`). Real links and buttons throughout; toggles use
`aria-pressed`; the compare tray is `inert` while hidden; data tables have row and column headers; photos
carry descriptions; focus is always visible (2 px red ring, 3 px offset).

## Print

`@media print` in `app/storefront.css` turns an engine page into a specification sheet: photo, code, the
unit's data with availability and price as rows, then the engine-family reference. Navigation, actions and
trays are removed. "Print spec sheet" on the engine page calls the browser's print dialog (save as PDF).

## Adding to the system

- New value on a listing: add it to `summarise()` if cards need it; show its source on the engine page.
- New status: add a `data-status` rule to `.status`; do not use red.
- New section on a page: alternate ground with `.band` rather than boxing content in cards.
- Every string goes in `messages/en.json`.
