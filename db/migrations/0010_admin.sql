-- Phase 5: the admin as a tool for a team.
--
-- Assignment: an order or an enquiry can belong to one member of staff. Removing a member of staff leaves
-- their records unassigned, never deleted.
alter table orders add column if not exists assigned_to uuid references admin_users(id) on delete set null;
alter table leads add column if not exists assigned_to uuid references admin_users(id) on delete set null;
create index if not exists orders_assigned_idx on orders (assigned_to) where assigned_to is not null;
create index if not exists leads_assigned_idx on leads (assigned_to) where assigned_to is not null;

-- A reply written to the customer from an enquiry is kept with the enquiry's notes, marked as a reply, so
-- that the record shows what was said after the mail itself has left the outbox.
alter table lead_notes add column if not exists kind text not null default 'note';
alter table lead_notes drop constraint if exists lead_notes_kind_check;
alter table lead_notes add constraint lead_notes_kind_check check (kind in ('note', 'reply'));
alter table lead_notes add column if not exists subject text;
-- The mail that carried a reply, and what finally happened to it (sent, not sent, failed).
alter table lead_notes add column if not exists outbox_id uuid;
alter table lead_notes add column if not exists delivery jsonb;
create index if not exists lead_notes_outbox_idx on lead_notes (outbox_id) where outbox_id is not null;

-- Views a member of staff saved for themselves: a name for a set of filters on one of the lists.
create table if not exists saved_filters (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references admin_users(id) on delete cascade,
  scope       text not null check (scope in ('inventory', 'orders', 'leads')),
  name        text not null,
  query       text not null,                       -- the list's query string, without the leading "?"
  created_at  timestamptz not null default now(),
  unique (user_id, scope, name)
);

-- Texts the team reuses when writing to customers. The team writes them; none ship with the shop.
create table if not exists reply_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  subject     text not null,
  body        text not null,
  updated_by  text not null,
  updated_at  timestamptz not null default now()
);

-- The audit log is read by time and by actor in its viewer.
create index if not exists audit_log_at_idx on audit_log (at desc, id desc);
create index if not exists audit_log_actor_idx on audit_log (actor, id desc);
