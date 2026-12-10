# Runbook

How to run EngineMarket: deploy it, back it up, restore it, change its secrets, and what to do when
something is wrong. Written for whoever is on the server, possibly in a hurry.

Commands are run in the repository folder on the server, with the server's environment loaded. Variables are
described in `.env.example`; what the application is made of is in [ARCHITECTURE.md](ARCHITECTURE.md).

**What has and has not been done for real.** Backup and restore were exercised on PGlite and on a local
PostgreSQL 18 on 2026-12-03 (see `LAUNCH_CHECKLIST.md`). The tests run on PostgreSQL 17 in CI, green since
2026-12-10. The Docker image has never been built, nothing has
been deployed to a hosting provider, and Stripe has never been called. The deploy steps below are therefore
the intended procedure, not a record of one: the first real deployment should be done on staging and this
file corrected where it was wrong.

## Quick reference

| I want to… | Command |
|---|---|
| See if the site is up | `curl -s https://<site>/api/health` → `{"ok":true,"db":"up"}` |
| See configuration problems, last job runs, the mail queue | `curl -s -H "Authorization: Bearer $JOBS_SECRET" https://<site>/api/health` |
| Run the scheduled jobs now | `npm run jobs` (or `npm run jobs -- expire` / `reconcile` / `mail` / `retention`) |
| Apply migrations | `npm run db:migrate` |
| Back up | `npm run db:backup` |
| Create or reset an admin | `npm run admin:create -- you@company.eu --role owner` |
| Reset an admin's two-factor sign-in | `npm run admin:reset-mfa -- you@company.eu` |

## 1. Deploy

### What the server needs

- Node 20.9 or newer (`.nvmrc`), or Docker.
- PostgreSQL 15 or newer, reachable through `DATABASE_URL`.
- The variables in `.env.example`. At least: `APP_ENV=production`, `DATABASE_URL`, `SESSION_SECRET`
  (32+ random characters), `NEXT_PUBLIC_SITE_URL`, `JOBS_SECRET` (24+), `TRUSTED_PROXY_HOPS`, and a mail
  provider. In production and staging the server **refuses to start** when a required value is missing or
  unsafe, and says which.
- HTTPS in front of it (the host's proxy or load balancer).
- A scheduler that can call a URL or run a command every 10 minutes.

### The first deployment

1. Create the database. Set the variables.
2. `npm ci`
3. `npm run db:setup` — applies every migration and inserts the stock list from `data/inventory.seed.json`.
   Running it again changes nothing.
4. `npm run build` — `NEXT_PUBLIC_SITE_URL` must already be set: it is compiled into the pages.
5. `npm run start` (port 3000, or `PORT`).
6. Create the first owner: `npm run admin:create -- you@company.eu --role owner`. Sign in at `/admin` and
   set up two-factor sign-in. Do not leave `ADMIN_BOOTSTRAP_*` set.
7. Set up the scheduler: every 10 minutes `POST https://<site>/api/jobs/all` with the header
   `Authorization: Bearer <JOBS_SECRET>`, or run `npm run jobs` with `JOBS_SECRET` and `NEXT_PUBLIC_SITE_URL`
   set. **Without it, expired holds are not released, lost payment notifications are not recovered and
   failed mails are not retried.**
8. Schedule the backup (section 2).
9. Check: the public health address answers `ok`; the detailed one shows no configuration errors, the jobs
   with recent times, and `mail` as `resend` or `smtp` (`console` means no provider is set: mails are printed
   to the log and not sent).
10. Work through `LAUNCH_CHECKLIST.md` before taking a real order.

With Docker: `docker build --build-arg NEXT_PUBLIC_SITE_URL=https://<site> -t enginemarket .`, then run the
image with the same variables. The image holds no secrets and runs as a non-root user; its health check calls
`/api/health`. `docker-compose.yml` is for local and staging-like trials only.

### A new version

1. **Back up first** (`npm run db:backup`) when the version contains a new file in `db/migrations/`.
2. Get the code, `npm ci`.
3. `npm run db:migrate`. Migrations take a database lock, so several servers starting at once is safe. With
   `DB_AUTO_MIGRATE=true` the server does this itself on start.
4. `npm run build`, then restart the process.
5. Check the health address and open one engine page and `/admin`.

The data cache is tied to the build: a new build starts with an empty cache. Never point two servers with
different databases at one `.next` folder.

### Going back

- **Code only**: deploy the previous version the same way. The migrations so far only add tables, columns,
  indexes and constraints, so older code has run on a newer schema, but this is not tested as a guarantee:
  read the migration before relying on it.
- **Data too**: restore the backup taken in step 1 (section 3). Orders placed since that backup are lost;
  decide that with the owner, not alone.

## 2. Back up

`npm run db:backup` writes one file into `BACKUP_DIR` (default `./backups`) and keeps the newest
`BACKUP_KEEP` (default 30):

- with `DATABASE_URL`: `enginemarket-<time>.dump`, made by `pg_dump --format=custom --no-owner`. The
  PostgreSQL client tools must be installed, in the server's major version or newer.
- without: `enginemarket-<time>.tar.gz`, an archive of the embedded database's folder. Stop the server
  first: the embedded database allows one process at a time.

What a backup contains: everything, including customers' names and addresses, uploaded photographs (unless
`MEDIA_STORE=s3`: then the photographs are in the bucket and need the bucket's own versioning or backup) and
admins' password hashes. **Treat the file like the database**: encrypted storage, off the server, limited
access.

What it does not contain: the environment (secrets), and `media/originals` (in the repository).

Do, on the real hosting:

- run it daily from the scheduler and copy the file somewhere that is not the server;
- switch on the provider's point-in-time recovery as well, if it has one;
- **restore one backup as a test** before launch and then a few times a year. A backup nobody has restored
  is a hope.

## 3. Restore

### PostgreSQL

Into a **new, empty** database (the safe way; then point the application at it):

```bash
createdb enginemarket_restored
pg_restore --no-owner --dbname "postgres://<user>@<host>/enginemarket_restored" backups/enginemarket-<time>.dump
```

Then set `DATABASE_URL` to the restored database, run `npm run db:migrate` (a backup from an older version
gets the newer migrations) and restart.

In place, over a damaged database (stops being reversible when it starts; stop the application first):

```bash
pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" backups/enginemarket-<time>.dump
```

### Embedded database (PGlite)

`npm run db:restore -- backups/enginemarket-<time>.tar.gz` restores into `PGLITE_DIR` (default
`.data/pglite`). It **refuses a folder that is not empty**: move the old one away first.

### After any restore

- Orders, payments and enquiries made after the backup are gone from the database but not from the world.
  Compare with the payment provider's dashboard and the team's mailbox for that period, and re-enter or
  refund what is missing.
- Run `npm run jobs` once: holds that ran out in the meantime are released, and payments still marked
  pending are looked up at the provider.
- Restart the application (the data cache must not outlive the data it was read from).

## 4. Rotate secrets

Change a secret when someone who knew it leaves, when it may have leaked, and otherwise yearly. Every secret
lives only in the server's environment: change the variable, restart every server.

| Secret | How | What happens |
|---|---|---|
| `JOBS_SECRET` | Generate 24+ random characters, set it on the server **and** in the scheduler | Until both match, the scheduler gets `401` and no job runs. Nothing else is affected |
| `STRIPE_SECRET_KEY` | Roll the key in the Stripe dashboard, set the new one | Open checkouts keep working at Stripe; the server needs the new key to create and look up payments |
| `STRIPE_WEBHOOK_SECRET` | Roll the endpoint's signing secret in Stripe, set the new one | Notifications signed with the old secret are refused until the restart; Stripe retries them, and the `reconcile` job catches what is missed |
| Database password | Change it at the provider, update `DATABASE_URL` | The site is down between the two steps: do them together |
| Mail (`RESEND_API_KEY`, `SMTP_PASS`) | New key at the provider, set it | Mails queued meanwhile stay in the outbox and are retried |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | New key pair at the provider, set both | Uploads and photo reads from the bucket fail between the two steps |
| An admin's password | The admin changes it on the Security page, or `npm run admin:create -- <email>` sets a new generated one, shown once | `admin:create` ends all of that admin's sessions |
| `SESSION_SECRET` | See below | See below |

### `SESSION_SECRET` — read before changing

It encrypts two things stored in the database and keys two others. Changing it has these effects, all at the
moment of the restart:

1. **Admins' two-factor secrets can no longer be read.** A code entered at sign-in fails with an error. For
   every admin with two-factor switched on, run `npm run admin:reset-mfa -- <email>`; they set it up again
   at their next sign-in. Do this in the same maintenance window, owners first.
2. **Mails for orders placed before the change no longer carry the private key in their link.** The order
   itself keeps working (covered by a test): later mails give the order page's plain address, which opens in
   a browser that has already opened that order and nowhere else. Links in mails **already sent** keep
   working, as do buyers' cookies. To give a buyer of an older order a link for a new device, there is no
   tool: answer them by mail with the information instead.
3. Rate-limit counters start again from zero (addresses are stored as keyed hashes).
4. With the payment sandbox (never in production), open sandbox payment pages stop verifying.

Admin sessions are **not** ended by this change. To sign someone out, an owner uses Team → sign out.

There is no way to re-encrypt the stored values with a new secret. If that is needed (a confirmed leak of
the old secret and of the database together), it is a development task, not a runbook step.

## 5. When something is wrong

First, for anything: look at the server's log (errors are JSON lines; each carries the route), and at the
detailed health address. Write down what you see and do before you change anything.

### The site does not answer, or `/api/health` says `"db":"down"`

1. Is the process running? Restart it; read the last lines it logged. A server that stops at start names
   the variable it does not accept.
2. `"db":"down"`: can the server reach the database (provider status, connection limit, an expired
   certificate, a changed password)? The application reconnects by itself when the database is back.
3. After recovery run `npm run jobs`.

### Money

**Never fix money in the database by hand.** Every order's history and the audit log are evidence.

| What you see | What it means | What to do |
|---|---|---|
| An order flagged **refund due** | A payment arrived for an order that could not be completed (cancelled, or the engine went to someone else) | Refund it from the order's page (`payments.refund`: owner, admin, finance) and tell the buyer |
| **Duplicate payment** | A second payment arrived for a paid order | Refund the second payment from the order's page |
| **Payment mismatch** | The provider reports an amount or currency that is not the order's | Compare with the provider's dashboard. Do not mark the order paid. Refund, and find out how it happened before anything else |
| **Refund failed** | The provider refused the refund | Read the reason in the history; refund from the provider's dashboard if needed and record what was done in a note |
| **Refund unknown** | The refund was sent and the answer was lost | Look in the provider's dashboard whether it exists **before** trying again. The `reconcile` job also settles these |
| A buyer says they paid; the order says awaiting payment | The notification was lost or the scheduler is not running | Run `npm run jobs -- reconcile`. Check when the jobs last ran. For a bank transfer: record it on the order's page once the money is on the statement |
| Payments arrive but no order becomes paid | Webhook secret wrong or endpoint unreachable | Stripe dashboard → webhook attempts. Fix the secret or the address; `reconcile` catches up |

### Mail is not arriving

1. Detailed health → `mail` (`resend`, `smtp`, or `console` when none is configured) and `mailQueue`.
2. The order's history or the enquiry's timeline shows each mail's outcome and the provider's error.
3. Fix the cause (key, sender domain, SPF/DKIM), then `npm run jobs -- mail`. A mail is tried six times;
   after that it is marked failed and must be sent again by hand from the mailbox.

### An admin account may be compromised

1. Another owner: Team → **disable** the account (it is signed out at once). When the person is reached:
   `npm run admin:create -- <email>` on the server sets a new password and enables the account again, and
   Team → reset two-factor makes them enrol again. Each of these ends that account's sessions.
2. Read Admin → Audit, filtered by that person, for the period. **Check the bank details in Settings
   first**: changing them redirects every transfer. Each order keeps the account it was given
   (`bank_snapshot`), so orders already confirmed are not affected by a later change.
3. Check listings (prices), refunds, the team list and customer-data exports in the same log.
4. If customer data was exported or seen: that may be a personal-data breach with a 72-hour duty to report.
   Tell the owner now.

### A secret may have leaked

Rotate it (section 4), then read the log and the audit trail from the time it may have leaked. A leaked
`DATABASE_URL` is a leak of all customer data: treat it as a breach.

### Two buyers for one engine

The database does not allow two holds on one unit ([decision 3](decisions/0003-stock-is-a-primary-key.md)).
If it seems to have happened, it is almost always a late payment: one order is paid and the other is flagged
**refund due**. Refund the flagged one. If two orders are both *paid* for one listing, stop selling that
listing (archive it in the admin), keep both histories untouched and call the developer.

### The stock shown is wrong

Public pages may lag a change by up to 60 seconds. Longer than that after a change made **in the admin** is
a bug: restart the server (which empties nothing by itself; the cache also ends on its own), and report it.
A change made directly in the database is picked up within 60 seconds.

### A customer asks what is held about them, or to be erased

Admin → Customer data (owner, admin). Export gives one file. Erasure asks for the password again and the
address twice, and shows what it will do first: an order still in progress blocks it (finish or cancel the
order); an order that was paid stays as an accounting record without its contact details, vehicle, notes and
private link; everything else is removed. Both are logged. How long paid orders are kept is the owner's and
the accountant's decision; nothing deletes them on a timer.

### "Demo" appears on the real site, or a `DEMO-` listing is visible

It should not be possible ([decision 7](decisions/0007-demo-mode.md)). Check that `DEMO_MODE` is not set on
the server: a production server refuses to start with it. Take a screenshot, note the address and call the
developer.

## 6. Local work

| Command | What it does |
|---|---|
| `npm run local` | From a fresh clone to a running shop: installs, writes `.env.local`, starts on port 3000 |
| `npm run demo` | The shop on six invented listings, in memory; prints a throwaway admin sign-in |
| `npm run test:report` | Runs every check and writes `docs/TEST_REPORT.md` from the results |
