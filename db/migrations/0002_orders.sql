-- Version 2: direct ordering, payments and editable business settings.
-- Money is numeric(12,2) in EUR, gross (incl. VAT) unless the column says net. Unknown is NULL, never 0.

-- Business facts the team edits in /admin/settings (contact, company, bank, shipping, ordering switches).
create table if not exists settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists orders (
  id               uuid primary key default gen_random_uuid(),
  ref              text not null unique,                       -- EM-XXXXXXXX, shown to the customer
  token_hash       text not null,                              -- SHA-256 of the customer's private order link token
  token_enc        text not null,                              -- the token, AES-GCM encrypted, so later mails can repeat the link
  status           text not null
                   check (status in ('pending_confirmation','awaiting_payment','paid','shipped','delivered','cancelled','expired','refunded')),
  customer_type    text not null check (customer_type in ('private','business')),
  name             text not null,
  email            text not null,
  phone            text not null,
  company          text,
  vat_id           text,
  ship_name        text not null,
  ship_street      text not null,
  ship_postcode    text not null,
  ship_town        text not null,
  ship_country     text not null,
  vin              text,
  vehicle          text,
  notes            text,
  currency         text not null default 'EUR',
  items_gross      numeric(12,2) not null check (items_gross > 0),
  items_vat        numeric(12,2) not null check (items_vat >= 0),
  shipping_gross   numeric(12,2) check (shipping_gross >= 0),  -- NULL until the delivery price is confirmed
  shipping_vat     numeric(12,2) check (shipping_vat >= 0),
  total_gross      numeric(12,2) check (total_gross > 0),      -- NULL until it can be charged
  payment_method   text not null check (payment_method in ('card','bank_transfer')),
  confirm_reasons  jsonb not null default '[]',                -- why the order waits for the team before payment
  expires_at       timestamptz,                                -- the units are held until then
  confirmed_at     timestamptz,
  paid_at          timestamptz,
  shipped_at       timestamptz,
  delivered_at     timestamptz,
  cancelled_at     timestamptz,
  refunded_at      timestamptz,
  carrier          text,
  tracking_number  text,
  tracking_url     text,
  cancel_reason    text,
  ip_hash          text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists orders_status_idx on orders (status, created_at desc);
create index if not exists orders_email_idx on orders (lower(email), created_at desc);

create table if not exists order_items (
  id            serial primary key,
  order_id      uuid not null references orders(id) on delete cascade,
  engine_id     text not null references engines(id),
  sku           text not null,
  manufacturer  text not null,
  code          text not null,
  title         text not null,
  unit_gross    numeric(12,2) not null check (unit_gross > 0),
  unit_vat      numeric(12,2) not null check (unit_vat >= 0),
  vat_rate      numeric(5,4) not null,
  position      integer not null default 0
);
create index if not exists order_items_order_idx on order_items (order_id);

-- One row per unique unit that an open or paid order holds. The primary key is the guarantee that two
-- buyers can never hold the same engine, however close together they press "Place order".
create table if not exists allocations (
  engine_id   text primary key references engines(id) on delete cascade,
  order_id    uuid not null references orders(id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists payments (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references orders(id) on delete cascade,
  provider       text not null check (provider in ('stripe','sandbox','bank_transfer')),
  provider_ref   text,                                          -- checkout session id, or the transfer reference
  intent_ref     text,                                          -- the provider's payment id, needed for refunds
  status         text not null default 'pending'
                 check (status in ('pending','succeeded','failed','expired','cancelled','refunded')),
  amount         numeric(12,2) not null check (amount > 0),
  currency       text not null default 'EUR',
  checkout_url   text,
  refunded_amount numeric(12,2),
  last_event     jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index if not exists payments_order_idx on payments (order_id, created_at desc);

-- Webhook deliveries already handled: a repeated delivery is acknowledged and ignored.
create table if not exists webhook_events (
  provider     text not null,
  event_id     text not null,
  received_at  timestamptz not null default now(),
  primary key (provider, event_id)
);

create table if not exists order_events (
  id           serial primary key,
  order_id     uuid not null references orders(id) on delete cascade,
  actor        text not null,
  type         text not null,
  from_status  text,
  to_status    text,
  data         jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index if not exists order_events_order_idx on order_events (order_id, created_at);
