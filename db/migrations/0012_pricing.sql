-- Public starting prices, supplier offers and price stewardship. Additive only: nothing existing is
-- renamed, dropped or rewritten, and accepted orders, payments and invoices are untouched.
--
-- Three amounts live apart on purpose (docs/PRICING_GUIDE.md):
--   supplier_offers.cost_cents   what a supplier asks us. Private, never public.
--   engines.starting_price_cents the advertised "Starting from" amount every visitor sees. Set only by an
--                                administrator; setting it is the approval. Not a contractual price.
--   the existing price_eur       the verified fixed selling price (price_mode = 'fixed'), unchanged: it is
--                                still the only amount the cart and checkout will charge.

create table if not exists suppliers (
  id          serial primary key,
  name        text not null unique,
  contact     text,
  notes       text,                                       -- internal commercial notes; never public
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists supplier_offers (
  id             serial primary key,
  engine_id      text not null references engines(id) on delete cascade,
  supplier_id    integer not null references suppliers(id) on delete cascade,
  -- What the supplier is offering for this listing. "bare" and "complete" as price lists write them;
  -- "unspecified" when the row did not say.
  configuration  text not null default 'unspecified'
                 check (configuration in ('bare','complete','short_block','long_block','unspecified')),
  condition      text not null default 'unknown' check (condition in ('new','used','remanufactured','unknown')),
  cost_cents     integer check (cost_cents > 0),          -- the supplier's price to us; a price is never 0
  availability   text,                                    -- as the supplier reported it; private
  status         text not null default 'pending_review'
                 check (status in ('pending_review','approved','rejected','superseded')),
  ambiguous      boolean not null default false,          -- the import could not match it with certainty
  review_note    text,                                    -- why it is ambiguous, or the reviewer's remark
  source         text,                                    -- the document it came from
  source_ref     text,                                    -- the row or page inside that document
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  updated_by     text
);
create index if not exists supplier_offers_engine_idx on supplier_offers (engine_id, status);
create index if not exists supplier_offers_supplier_idx on supplier_offers (supplier_id, status);

-- The public starting price and its stewardship. All amounts are whole cents (integer), like every other
-- money column since 0005. starting_price_cents set = approved by the administrator named in _updated_by.
alter table engines add column if not exists starting_price_cents integer check (starting_price_cents > 0);
alter table engines add column if not exists starting_price_source text;      -- 'manual' | 'import' | 'bulk' | 'offer:<id>'
alter table engines add column if not exists starting_price_updated_at timestamptz;
alter table engines add column if not exists starting_price_updated_by text;
alter table engines add column if not exists supplier_cost_cents integer check (supplier_cost_cents > 0);  -- private
alter table engines add column if not exists preferred_supplier_id integer references suppliers(id) on delete set null;
alter table engines add column if not exists pricing_notes text;              -- internal; never public

create index if not exists engines_starting_price_idx on engines (starting_price_cents) where starting_price_cents is not null;
