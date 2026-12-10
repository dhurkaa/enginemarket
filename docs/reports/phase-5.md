# Phase 5 report: admin to product grade

Brief: [docs/UPGRADE.md](../UPGRADE.md), Phase 5. Branch `upgrade/phase-5`, cut from `upgrade/phase-4`.
Date: 2026-12-10. Machine: Windows 11, Node 26.13, Chrome. Nothing has been pushed.

Two commits, 41 files, +4,669 / −388 lines against `upgrade/phase-4`. Phase 6 (the trade portal) is skipped on
the owner's instruction.

## The five items

| # | Item | State | Where | Test |
|---|---|---|---|---|
| 1 | Overview: real figures over time (enquiries, enquiry-to-order rate, revenue, time to first reply, stock age), drawn with the `dataviz` skill; no figure the database cannot back | **Done** | `lib/admin/figures.ts`, `app/admin/(panel)/charts.tsx`, the "Over time" section of `app/admin/(panel)/page.tsx` | `tests/integration/admin.test.ts` › figures (2), `tests/unit/admin.test.ts` › figures (4), `tests/admin-team.spec.ts` › overview |
| 2 | Inventory: sorting, pagination, saved filters, bulk publish and archive, CSV import and export in the admin | **Done** | `lib/inventory/repo.ts` (`pageEnginesForAdmin`), `lib/inventory/price-sheet.mjs`, `lib/inventory/price-import.ts`, `lib/admin/saved-filters.ts`, `app/admin/(panel)/inventory/`, `app/admin/inventory/export/route.ts` | integration › inventory list (2), price sheet (2), saved views (1); unit › price sheet (5); browser › sort, saved view, bulk, export, import |
| 3 | Orders and enquiries: one timeline per record, assignment to a staff member, reply templates | **Done** | `lib/admin/timeline.ts`, `lib/admin/team.ts`, `app/admin/(panel)/team-ui.tsx`, `message-form.tsx`, `templates/page.tsx`, the order and enquiry pages | integration › assignment (2), templates and replies (3), orders (1); unit › timeline (3), templates (1); browser › templates, enquiry timeline, order timeline in the bank-transfer journey |
| 4 | An audit-log viewer, and the paid-after-close queue from Phase 1 | **Viewer done; the queue already existed** (below) | `lib/admin/audit.ts`, `app/admin/(panel)/audit/page.tsx` | integration › audit log; unit › audit; browser › audit log |
| 5 | The admin must work on a phone | **Done** | `app/admin/admin.css` (the last section), `data-table--stack` on the lists | browser › "on a phone the lists become records…" (7 pages at 390 px), and the older phone test (6 pages at 375 px) |

## What each piece does, in plain words

**Figures over time.** Five figures under the period totals on the overview. Each says how it is counted, on
the page:

- *Enquiries per week* and *money received per week* (payments minus refunds), as columns for the last twelve
  weeks. Each chart has "Show the numbers" with the same data as a table.
- *Enquiries that led to an order*: of the enquiries of the last 90 days (spam left out), the share that were
  marked "won" or whose e-mail address placed an order afterwards.
- *Time to first response*: the median time from an enquiry's arrival until someone first moved it on from
  "new", with a breakdown (within 1 hour, 4 hours, 24 hours, 3 days, longer) and a link to those still waiting.
- *Age of the stock on sale*: the median time since publication of the listings now on sale, with a breakdown.

Where there is nothing to count the figure shows a dash and says why, never a zero that looks like a result.

**Inventory.** Column headers sort; the list pages at 50; a stock filter joins the publication filter. Tick
listings and publish, unpublish or archive them together: a listing that may not be published is left as it is
and named with the reason. "Export CSV" gives the listings on screen as a price sheet; "Import prices" reads a
sheet back in two steps: first every row's effect is shown, and only on "Apply" are the good rows written, all
of them or none, each with an audit entry holding the old and the new price.

**Saved views.** "Save this view" on the inventory, orders and enquiries lists stores the filters on screen
under a name, for that member of staff.

**One timeline per record.** An order's history, its mails and their outcomes; an enquiry's status changes,
notes, notices and holds: each is now one list, oldest first, in plain words ("Paid a second time", "Mail to
the customer: on its way · not sent: no mail provider is configured").

**Assignment.** "Take it" or "Give it to" on an order or an enquiry; the lists filter by me, nobody or a
person and show who has each record. Changes appear in the timeline and the audit log.

**Reply templates and replies.** The team writes its own templates (Sales → Reply templates). On a record, a
reply is written in a form, optionally starting from a template with the customer's name, the reference and
the engine filled in. It is sent through the shop's mail outbox and stays in the timeline with what became of
it. A first reply marks a new enquiry as "contacted", which is what the response-time figure measures.

**Audit log.** Business → Audit log: who changed what and when, filtered by person, kind of action, record and
period. Read only. Visible to the owner, administrators and finance.

**Phone.** Below 720 px each list row becomes a block of labelled facts in two columns, and nothing scrolls
sideways.

## The paid-after-close queue

The brief lists it as something to build. It was built in Phase 1 and extended since: an order that receives
money after it closed, is paid twice, or whose refund fails is flagged; the overview's first row ("Money needs
a decision") and a notice on the orders list lead to `/admin/orders?attention=1`; the order page explains each
case and offers the refund or "dealt with"; the team gets an alert mail. I changed nothing there except that
these events now read in plain words in the order's timeline. Covered by the Phase 1 tests, which still pass.

## Choices worth knowing about

- **No reply templates ship with the shop.** A template is something said to a customer; the brief forbids
  inventing what the business says. The page starts empty and explains what templates are for.
- **A reply is sent by the shop, not from a staff member's own mailbox.** That is what lets it be recorded in
  the timeline and measured. "Open in my mail program" remains for those who prefer it; such a reply is not
  recorded unless a note is added.
- **A message with an unfilled `{placeholder}` is refused**, in the form and again on the server, so that no
  customer receives "Hello {name}".
- **The import can only do what the command line could**: give a published, real listing a verified price
  with its VAT and mark it in stock. It cannot create, delete or unpublish, and it will not touch a unit that
  is reserved or sold.
- **An exported cell that a spreadsheet would run as a formula gets an apostrophe in front.**
- **Charts.** One series each, so no legend; one validated colour; columns at most 24 px wide; the value
  written on the latest and the highest column only; a table view for each. The admin is light only, so there
  is no dark variant. Hover shows a value through the browser's own tooltip, not a custom layer.
- **Two commits, not ten.** The actions, the shared components and the style sheet serve several features at
  once and could not be split by file. The first commit is the price-sheet refactor on its own; the second is
  the rest, described feature by feature in its message.

## Dependencies

None added. `npm audit --omit=dev`: 0 vulnerabilities.

## Gates

All on the final tree (`2fb5824`), on this machine, on the embedded database.

| Gate | Result |
|---|---|
| `npm run format:check` | All matched files use Prettier code style |
| `npm run messages:check` | cs, de, sk match English (828 texts each) |
| `npm run lint` | exit 0, no warnings |
| `npm run typecheck` | exit 0 |
| `npm test` | 19 files, **314 passed** (283 at the end of Phase 4) |
| `npm run test:e2e` | **176 passed** (4.6 min), one run, no retries, none skipped (166 at the end of Phase 4) |
| `npm run lighthouse` | every page within its budget (table below) |
| Admin at 390 px | 13 admin screens: no sideways scroll |

Lighthouse 13.7.0, mobile emulation, median of 3 runs, with nothing else running:

| page | performance | LCP | TBT | CLS | transfer |
|---|---|---|---|---|---|
| home | 100 | 1.25 s | 33 ms | 0.001 | 328 KB |
| catalogue | 99 | 2.03 s | 32 ms | 0 | 527 KB |
| engine page | 99 | 1.96 s | 32 ms | 0 | 410 KB |
| checkout | 100 | 1.24 s | 71 ms | 0 | 305 KB |

This settles a question left open in the Phase 4 report: blocking time there was 69–176 ms and I could not
say whether the code or the machine was the cause. With the development server stopped the same storefront
measures 32–71 ms, as in Phase 3. It was the machine.

### What was not green on the way

- **Browser suite, first full run:** 168 passed, 1 failed, 7 did not run. An older journey looked for the
  wording of the order history I replaced ("not sent, mail not configured"). It now checks the timeline
  ("Mail to the customer: on its way · not sent: no mail provider is configured"). Second run: 176 passed.
- **New admin browser tests:** five runs failed before the sixth passed all ten. Every failure was in a test, not in the
  feature: a cache header written differently than I assumed, a signed-out request that is redirected to the
  sign-in page rather than answered with 401, a locator matching the framework's own announcer, an axis check
  that also counted value labels, and a regular expression mangled by the shell.

## Behaviour changes someone could trip over

- Migration `0010_admin.sql` adds columns to `orders`, `leads` and `lead_notes`, two tables (`saved_filters`,
  `reply_templates`) and two indexes. Nothing existing changes.
- A new permission, `audit.read`, held by owner, administrator and finance.
- The enquiry page no longer has separate "Internal notes" and "Notifications" cards, and the order page no
  longer has "History": all of it is in the timeline. "Reply by email" became a form; the mail-program link
  is still there as "Open in my mail program".
- The inventory list shows 50 listings per page instead of all of them.
- `scripts/prices.mjs` behaves as before but takes its rules from `lib/inventory/price-sheet.mjs`.

## Not verified

- **PostgreSQL.** As in every phase so far: Docker does not start here and nothing is pushed, so migration
  `0010` and the new queries (the weekly grouping, the conversion and response-time queries) have run on the
  embedded database only.
- **A real mail provider.** Replies were followed through the outbox to "not sent: no mail provider is
  configured" and, in Phase 4, the outbox was read back from a stand-in mail server. No reply has reached a
  real mailbox.
- **The figures on real data.** They are tested against rows written by the tests. With real enquiries the
  definitions may want adjusting (below).
- **Large inventories.** Paging and sorting are tested on the 25 seed listings; nothing here was measured on
  thousands.
- **Roles other than the owner in a browser.** The permission checks are in every action and page, and the
  role table is unit tested, but the browser tests sign in as the owner only.
- **The `ui-ux-chart` skill** named in the brief was not run; the charts follow the `dataviz` skill.

## Still open

- No bulk change of stock state or price from the list (prices go through the sheet).
- No import of new listings; a sheet prices listings that exist.
- Saved views are personal; there are no views shared by the team.
- Templates are in one language each; there is no per-language variant of a template.
- Customers' replies arrive in the shop's mailbox, not in the timeline: the admin sends mail, it does not
  receive it.
- The admin stays English.

## Decisions for the owner

1. **Write the reply templates.** The page is empty until the business writes what it wants to say: asking
   for a VIN, an engine that is sold, a quote.
2. **The two definitions.** "Led to an order" counts an enquiry marked won, or the same e-mail address
   ordering afterwards. "First response" is the first time an enquiry leaves "new". If the business answers by
   phone and does not mark the enquiry, the response time will look worse than it is: either mark enquiries as
   contacted, or reply from the record.
3. **Who may read the audit log.** Owner, administrator and finance today.
4. **Who may import prices.** Anyone who may edit listings today. Since a sheet sets what customers are
   charged, the owner may prefer to limit it to administrators.
5. **Pushing.** `upgrade/phase-0` to `upgrade/phase-5` exist only on this machine; pushing lets CI run the
   PostgreSQL jobs for the first time.
6. **Phase 7** (the handover pack: architecture, runbook, changelog, demo mode) is the only phase left, with
   Phase 6 skipped.
