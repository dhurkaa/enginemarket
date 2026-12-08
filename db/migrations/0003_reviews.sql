-- Version 3: reviews from buyers whose order was delivered.
-- A review can only be written from the buyer's private order link, once per order, after delivery. The team
-- publishes every review that keeps to the published rules, good or bad, and records why one was not.

create table if not exists reviews (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null unique references orders(id) on delete cascade,
  rating         smallint not null check (rating between 1 and 5),
  body           text not null check (char_length(body) between 10 and 2000),
  display_name   text not null check (char_length(display_name) between 1 and 40),
  country        text not null,                                -- the delivery country, shown with the name
  engines        text not null,                                -- what was bought, e.g. "BMW B58B30B", copied from the order
  delivered_at   timestamptz not null,                         -- copied from the order: shown as "Delivered March 2027"
  status         text not null default 'pending'
                 check (status in ('pending','published','rejected','withdrawn')),
  reject_reason  text check (reject_reason in ('personal_data','offensive','unrelated','customer_request')),
  submitted_at   timestamptz not null default now(),
  moderated_at   timestamptz,
  moderated_by   text,
  withdrawn_at   timestamptz
);
create index if not exists reviews_status_idx on reviews (status, submitted_at desc);
