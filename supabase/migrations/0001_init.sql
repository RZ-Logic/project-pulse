-- ============================================================================
-- Project Pulse — Supabase schema
-- Run this in the Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- digest_ledger: append-only audit trail for every digest generation.
-- ----------------------------------------------------------------------------
-- The "append-only" property is enforced by RLS, not by application logic.
-- Anon and authenticated roles get SELECT only. INSERTs come exclusively from
-- the Edge Function via the service_role key, which bypasses RLS.
--
-- This is the database-layer SoD pattern: the same role cannot both invoke
-- the agent and tamper with what the agent recorded.
-- ----------------------------------------------------------------------------

create table digest_ledger (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),

  -- model and pricing
  model             text not null,
  input_tokens      integer,
  output_tokens     integer,
  token_cost        numeric(10, 6),

  -- input fingerprint for reproducibility
  input_hash        text not null,
  project_count     integer not null,

  -- output
  output            text not null,

  -- validation
  validation_status text not null check (validation_status in ('Passed', 'Warn', 'Failed')),
  failed_checks     text[] default '{}'::text[],
  validation_detail jsonb default '{}'::jsonb
);

comment on table digest_ledger is
  'Append-only audit trail of digest generations. Writes only via Edge Function service role; never via client.';

-- Index for the Ledger view (reverse chronological)
create index digest_ledger_created_at_idx on digest_ledger (created_at desc);

-- Index for filtering by validation status (when you want to find every Failed digest)
create index digest_ledger_validation_idx on digest_ledger (validation_status);

-- ----------------------------------------------------------------------------
-- Row Level Security
-- ----------------------------------------------------------------------------

alter table digest_ledger enable row level security;

-- Anyone with the anon key can READ the ledger. This is intentional for the demo;
-- in a real deployment you'd scope this to authenticated users with per-tenant filters.
create policy "Public read access on digest_ledger"
  on digest_ledger
  for select
  to anon, authenticated
  using (true);

-- Deliberately NO insert/update/delete policies for anon or authenticated.
-- The service_role (used by the Edge Function) bypasses RLS entirely.
-- Without insert policies for anon, the table is structurally append-only
-- from the client's perspective.

-- ----------------------------------------------------------------------------
-- Verification queries (paste into SQL Editor to verify after running above)
-- ----------------------------------------------------------------------------

-- Should return one table:
-- select * from pg_tables where tablename = 'digest_ledger';

-- Should return one policy:
-- select * from pg_policies where tablename = 'digest_ledger';

-- Should be 't' (true):
-- select relrowsecurity from pg_class where relname = 'digest_ledger';

-- ----------------------------------------------------------------------------
-- Manual injection test (optional — confirms RLS blocks anon writes)
-- ----------------------------------------------------------------------------
-- In the SQL Editor, RLS is bypassed by default. To test as anon, use:
--
--   set local role anon;
--   insert into digest_ledger (model, input_hash, project_count, output, validation_status)
--   values ('test', 'abc', 1, 'test', 'Passed');
--
-- This SHOULD fail with: "new row violates row-level security policy"
-- That failure is the proof that the audit trail is tamper-resistant.
-- ----------------------------------------------------------------------------
