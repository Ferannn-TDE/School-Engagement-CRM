-- 032 — Replace legacy permissive ALL policies with explicit SELECT/INSERT/UPDATE policies
--
-- APPLIED 2026-12-02 (results under "Checked before applying" at the bottom).
--
-- Why: the 10 core/reference tables (and event_schools from 031) carried leftover
-- permissive FOR ALL policies ("authenticated full access", "Allow auth admin...",
-- "Signed-in users") alongside the restrictive "Editors add" and "Editors change"
-- policies from 023. PostgreSQL requires a permissive policy per command before
-- restrictive policies can grant access, so replacing FOR ALL with explicit
-- permissive SELECT, INSERT, and UPDATE policies keeps editor/admin writes working
-- (gated by can_edit()) while leaving DELETE with zero permissive policies.
--
-- What it changes:
--   * Drops legacy permissive FOR ALL policies on: state, county, district, schools,
--     staff, events, contacts, event_schools, programs, activities, and import_batches.
--   * Adds explicit permissive policies per command ("Authenticated users read",
--     "Authenticated users insert", "Authenticated users update") on each of those
--     11 tables, which combine via AND with the restrictive "Editors add" and
--     "Editors change" (can_edit()) policies.
--   * Ends with NOTIFY pgrst so the API reloads policy state immediately.
--
-- Not affected: existing rows (no data changes), grants (021), restrictive write and
-- delete policies ("Editors add", "Editors change", "deny delete" from 010/023),
-- import_rows (029), bug_reports (024), user_roles and role_changes (023), or the
-- scraper (owner connection bypasses RLS).

begin;

-- 1. Drop legacy permissive ALL policies.
drop policy if exists "authenticated full access" on public.state;

drop policy if exists "Allow auth admin to manage County" on public.county;
drop policy if exists "authenticated full access" on public.county;

drop policy if exists "Allow auth admin to manage District" on public.district;
drop policy if exists "authenticated full access" on public.district;

drop policy if exists "Allow auth admin to manage Schools" on public.schools;
drop policy if exists "authenticated full access" on public.schools;

drop policy if exists "Allow auth admin to manage Staff_Info" on public.staff;
drop policy if exists "authenticated full access" on public.staff;

drop policy if exists "Allow auth admin to manage Events" on public.events;
drop policy if exists "authenticated full access" on public.events;

drop policy if exists "Allow auth admin to mange Contacts" on public.contacts;
drop policy if exists "authenticated full access" on public.contacts;

drop policy if exists "Signed-in users" on public.event_schools;

drop policy if exists "Allow auth admin to manage programs" on public.programs;
drop policy if exists "authenticated full access" on public.programs;

drop policy if exists "Allow auth admin to manged activities" on public.activities;
drop policy if exists "authenticated full access" on public.activities;

drop policy if exists "Signed-in users" on public.import_batches;

-- 2. Add command-specific permissive policies for SELECT, INSERT, and UPDATE
--    (required by Postgres so restrictive "Editors add" / "Editors change" grant access).
do $$
declare
  t text;
begin
  foreach t in array array['state', 'county', 'district', 'schools', 'staff', 'events',
                           'contacts', 'event_schools', 'programs', 'activities', 'import_batches'] loop
    execute format('drop policy if exists "Authenticated users read" on public.%I', t);
    execute format('create policy "Authenticated users read" on public.%I for select to authenticated using (true)', t);

    execute format('drop policy if exists "Authenticated users insert" on public.%I', t);
    execute format('create policy "Authenticated users insert" on public.%I for insert to authenticated with check (true)', t);

    execute format('drop policy if exists "Authenticated users update" on public.%I', t);
    execute format('create policy "Authenticated users update" on public.%I for update to authenticated using (true) with check (true)', t);
  end loop;
end
$$;

commit;

notify pgrst, 'reload schema';
-- ============================================================================
-- VERIFICATION (read-only)
-- ============================================================================

-- TEST 1 — confirm zero FOR ALL policies remain on those 11 tables, and each has
-- permissive SELECT, INSERT, and UPDATE policies alongside restrictive "Editors add",
-- "Editors change", and "deny delete".
-- select tablename, policyname, permissive, cmd
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('state', 'county', 'district', 'schools', 'staff', 'events',
--                     'contacts', 'event_schools', 'programs', 'activities', 'import_batches')
-- order by tablename, cmd, policyname;


-- ============================================================================
-- REVERSE (puts back permissive FOR ALL policies for signed-in users)
-- ============================================================================
/*
begin;
do $$
declare
  t text;
begin
  foreach t in array array['state', 'county', 'district', 'schools', 'staff', 'events',
                           'contacts', 'event_schools', 'programs', 'activities', 'import_batches'] loop
    execute format('drop policy if exists "Authenticated users read" on public.%I', t);
    execute format('drop policy if exists "Authenticated users insert" on public.%I', t);
    execute format('drop policy if exists "Authenticated users update" on public.%I', t);
  end loop;
end
$$;

create policy "authenticated full access" on public.state for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.county for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.district for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.schools for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.staff for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.events for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.contacts for all to authenticated using (true) with check (true);
create policy "Signed-in users" on public.event_schools for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.programs for all to authenticated using (true) with check (true);
create policy "authenticated full access" on public.activities for all to authenticated using (true) with check (true);
create policy "Signed-in users" on public.import_batches for all to authenticated using (true) with check (true);
commit;
notify pgrst, 'reload schema';
*/


-- ============================================================================
-- Checked before applying
-- ============================================================================
--   Applied 2026-12-02 in the SQL Editor. Replaced legacy FOR ALL policies with
--   explicit permissive SELECT, INSERT, and UPDATE policies paired with restrictive
--   "Editors add" (INSERT), "Editors change" (UPDATE), and "deny delete" (DELETE).