# 1. One Next.js application

**Status:** in force.

## Situation

The shop sells a few dozen engines, one unit each. Its load is small and its failure modes are about
correctness (selling one engine twice, losing a payment notification), not about scale. It is maintained by
one developer at a time.

## Decision

Everything is one Next.js application in one Node process: storefront, admin, JSON endpoints, payment
webhooks and the scheduled jobs. There is no separate API service, no message queue and no worker process.
Work that would usually go to a queue is done in two other ways:

- **In the transaction.** A status change, its history entry and its mails are written together
  ([decision 6](0006-mail-outbox.md)).
- **By a scheduler calling an endpoint.** `POST /api/jobs/<name>` with a secret runs expiry, payment
  reconciliation, mail retries and retention. Each job can run twice at once without harm.

## What it costs

- A slow job runs inside a web request and is bound by the host's request time limit.
- If the scheduler is not set up, holds are not released on time and lost payment notifications are not
  recovered. The detailed health endpoint shows when each job last ran; the launch checklist names the
  scheduler as a required step.
- Scaling out means running more copies of the same process. The code allows it (limits, sessions and locks
  are in the database), with one known effect: each copy keeps its own data cache for up to 60 seconds
  ([decision 4](0004-nonce-csp-and-data-cache.md)).
