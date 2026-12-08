-- EngineMarket schema, version 1. PostgreSQL 15+ (and PGlite for local development).
-- Unknown values are NULL, never 0. Verification status per field lives in engines.field_status.

create table if not exists engines (
  id               text primary key check (id ~ '^em-[0-9]{4,}$'),
  sku              text not null unique,
  slug             text not null unique,
  manufacturer     text not null,
  engine_code      text not null,
  aliases          text[] not null default '{}',
  search_codes     text not null default '',            -- normalised code + aliases, for prefix search
  family           text,
  listing_kind     text not null default 'unknown'
                   check (listing_kind in ('complete_engine','long_block','short_block','cylinder_head','crankshaft','components','unknown')),
  fuel             text check (fuel in ('petrol','diesel','hybrid','electric')),
  displacement_cc  integer check (displacement_cc > 0),
  power_kw         integer check (power_kw > 0),
  mileage_km       integer check (mileage_km >= 0),       -- 0 is a real reading (new); unknown is NULL
  condition        text not null default 'unknown' check (condition in ('new','used','remanufactured','unknown')),
  test_status      text not null default 'unknown' check (test_status in ('tested','untested','unknown')),
  grade            text check (grade in ('R','A','B','C')),
  stock_status     text not null default 'on_request'
                   check (stock_status in ('available','on_request','reserved','sold','unavailable')),
  price_mode       text not null default 'on_request' check (price_mode in ('on_request','fixed')),
  price_eur        numeric(12,2) check (price_eur > 0),   -- a price is never 0; unknown is NULL
  vat_included     boolean,
  vat_rate         numeric(5,4) check (vat_rate >= 0 and vat_rate < 1),
  donor            jsonb,
  included         text[] not null default '{}',
  inspection       jsonb,
  documents        jsonb not null default '[]',
  field_status     jsonb not null default '{}',
  review_flags     jsonb not null default '[]',
  client_notes     text,
  internal_notes   text,
  publication      text not null default 'draft' check (publication in ('draft','review','published','archived')),
  is_example       boolean not null default false,
  reservable       boolean not null default false,
  featured         integer,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  published_at     timestamptz,
  constraint fixed_price_needs_amount check (price_mode = 'on_request' or price_eur is not null)
);
create index if not exists engines_publication_idx on engines (publication, stock_status);
create index if not exists engines_manufacturer_idx on engines (manufacturer);

create table if not exists engine_fitments (
  id          serial primary key,
  engine_id   text not null references engines(id) on delete cascade,
  make        text not null,
  model       text not null,
  year_from   integer,
  year_to     integer,
  note        text,
  status      text not null default 'pending',
  position    integer not null default 0
);
create index if not exists engine_fitments_engine_idx on engine_fitments (engine_id);

-- Uploaded photographs are stored in the database so every server instance sees them (no shared disk needed).
create table if not exists media_blobs (
  id            uuid primary key default gen_random_uuid(),
  content_type  text not null,
  bytes         bytea not null,
  sha256        text not null,
  size          integer not null,
  width         integer,
  height        integer,
  created_at    timestamptz not null default now()
);

create table if not exists engine_photos (
  id          uuid primary key default gen_random_uuid(),
  engine_id   text not null references engines(id) on delete cascade,
  url         text not null,
  blob_id     uuid references media_blobs(id) on delete set null,
  alt         text not null default '',
  role        text not null default 'view' check (role in ('view','identification','detail')),
  width       integer,
  height      integer,
  position    integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists engine_photos_engine_idx on engine_photos (engine_id, position);

create table if not exists leads (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique,
  kind            text not null check (kind in ('quote','question','compatibility','sourcing','trade','contact','delivery','reservation')),
  status          text not null default 'new'
                  check (status in ('new','contacted','quoted','negotiating','won','lost','spam')),
  customer_type   text check (customer_type in ('private','business')),
  name            text not null,
  email           text not null,
  phone           text,
  country         text,
  company         text,
  vat_id          text,
  engine_id       text references engines(id) on delete set null,
  engine_code     text,
  engine_url      text,
  vin             text,
  vehicle         text,
  message         text,
  details         jsonb not null default '{}',
  consent_at      timestamptz not null,
  ip_hash         text,
  user_agent      text,
  notify          jsonb not null default '{}',     -- what really happened to each email: sent | console | failed
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists leads_status_idx on leads (status, created_at desc);
create index if not exists leads_dupe_idx on leads (lower(email), kind, created_at desc);
create index if not exists leads_ip_idx on leads (ip_hash, created_at desc);

create table if not exists lead_notes (
  id          serial primary key,
  lead_id     uuid not null references leads(id) on delete cascade,
  author      text not null,
  body        text not null,
  created_at  timestamptz not null default now()
);

create table if not exists lead_events (
  id          serial primary key,
  lead_id     uuid not null references leads(id) on delete cascade,
  actor       text not null,
  from_status text,
  to_status   text not null,
  created_at  timestamptz not null default now()
);

create table if not exists reservations (
  id          uuid primary key default gen_random_uuid(),
  ref         text not null unique,
  engine_id   text not null references engines(id) on delete cascade,
  lead_id     uuid references leads(id) on delete set null,
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz not null,
  status      text not null default 'active' check (status in ('active','cancelled','converted')),
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists reservations_engine_idx on reservations (engine_id, status, ends_at);

create table if not exists admin_users (
  id             uuid primary key default gen_random_uuid(),
  email          text not null unique,
  name           text not null default '',
  password_hash  text not null,
  role           text not null default 'admin' check (role in ('admin','staff')),
  disabled       boolean not null default false,
  created_at     timestamptz not null default now(),
  last_login_at  timestamptz
);

create table if not exists admin_sessions (
  id          text primary key,              -- SHA-256 of the cookie token; the token itself is never stored
  user_id     uuid not null references admin_users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  user_agent  text
);

create table if not exists rate_events (
  key         text not null,
  at          timestamptz not null default now()
);
create index if not exists rate_events_idx on rate_events (key, at desc);

create table if not exists audit_log (
  id          serial primary key,
  actor       text not null,
  action      text not null,
  entity      text not null,
  entity_id   text,
  data        jsonb not null default '{}',
  at          timestamptz not null default now()
);
