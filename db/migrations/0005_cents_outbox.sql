-- Version 5: order money as whole cents, and a mail outbox.
--
-- Money. Order, payment and refund amounts were numeric(12,2) and reached JavaScript as floating-point
-- numbers. They become integers holding cents, and the column names say so. Every existing value is
-- converted exactly (two decimals times 100). Listing prices (engines.price_eur) stay as entered by the
-- business, in euros; they are turned into cents in one place, lib/orders/pricing.ts.
--
-- Mail. Order and enquiry mails were sent after the database transaction, so a crash in between lost them.
-- They are now written to mail_outbox in the same transaction as the change they report, and a worker
-- delivers them with retries.

alter table orders alter column refunded_total drop default;
alter table orders
  alter column items_gross type integer using round(items_gross * 100)::integer,
  alter column items_vat type integer using round(items_vat * 100)::integer,
  alter column shipping_gross type integer using round(shipping_gross * 100)::integer,
  alter column shipping_vat type integer using round(shipping_vat * 100)::integer,
  alter column total_gross type integer using round(total_gross * 100)::integer,
  alter column refunded_total type integer using round(refunded_total * 100)::integer;
alter table orders rename column items_gross to items_gross_cents;
alter table orders rename column items_vat to items_vat_cents;
alter table orders rename column shipping_gross to shipping_gross_cents;
alter table orders rename column shipping_vat to shipping_vat_cents;
alter table orders rename column total_gross to total_gross_cents;
alter table orders rename column refunded_total to refunded_total_cents;
alter table orders alter column refunded_total_cents set default 0;

alter table order_items
  alter column unit_gross type integer using round(unit_gross * 100)::integer,
  alter column unit_vat type integer using round(unit_vat * 100)::integer;
alter table order_items rename column unit_gross to unit_gross_cents;
alter table order_items rename column unit_vat to unit_vat_cents;

alter table payments
  alter column amount type integer using round(amount * 100)::integer,
  alter column refunded_amount type integer using round(refunded_amount * 100)::integer;
alter table payments rename column amount to amount_cents;
alter table payments rename column refunded_amount to refunded_cents;

alter table refunds alter column amount type integer using round(amount * 100)::integer;
alter table refunds rename column amount to amount_cents;

-- Mail outbox ---------------------------------------------------------------------------------------------
create table if not exists mail_outbox (
  id               uuid primary key default gen_random_uuid(),
  entity           text not null check (entity in ('order','lead','system')),
  entity_id        text,
  kind             text not null,                      -- placed, paid, received, money_alert, bank_changed …
  audience         text not null check (audience in ('customer','business')),
  to_addr          text not null,                      -- empty when no inbox is configured: recorded as not sent
  reply_to         text,
  subject          text not null,
  body             text not null,
  status           text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  attempts         integer not null default 0,
  mode             text,                               -- resend | smtp | console, as it was when last tried
  last_error       text,
  next_attempt_at  timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  sent_at          timestamptz
);
create index if not exists mail_outbox_due_idx on mail_outbox (next_attempt_at) where status = 'pending';
create index if not exists mail_outbox_entity_idx on mail_outbox (entity, entity_id, created_at);
