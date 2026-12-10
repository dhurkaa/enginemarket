# 10. Payments behind one interface, a sandbox for tests, live cards behind a second switch

**Status:** in force.

## Situation

The order rules (who may pay what, when; what happens to money that arrives late, twice or in the wrong
amount) must be testable end to end without a payment provider's account, and must not change when the
provider does. Taking real money by accident, from a test or a half-configured server, must not be possible.

## Decision

- `lib/payments/index.ts` defines one provider interface (open a checkout, close it, look it up, refund,
  verify a webhook). Two implementations: **Stripe** (hosted Checkout; card data never reaches this server)
  and a **sandbox** that shows a local payment page, signs its own notifications and moves no money.
- The order service knows only the interface. Every rule is tested against the sandbox, including forged,
  repeated, late and mismatched notifications.
- **The sandbox cannot run in production**: the provider is never returned there and the server refuses to
  start with `PAYMENTS_SANDBOX=true`.
- **Live cards need two things**: a live Stripe key and `PAYMENTS_LIVE=true`. A live key without the switch
  stops the server.
- **Money is integer cents** in every order, payment and refund column.
- **Nothing about money is automatic when it is ambiguous.** A payment that does not fit is flagged on the
  order and mailed to the team; a person refunds.

## What it costs

- **Stripe has never been called.** The Stripe implementation is written against its documentation and has
  not been run with a Stripe account, in test mode or live. This is the first item of the threat model's
  known gaps and a launch-checklist step.
- Another provider (Comgate, GoPay, a bank's gateway) needs its own implementation of the interface.
- Flags need someone to look at the admin overview; the scheduler and the team mailbox must be set up for
  that to work.
