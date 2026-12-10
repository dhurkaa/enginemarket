# 8. Buyers have no accounts: a private link, exchanged for a cookie

**Status:** in force.

## Situation

Someone who buys an engine does so once, perhaps twice. Asking them to create an account and remember a
password adds a step to the order and a password database to protect, for a page they will open a handful of
times.

## Decision

- An order page is opened by a secret (24 random bytes) in a link mailed to the buyer. Only the secret's hash
  is used to find the order.
- On the first visit the link is **exchanged**: the secret is checked, stored in an `HttpOnly` cookie whose
  path is that one order, and the browser is sent to the same address without it. The secret does not stay in
  the address bar, the history or a screenshot. The browser that placed the order gets the cookie directly.
- What the page allows is limited to what the holder of the mailbox should be able to do: see the order, pay
  it, cancel it before payment, write or withdraw a review. Not: change the address, the amount, or where a
  refund goes.
- A copy of the secret is kept encrypted with `SESSION_SECRET`, so that later mails can repeat the link.

## What it costs

- Whoever has the buyer's mail has the order page. That is inherent in mail links.
- **Links do not expire** while the order exists. Whether links of long-finished orders should stop working
  is an open owner decision (threat model, section 5).
- Changing `SESSION_SECRET` makes the encrypted copies unreadable. Orders stay workable: mails for older
  orders then carry the order page's address without the key, which opens in a browser that already holds
  the cookie and nowhere else (runbook, "Rotate secrets").
- There is no "my orders" page. A buyer with two orders has two links.
