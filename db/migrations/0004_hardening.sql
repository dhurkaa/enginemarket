-- Version 4: payment, refund and access hardening.
--
-- * one open card checkout per order (no second checkout page, so no second payment by accident)
-- * refunds as their own rows: partial refunds, one refund in flight per payment, failures recorded
-- * orders carry "attention" flags for money that needs a person (late, duplicate or unmatched payments)
-- * the bank details a customer was given are kept with the order, so a later change cannot redirect them
-- * one stock-allocation mechanism: quote holds (reservations) and orders both hold units in `allocations`
-- * granular admin roles, TOTP two-factor sign-in, idle session expiry and revocation
-- * a ledger of background job runs, for the health check
--
-- Written to be safe on a database that already holds real orders: nothing is deleted, existing rows are
-- brought into the new rules before each constraint is added.

-- Payments --------------------------------------------------------------------------------------------------
alter table payments drop constraint if exists payments_status_check;
alter table payments add constraint payments_status_check
  check (status in ('pending','succeeded','failed','expired','cancelled','refunded','partially_refunded','superseded'));
-- When the provider's checkout page stops taking money.
alter table payments add column if not exists expires_at timestamptz;

-- Older duplicate open checkouts for the same order are superseded by the newest one before the rule applies.
update payments p set status = 'superseded', updated_at = now()
 where p.status = 'pending' and p.provider in ('stripe','sandbox')
   and exists (
     select 1 from payments q
      where q.order_id = p.order_id and q.status = 'pending' and q.provider in ('stripe','sandbox')
        and (q.created_at > p.created_at or (q.created_at = p.created_at and q.id > p.id))
   );
create unique index if not exists payments_one_open_checkout
  on payments (order_id) where status = 'pending' and provider in ('stripe','sandbox');

-- Refunds ---------------------------------------------------------------------------------------------------
create table if not exists refunds (
  id            uuid primary key default gen_random_uuid(),   -- also the provider idempotency key
  payment_id    uuid not null references payments(id) on delete cascade,
  order_id      uuid not null references orders(id) on delete cascade,
  amount        numeric(12,2) not null check (amount > 0),
  status        text not null default 'pending' check (status in ('pending','succeeded','failed')),
  provider_ref  text,
  reason        text,
  error         text,
  actor         text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists refunds_payment_idx on refunds (payment_id, created_at);
create index if not exists refunds_order_idx on refunds (order_id, created_at);
-- One refund in flight per payment: a double click cannot send two refunds to the provider.
create unique index if not exists refunds_one_pending on refunds (payment_id) where status = 'pending';

-- Refunds recorded before this version become rows, so the ledger adds up.
insert into refunds (payment_id, order_id, amount, status, reason, actor, created_at, updated_at)
select p.id, p.order_id, coalesce(p.refunded_amount, p.amount), 'succeeded', 'recorded before version 4', 'migration', p.updated_at, p.updated_at
  from payments p
 where p.status = 'refunded' and not exists (select 1 from refunds r where r.payment_id = p.id);
update payments set refunded_amount = amount where status = 'refunded' and refunded_amount is null;

-- Orders ----------------------------------------------------------------------------------------------------
-- Money that needs a person: refund_due, duplicate_payment, payment_mismatch, refund_failed, refund_unknown.
alter table orders add column if not exists attention text[] not null default '{}';
-- The bank details the customer was given for this order (IBAN, holder, BIC, bank).
alter table orders add column if not exists bank_snapshot jsonb;
alter table orders add column if not exists refunded_total numeric(12,2) not null default 0;
alter table orders drop constraint if exists orders_refunded_total_check;
alter table orders add constraint orders_refunded_total_check check (refunded_total >= 0);
update orders o set refunded_total = coalesce((select sum(r.amount) from refunds r where r.order_id = o.id and r.status = 'succeeded'), 0)
 where o.refunded_total = 0;
create index if not exists orders_attention_idx on orders (created_at desc) where cardinality(attention) > 0;

-- Webhooks: the row is written in the same transaction as the change it causes, so a delivery that failed
-- half way is not remembered as handled and the provider's retry is applied.
alter table webhook_events add column if not exists outcome text;

-- One stock-allocation mechanism ------------------------------------------------------------------------------
alter table allocations alter column order_id drop not null;
alter table allocations add column if not exists reservation_id uuid references reservations(id) on delete cascade;
alter table allocations drop constraint if exists allocations_holder_check;
alter table allocations add constraint allocations_holder_check check (num_nonnulls(order_id, reservation_id) = 1);
-- Active quote holds take their unit, unless an order already holds it.
insert into allocations (engine_id, reservation_id, created_at)
select distinct on (r.engine_id) r.engine_id, r.id, r.created_at
  from reservations r
 where r.status = 'active' and r.ends_at > now()
 order by r.engine_id, r.ends_at desc
on conflict (engine_id) do nothing;

-- Admin roles, two-factor sign-in, sessions ----------------------------------------------------------------------
alter table admin_users drop constraint if exists admin_users_role_check;
-- Everyone who could do everything before keeps that: the existing admins become owners.
update admin_users set role = 'owner' where role = 'admin';
alter table admin_users add constraint admin_users_role_check check (role in ('owner','admin','sales','warehouse','finance','staff'));
alter table admin_users alter column role set default 'staff';
alter table admin_users add column if not exists totp_secret_enc text;          -- AES-GCM sealed base32 secret
alter table admin_users add column if not exists totp_enabled_at timestamptz;   -- null while enrolment is unconfirmed
alter table admin_users add column if not exists totp_last_step bigint;         -- a code is accepted once
alter table admin_users add column if not exists recovery_codes jsonb not null default '[]';  -- SHA-256 of unused codes
alter table admin_users add column if not exists password_changed_at timestamptz;

alter table admin_sessions add column if not exists last_seen_at timestamptz not null default now();
alter table admin_sessions add column if not exists mfa_ok boolean not null default false;
alter table admin_sessions add column if not exists step_up_at timestamptz;      -- last password re-entry, for bank changes
alter table admin_sessions add column if not exists ip_hash text;
create index if not exists admin_sessions_user_idx on admin_sessions (user_id);

-- Retention and jobs ---------------------------------------------------------------------------------------------
create index if not exists rate_events_at_idx on rate_events (at);

create table if not exists job_runs (
  id           serial primary key,
  job          text not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  ok           boolean,
  detail       jsonb not null default '{}'
);
create index if not exists job_runs_job_idx on job_runs (job, started_at desc);
