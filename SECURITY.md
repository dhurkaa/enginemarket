# Security policy

EngineMarket takes orders, payments and personal data. If you have found a way to see or change something
you should not be able to, we want to hear about it before anyone else does.

## Reporting a problem

Report privately. Do not open a public issue, pull request or discussion for a security problem.

1. **GitHub private report** (preferred): on this repository, **Security → Report a vulnerability**.
   The repository owner has to switch this on once (Settings → Code security → Private vulnerability
   reporting); see "Owner checklist" below.
2. **The contact published by the running site**: `/.well-known/security.txt` on the shop's domain names the
   current address (the `SECURITY_CONTACT` setting, or the site's contact page when none is set).

Please include what you did, what you saw and what you expected, the address or file involved, and whether
you accessed anyone's data. A proof of concept helps; exploitation beyond what proves the problem does not.

## What you can expect

- An acknowledgement of your report and a contact for questions.
- An honest assessment: whether we can reproduce it, how serious we think it is, and what we will do.
- Credit in the fix's release notes if you want it.

We do not state response times here because none has been agreed by the business yet (see the owner
checklist). There is no paid bounty programme.

## Rules for testing

- Test against your own installation (`docker compose up`, or `npm run dev`); the repository runs fully
  on a local, embedded database with a payment sandbox. Do not test against the live shop's customers.
- No denial of service, no spam through the forms, no social engineering of staff, no physical access.
- If you come across personal data, stop, do not keep or share it, and tell us.
- Give us reasonable time to fix a problem before you write about it.

Research that follows these rules is welcome and will not be met with legal action from us.

## Scope

In scope: this repository's code and its default configuration — the storefront, checkout and order pages,
the admin, the API routes, the payment webhook handling, the job endpoints and the Docker image.

Out of scope: problems that need a compromised admin account or server, missing best-practice headers with
no demonstrated effect, the payment provider's own pages, third-party hosting, and reports from automated
scanners without a reproduction.

## Supported versions

Only the latest commit on the default branch is maintained. There are no long-term support branches.

## How the system is protected

- [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) — who could attack what, what stops them, and what is left:
  payments, the order link, the admin, uploads.
- [docs/SECURITY.md](docs/SECURITY.md) — status of each finding from the security audit, with the test that
  guards it.
- Dependencies: `npm audit --omit=dev --audit-level=high` runs on every push in CI and fails the build on a
  high or critical advisory in what ships.

## Owner checklist

Things only the business can do, none of which the code can decide:

- [ ] Switch on GitHub private vulnerability reporting for the repository.
- [ ] Set `SECURITY_CONTACT` to a mailbox that someone reads (`mailto:security@your-domain`).
- [ ] Decide who answers reports and how fast, then state it in this file.
