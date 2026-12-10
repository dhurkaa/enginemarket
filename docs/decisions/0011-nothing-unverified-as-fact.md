# 11. Every public fact carries a verification state

**Status:** in force. This is the project's first rule; the others bend around it.

## Situation

A buyer decides to spend several thousand euros on the strength of a listing: the engine code, the mileage,
the condition, the price. The repository started with listings in which some of those were known and some
were guesses, and nothing told them apart.

## Decision

- Each field of a listing has a state in `engines.field_status`: `verified`, `client_stated`, `reference`,
  `pending` or `flagged`. Only the first three are shown, and what the supplier stated is shown as stated.
- A listing can be published only when the rules in `lib/inventory/rules.ts` pass, and it can be ordered
  online only with a price **and** a VAT treatment that are both marked verified. Without them it is quoted
  by hand.
- Reference information about an engine family (output, applications) is kept apart from the listing, with
  its sources, and is labelled as reference, not as a statement about the unit.
- Reviews appear only when a buyer of a delivered order wrote one and staff published it. Nothing is seeded.
- Company details, warranty terms, response times and delivery prices are empty until the owner enters them.
  Pages built on them say what is missing instead of filling the gap.
- Example and demo records can never be public in the shop ([decision 7](0007-demo-mode.md)).
- The same rule applies to the project's own reports: a check that was not run is written down as not run.

## What it costs

- The site looks emptier than a competitor's until the owner confirms facts: no listing in the stock list
  has a price yet, so every one is "on request".
- Every new field that a visitor can see needs a decision about its verification before it ships.
- `PLACEHOLDER_DATA.md` and `LAUNCH_CHECKLIST.md` have to be kept true by hand.
