-- Phase 2: a customer's data can be found by e-mail address, exported and erased from the admin.

-- When the personal data of an enquiry or an order was removed on request. Such a record is never mailed again.
alter table leads add column if not exists erased_at timestamptz;
alter table orders add column if not exists erased_at timestamptz;

-- Finding every order of one address (enquiries already have leads_dupe_idx on lower(email)).
create index if not exists orders_email_idx on orders (lower(email));

-- Sign-in history is read per account from the audit log.
create index if not exists audit_log_entity_idx on audit_log (entity, entity_id, id desc);
