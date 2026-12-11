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

-- One admin per e-mail address, and one account per e-mail address. The app
-- checks "does this e-mail exist?" before it writes, but two requests that
-- arrive together both pass that check; the database refuses the second one
-- (HTTP 409, which /api/admins answers with "Admin already exists").
-- Remove the rows that are already doubled before this runs, keeping the
-- oldest record of each e-mail:
--   delete from public.cc_records a using public.cc_records b
--    where a.collection in ('admins', 'users')
--      and b.collection = a.collection
--      and lower(a.data->>'email') = lower(b.data->>'email')
--      and (a.created_at, a.id) > (b.created_at, b.id);
create unique index if not exists cc_records_unique_email_idx
  on public.cc_records (collection, lower(data->>'email'))
  where collection in ('admins', 'users');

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

-- ==========================================================================
-- Lease table — required by api/_lock.js (concerns cron AND the result
-- e-mails). Status on 2026-12-11: this table does NOT exist yet in the
-- production database; without it every lock.acquire() fails closed, so
-- nothing is duplicated — and nothing runs either. Create it once, in the
-- Supabase Dashboard -> SQL Editor (approval gate M1 in
-- docs/deploy-first-ops.md). Rollback: drop table public.concerns_locks;
-- ==========================================================================
create table if not exists public.concerns_locks (
  collection  text        not null default 'concerns_locks',
  id          text        not null,               -- e.g. 'concerns-process', 'blogger_result_emails'
  seq         bigint      not null default 0,
  data        jsonb       not null default '{}'::jsonb,  -- { owner, at }
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (collection, id)
);

alter table public.concerns_locks enable row level security;
grant select, insert, update, delete on table public.concerns_locks to service_role;

-- Optional: verify
-- select * from public.concerns_locks;
