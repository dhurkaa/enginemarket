-- Phase 7: demo mode. A listing invented for showing the shop is marked as such, and the schema itself
-- keeps it harmless: a demo listing is always an example record. Example records are never public and can
-- never be ordered outside demo mode, so a demo row that ended up in a real database, by whatever route,
-- stays invisible there. Nothing in the application sets this column except the demo seeder.

alter table engines add column if not exists is_demo boolean not null default false;
alter table engines drop constraint if exists engines_demo_is_example;
alter table engines add constraint engines_demo_is_example check (not is_demo or is_example);
create index if not exists engines_demo_idx on engines (is_demo) where is_demo;
