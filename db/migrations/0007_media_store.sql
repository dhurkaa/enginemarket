-- Phase 3: a photograph's bytes can live in S3-compatible object storage instead of this table.
-- The row stays either way: it is what a listing's photo points to, and it says where the bytes are.

alter table media_blobs add column if not exists store text not null default 'database';
alter table media_blobs alter column bytes drop not null;
alter table media_blobs drop constraint if exists media_blobs_store_check;
alter table media_blobs add constraint media_blobs_store_check
  check ((store = 'database' and bytes is not null) or (store = 's3' and bytes is null));
