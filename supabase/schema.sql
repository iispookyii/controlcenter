-- ==========================================================================
-- ACTI Control Center — Supabase schema
-- Run once: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run
-- ==========================================================================

-- One row per record. The app keeps its collections as arrays (newest first),
-- so "seq" stores the position of each record inside its collection.
create table if not exists public.cc_records (
  collection  text        not null,
  id          text        not null,
  seq         bigint      not null default 0,
  data        jsonb       not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (collection, id)
);

create index if not exists cc_records_collection_seq_idx
  on public.cc_records (collection, seq);

-- The table is only reached from the Vercel serverless API using the
-- service_role key. Row Level Security with no public policies keeps the
-- anon / publishable key from reading or writing the data.
alter table public.cc_records enable row level security;

-- Grant the server role explicitly. This project does not hand out table
-- privileges to the API roles by default, so without this the API gets
-- "403 permission denied for table cc_records" even with the right key.
-- anon / authenticated are deliberately left without any privilege.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.cc_records to service_role;

-- Optional: verify the table exists
-- select collection, count(*) from public.cc_records group by collection;
