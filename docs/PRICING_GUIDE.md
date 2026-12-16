# Pricing guide for the team

How prices work on EngineMarket since phase 9, and how to run them day to day. Everything here happens in
the admin — no developer, no code change, no redeployment, no database commands.

## The three amounts, in one minute

| Amount | Where it lives | Who sees it |
|---|---|---|
| **Supplier cost** — what a supplier asks us | Pricing → offers, and per listing | Team only. Never the public, never search engines, never exports outside the admin. |
| **Public starting price** — the advertised "Starting from €X" | Per listing | Everyone, on every page the listing appears: catalogue, search, finder, listing page, quick view, comparison, saved lists, printed sheet, shared links. |
| **Exact verified price** — a fixed, VAT-stated selling price | Per listing (Inventory editor, "Price and availability") | Everyone. The only amount the cart and checkout will ever charge. |

A listing shows the exact price if it has one, else its starting price, else "price on request". Setting a
starting price **is** the approval: it is live on the site the moment you save it, and every change is in
the audit log with the old amount, the new amount, who, when and where it came from.

The starting price is indicative. A customer can always see it, but buying at it is not possible — the
"Request a quote" path leads to your confirmed offer. So the price can move with demand, supplier terms
and relationships without ever mischarging anyone.

## 1. Change one engine's starting price

Admin → **Pricing**. Find the listing (search by engine code, part number or `em-…`; filter by
manufacturer, configuration, condition, supplier). Type the amount into **Public starting price (€)** on
its row and press **Save**. Done — the site shows it immediately. The same field, with the supplier cost,
preferred supplier, private notes and the price history, is on the listing's editor under **Public
starting price** (Inventory → the listing → Pricing panel).

Clearing the field unadvertises the price: visitors see "price on request" again, and the listing joins
the missing-price list.

## 2. Update many prices at once

On the Pricing page, tick the listings (or "Tick every listing on this page"), choose the operation —
increase or decrease by a percentage, increase or decrease by a euro amount, set an exact price, or copy
the supplier cost plus a markup you choose — enter the number and press **Preview the change**. You see
every listing's current amount, proposed amount and the difference; listings that cannot be changed say
why and are left alone. Nothing is written until you press **Apply**. The amounts are recalculated from
the live data at the moment you apply, so a price that changed under you is never overwritten from a
stale preview.

## 3. Import a new supplier price list

Pricing → **Import a supplier price list**. Choose the supplier, name the source document (for example
`Engines_Price_List ENG16.09.2026.pdf`), and upload or paste the list as CSV with columns
`engine_code` (or `id`), `cost_eur`, and optionally `configuration` (bare, complete, short block, long
block), `condition` (new, used, refurbished), `availability`, `notes`. From a PDF, copy the table out as
CSV first — the figures must arrive exactly as the document states them.

Every row becomes a **supplier offer awaiting review**. Nothing public changes. The preview shows how each
row matched; a code that fits several listings is filed against each and flagged **check match** until you
settle it; rows that cannot be read are listed with the reason; a fresh figure supersedes the same
supplier's earlier offer for the same listing, configuration and condition. Bare and complete are never
merged just because they share an engine code.

Then go to **Review offers**: approve, reject, or **adopt** — adopting copies the supplier's amount,
unchanged, into the public starting price (tick "replace existing" if one is already set) and records it
as `offer:<id>` in the history. No margin is ever added on its own; add yours afterwards with the bulk
tools if you want one.

## 4. A second, cheaper supplier

Pricing → **Suppliers** → add the supplier, then import their list as above. Each listing can hold offers
from every supplier side by side; the pricing table shows the best open offer, and the offers page shows
them per listing with availability as each supplier reported it. A cheaper offer **never** replaces a
public starting price by itself — you choose, per listing or in bulk, and you can set the **preferred
supplier** on each listing (editor → Pricing panel) to record who you would source from.

## 5. Answer enquiries and confirm the final quotation

Every listing offers three ways in — **Request a quote**, **Check compatibility** and **Ask about this
engine** — and none needs an account. Each submission is stored, numbered (the customer sees the
reference at once and gets a confirmation mail), lands under **Enquiries**, and notifies the sales inbox;
if no mail provider is configured the dashboard says so in plain words. Open the enquiry to see the
customer, the listing it is about, their message and the whole communication history; reply right there
with **Write to …** (templates optional — a first reply marks the enquiry *contacted*), and move it along
New → Contacted → Quoted → Negotiating → Won / Lost.

For a quote request, the enquiry shows **what the site advertised at the moment they asked**.
In the **Quotation** panel enter the final product price (after checking supplier availability and cost),
the delivery cost once the carrier has priced the route, the VAT treatment, the supplier you'll source
from and how long the offer stands, then **Save quotation** — the enquiry is marked *quoted* and the offer
is on record. Send it with the message form as usual. The confirmed amount may differ from the advertised
one; the record of both is the point. Payment, holds and dispatch run through Orders exactly as before —
a customer is never charged an amount that wasn't confirmed to them.

## Housekeeping

- **Missing prices.** The Pricing page warns while any published listing still shows "price on request",
  the navigation badge counts them, and the *Missing a public price* filter lists exactly those. New
  listings cannot be published at all without a starting or verified exact price. Work the list to zero
  before the commercial launch.
- **Wording.** The delivery sentence and the price disclaimer (all four languages) are under Settings →
  *Pricing wording*. Empty fields mean the built-in translation.
- **Records.** Pricing → *Export CSV* writes the current table — configuration, supplier cost, starting
  price, who set it, when — for the business's own files. It contains supplier costs: treat it as
  confidentially as the admin itself.
- **What phase 9 deliberately did not touch:** authorization, payments, stock reservation, order totals,
  invoices, publishing permissions. Accepted orders and past quotations keep their amounts forever,
  whatever the advertised price does next.
