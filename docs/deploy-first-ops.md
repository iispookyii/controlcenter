# Deploy + First Live Operations — one approval package

**STATUS 2026-12-11: M1 DONE (table created + verified) · D1 DONE (PR #34
merged `dd1801b`, Vercel READY/PROMOTED) · V1–O4 NOT YET RUN — they need
the admin dashboard session, so they wait for your clicks in order.**
No e-mail, no page write, no restore has happened. Optional Blogger cron
(B6): huwag muna (decided). Test suites: not run (decided — syntax checks
only).

Branch `arena/440821e7-controlcenter` · base `06de494…` (= `origin/main`) ·
review diffs: `121ef4a.diff` (topic commit) and `branch-vs-base.diff`
(everything on the branch vs `main`).

## What gets deployed

- Two commits of code + docs: the topic work (`121ef4a`) and one hardening
  commit (send fails closed when the lease is unavailable; backup-prune
  guard; `concerns_locks` added to `supabase/schema.sql` as **text only**).
- **No environment-variable changes.** All Google/Supabase/CRON variables
  already exist in Vercel production (verified by name, values not shown).
- No `package.json` in the repo → Vercel has no build step; no test run
  happens during deploy (decided: suites stay unrun).
- Live production currently runs base `06de494`; merging to `main` is the
  deploy trigger (Vercel Git integration).

## The sequence — approve once, executed in order, stop on any surprise

### M1 — create the lease table (Supabase, DDL)
Run exactly this (I can run it through the Supabase connector after you
approve, or you paste it into Dashboard → SQL Editor):

```sql
create table if not exists public.concerns_locks (
  collection  text        not null default 'concerns_locks',
  id          text        not null,
  seq         bigint      not null default 0,
  data        jsonb       not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (collection, id)
);
alter table public.concerns_locks enable row level security;
grant select, insert, update, delete on table public.concerns_locks to service_role;
```

- Effect: one empty table; `lock.acquire()` starts working — this also
  fixes the **pre-existing** concerns-cron lease (the table was missing).
- Verify: `select to_regclass('public.concerns_locks');` → not null.
- Recovery: `drop table public.concerns_locks;` (only transient lock rows).

### D1 — deploy the code
1. Push this branch to GitHub (no production effect) and open the PR for
   your review against `main` — you compare there, including against
   `arena/c4999e60-controlcenter` once that branch exists (it is not on
   GitHub yet; compare URL: `…/compare/arena/c4999e60-controlcenter...arena/440821e7-controlcenter`).
2. Merge the PR (= production deployment; Vercel builds from `main`).
3. Verify: Vercel deployment **READY**, commit list contains both commits;
   the dashboard loads and the Blogger tab shows the new Pages controls.
- Recovery: Vercel → Deployments → previous deployment → **Promote**
  (returns production to `06de494`).

### V1 — read-only connection check (Google reads only)
Dashboard as admin → Blogger module → `connection_check` (one read per
product: Sheets, Drive, Blogger, Gmail; **nothing written**).
- First real verification of the token's **Blogger role** and scopes.
- Stop rule: any product failing → report it, no further step.

### V2 — read-only checks of the new surfaces
- `GET /api/blogger?view=backups` → `{"ok":true,"backups":[]}` (empty first).
- Results tab **Preview** (no send): recipient list, blocked reasons
  (`already sent`, `SENDING` guidance) look right; `EMAIL LOG` is **not**
  created by a preview; **zero e-mails** are sent.

### O1 — first backup of ONE page (Supabase write only; Google = read)
Pages tab → **Back up** on one page → a row with Restore appears; the
5-column Pages table is unchanged. Recovery: none needed (additive only).

### O2 — first restore drill (Blogger write to ONE page, same content)
Restore the copy from O1 → confirm → response `readback: true`; the live
page is unchanged (you are writing back what was just read).
- Recovery: the automatic `before-restore` copy made during the restore.

### O3 — first `blogger_run` (real page updates; staff flow, one batch)
Preview first, then run on **one small batch**; verify one changed page and
its `blogger_run` copy in Pages tab.
- Recovery: restore from that copy; or redeploy the previous build.

### O4 — first result-e-mail send (Gmail + creates `EMAIL LOG`)
Smallest program/batch → Preview (you verify the recipients) → confirm.
- Verify: `sent` count; `EMAIL LOG` rows appended; one recipient confirms
  **exactly one** copy; run Preview again → everything reads
  `already sent (delivery log)` — the duplicate proof.
- Recovery: none possible for e-mail (that is why preview + confirm + the
  delivery log exist); a second run sends nothing while the log says sent.

### D2 — steady state (no approval needed beyond the above)
- QR/intake/dates runs exactly as staff already do (B5, unchanged).
- Deferred on purpose: **B6 cron (huwag muna)**; old public pages privacy
  cleanup before any re-publish (separate approval); env-var changes (none).

## Stop rules
- Any step showing an unexpected result → stop, keep the result, ask.
- Approve all steps in one reply, or name the steps you approve (e.g.
  "M1, D1, V1, V2 only") — the rest waits.

## What only you can do
1. Approve (one reply, itemized or all).
2. Merge the PR when it is up (or tell me to merge it).
3. The dashboard clicks (admin session is yours — never shared): V1, V2,
   O1, O2, O3, O4.
4. M1 you can hand to me (connector) or paste in the SQL Editor yourself.
