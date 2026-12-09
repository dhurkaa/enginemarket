-- Phase 3: the language a customer used, so that mails about their enquiry or order are written in it
-- and links in those mails lead to the site in that language. Existing rows are English.

alter table orders add column if not exists locale text not null default 'en';
alter table leads add column if not exists locale text not null default 'en';
