# Legal review requirements — pricing and the supplier model

Internal working paper, December 2026. Written for the sit-down between the business owner and a lawyer
qualified for Slovak and EU commercial and consumer law. Nothing in this document is legal advice, and
nothing below has been published on the site. The General Terms and Conditions themselves are **not**
drafted yet — deliberately: several questions below decide what they must say.

## What the site says today

The phase 9 update introduced public starting prices. The wording that now appears publicly, in all four
languages, is limited to:

- **"Starting from €X"** on every listing an administrator has priced, with **"Final price subject to
  confirmation."** beside it on the listing page and "Subject to final confirmation." where space is short.
- The delivery line the owner asked for verbatim: **"Delivery cost available on request, depending on the
  delivery address."**
- The owner's standing disclaimer: **"Prices are subject to change and should be confirmed before placing
  an order. We are still refining and updating the pricing information and want to ensure that all prices
  are verified before final confirmation."**

Both sentences are editable per language under /admin/settings without a deployment. The site makes no
claim anywhere about who owns the inventory, who the suppliers are, or EngineMarket's contractual role.
Supplier identities, acquisition costs and margins are never rendered into public pages, feeds, structured
data or exports (verified by automated tests, `tests/pricing.spec.ts`).

## The open question that shapes everything: EngineMarket's role

The owner's current thinking (quoted from the brief): positioned "strictly as a supplier — or rather, an
intermediary for our supplier … selling from their inventory or something along those lines." That is not
yet a legal structure. The lawyer should settle **which one of these EngineMarket actually is**, because
the obligations differ sharply:

1. **Seller in its own name** (buys from the supplier, resells — even back-to-back). EngineMarket carries
   the full seller's obligations: conformity, statutory warranty, returns, delivery risk.
2. **Commissionaire** (sells in its own name for the supplier's account).
3. **Agent / intermediary** (contract forms between customer and supplier; EngineMarket brokers it).
4. **Marketplace operator** (unlikely on the current design, which shows one seller).

Points the lawyer should be asked to confirm in writing:

- Calling ourselves an "intermediary" in the terms does **not** by itself remove consumer-law duties; what
  the checkout flow and invoices say, and whose name is on them, will usually control. Today the order
  flow, order confirmations and invoices are issued in EngineMarket's name — consistent with role 1, not 3.
- If role 3 is wanted, who issues the invoice, who receives the payment, who is liable for conformity and
  warranty claims, and how must the supplier be identified to the customer **before** the contract forms?
- Whether the supplier relationships need written back-to-back contracts covering availability, price
  validity, warranty pass-through and recourse when a supplier fails to deliver after we have confirmed.

## Advertised starting prices

- **Price indication rules.** The starting price is a genuine, administrator-approved amount taken from a
  supplier's current list, and sorting/search treat it as the price. The lawyer should confirm the
  "Starting from … subject to confirmation" pattern against Slovak price-indication law and the Unfair
  Commercial Practices Directive (bait advertising: we must be able to supply at or near the advertised
  amount, or clearly qualify it). Internal rule already enforced: a starting price is never invented,
  never €0, and listings without one say "price on request" rather than showing a fabricated figure.
- **VAT display.** Starting prices are currently shown without a VAT statement (the exact verified-price
  path states VAT explicitly). For consumers, advertised prices generally must be total prices including
  VAT. Decide: do the supplier's list prices include VAT, and must the starting-price label say so? The
  wording is settings-editable the moment the lawyer decides.
- **B2B vs B2C.** If the site serves both, whether prices must be shown gross, net, or both.

## The quotation and order flow

- A customer can request a quote at any time; the team confirms availability, final price, delivery and
  VAT, and records the offer with a validity date. The advertised amount at the moment of enquiry is
  stored on the enquiry. Confirm this two-step flow (invitation to treat → our binding offer → customer
  acceptance) is reflected in the future terms, including when exactly the contract forms.
- Nothing is ever charged at an unconfirmed amount: checkout remains restricted to listings with a
  verified exact price, and accepted orders, quotations and invoices are never rewritten when advertised
  prices change. These are code-level guarantees the terms can safely state.
- Delivery: no estimate is shown before the carrier has priced the route; the exact owner-approved
  sentence appears instead. Confirm any jurisdictions served where an indicative delivery cost must be
  stated earlier in the flow.

## Subjects the future terms must cover (checklist for the drafting session)

Contractual role and identity of the seller · ownership of inventory and passing of title · supplier
relationships and recourse · formation of contract and the status of advertised starting prices · final
quotations, their validity window, and price confirmation · availability confirmation · payment methods
and timing · VAT treatment for B2C, B2B and cross-border (OSS threshold handling already exists in
settings) · delivery terms, risk and Incoterms where B2B · compatibility/VIN confirmation and its limits ·
product condition and grading claims · warranty (statutory consumer rights cannot be waived; what, if
anything, beyond them) · returns and the consumer withdrawal right, including its exceptions for used
goods · cancellation · liability caps for B2B · applicable law and forum · ADR/ODR information duties ·
imprint and pre-contractual information duties.

## What must NOT be done without the lawyer

- Do not publish terms claiming EngineMarket owns all advertised inventory (today it does not), and do not
  publish blanket liability disclaimers.
- Do not present the "intermediary" label as settled, internally or to customers.
- Do not switch on grades-as-policy (`GRADES_CONFIRMED`) or reservations-as-binding-holds in production
  before the terms define them.

## Existing legal pages to revisit in the same session

`content/legal.en.ts` (and translations): terms of sale, privacy, cookies, imprint. The imprint and
company data under /admin/settings must match the registry before launch. The cookie notice already
promises to list analytics providers if any are enabled — unchanged in phase 9, nothing new is collected:
the pricing work added no cookies, no tracking and no new personal data.
