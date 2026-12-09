-- Phase 4: invoices. One per paid order, numbered without gaps within a year, and kept as issued.
--
-- The counter row for a year is locked while a number is taken, and the number is taken in the same
-- transaction that stores the invoice: if storing fails, the number is not used up. `data` holds the whole
-- invoice as it was issued (seller, buyer, lines, totals); the PDF is produced from it, so a later change of
-- the business's address or of an order cannot alter an invoice that already exists.

create table if not exists invoice_counters (
  year  integer primary key,
  last  integer not null check (last > 0)
);

create table if not exists invoices (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null unique references orders(id),
  number     text not null unique,            -- 2026-0001
  year       integer not null,
  seq        integer not null check (seq > 0),
  issued_at  timestamptz not null default now(),
  issued_by  text not null,                   -- 'system' (on payment) or the staff member who issued it
  data       jsonb not null,
  unique (year, seq)
);
