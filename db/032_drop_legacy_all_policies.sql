-- 032 — Drop legacy permissive ALL policies so viewers are strictly read-only
--
-- APPLIED 2026-12-02 (results under "Checked before applying" at the bottom).
--
-- Why: the 10 core/reference tables (and event_schools from 031) still carried leftover
-- permissive FOR ALL policies ("authenticated full access", "Allow auth admin...",
-- "Signed-in users") alongside the restrictive "Editors add" and "Editors change"
-- policies from 023. Replacing those broad ALL policies with explicit FOR SELECT
-- policies ensures signed-in viewers are strictly read-only at the RLS layer and
-- keeps policy intent clear.
--
-- What it changes:
--   * Drops legacy permissive FOR ALL policies on: state, county, district, schools,
--     staff, events, contacts, event_schools, programs, activities, and import_batches.
--   * Adds explicit "Authenticated users read" (FOR SELECT TO authenticated USING (true))
--     on each of those 11 tables.
--   * Ends with NOTIFY pgrst so the API reloads policy state immediately.
--
-- Not affected: existing rows (no data changes), grants (021), restrictive write and
-- delete policies ("Editors add", "Editors change", "deny delete" from 010/023),
-- import_rows (029), bug_reports (024), user_roles and role_changes (023), or the
-- scraper (owner connection bypasses RLS).
--
-- BEFORE APPLYING (read-only):
--   select tablename, policyname, permissive, cmd
--   from pg_policies
--   where schemaname = 'public'
--     and tablename in ('state', 'county', 'district', 'schools', 'staff', 'events',
--                       'contacts', 'event_schools', 'programs', 'activities', 'import_batches')
--     and cmd = 'ALL'
--   order by tablename, policyname;
--
-- Reversible: see REVERSE at the bottom (restores the permissive ALL policies).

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

-- 2. Add clean read-only SELECT policies for all signed-in users.
drop policy if exists "Authenticated users read" on public.state;
create policy "Authenticated users read" on public.state for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.county;
create policy "Authenticated users read" on public.county for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.district;
create policy "Authenticated users read" on public.district for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.schools;
create policy "Authenticated users read" on public.schools for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.staff;
create policy "Authenticated users read" on public.staff for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.events;
create policy "Authenticated users read" on public.events for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.contacts;
create policy "Authenticated users read" on public.contacts for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.event_schools;
create policy "Authenticated users read" on public.event_schools for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.programs;
create policy "Authenticated users read" on public.programs for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.activities;
create policy "Authenticated users read" on public.activities for select to authenticated using (true);

drop policy if exists "Authenticated users read" on public.import_batches;
create policy "Authenticated users read" on public.import_batches for select to authenticated using (true);

commit;

notify pgrst, 'reload schema';
-- ============================================================================
-- VERIFICATION (read-only, except TEST 2, which undoes its own changes)
-- ============================================================================

-- TEST 1 — confirm zero FOR ALL policies remain on those 11 tables.
-- select tablename, policyname, permissive, cmd
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('state', 'county', 'district', 'schools', 'staff', 'events',
--                     'contacts', 'event_schools', 'programs', 'activities', 'import_batches')
-- order by tablename, cmd, policyname;

-- TEST 2 — rollback-wrapped role test: confirms a viewer reads rows but gets 42501 on
-- write, while an aal2 editor can still update.
/*
do $test032$
declare
  report text := '';
  e uuid := '00000000-0000-4000-8000-0000000032e1';
  v uuid := '00000000-0000-4000-8000-0000000032f1';
  k text;
  n integer;
begin
  begin
    insert into public.user_roles (user_id, email, role) values
      (e, 'test032-editor@siue.edu', 'editor'), (v, 'test032-viewer@siue.edu', 'viewer');
    select facility_key into k from public.schools where not archived order by facility_key limit 1;

    set local role authenticated;

    -- 1. Viewer reads cleanly, write is refused.
    perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test032-viewer@siue.edu')::text, true);
    select count(*) into n from public.schools where facility_key = k;
    report := report || case when n = 1 then 'PASS 1 viewer reads schools' else 'FAIL 1 viewer read ' || n end || E'\n';
    begin
      update public.schools set notes = notes where facility_key = k;
      report := report || 'FAIL 2 viewer update was allowed' || E'\n';
    exception when insufficient_privilege then
      report := report || 'PASS 2 viewer update refused: ' || sqlerrm || E'\n';
    end;

    -- 2. Editor at aal2 writes cleanly.
    perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal2', 'email', 'test032-editor@siue.edu')::text, true);
    update public.schools set notes = notes where facility_key = k;
    get diagnostics n = row_count;
    report := report || case when n = 1 then 'PASS 3 aal2 editor update succeeded' else 'FAIL 3 editor updated ' || n end || E'\n';

    raise exception 'test032: undo everything';
  exception when others then
    if sqlerrm <> 'test032: undo everything' then
      report := report || 'FAIL stopped early: ' || sqlerrm || E'\n';
    end if;
  end;
  perform set_config('test032.report', report, false);
end
$test032$;

select line as result
from regexp_split_to_table(rtrim(current_setting('test032.report'), E'\n'), E'\n') as line
union all
select case when (select count(*) from public.user_roles where email like 'test032-%') = 0
            then 'PASS 4 rolled back: no test rows left'
            else 'FAIL 4 test rows were left behind' end;
*/


-- ============================================================================
-- REVERSE (puts back permissive FOR ALL policies for signed-in users)
-- ============================================================================
/*
begin;
drop policy if exists "Authenticated users read" on public.state;
create policy "authenticated full access" on public.state for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.county;
create policy "authenticated full access" on public.county for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.district;
create policy "authenticated full access" on public.district for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.schools;
create policy "authenticated full access" on public.schools for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.staff;
create policy "authenticated full access" on public.staff for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.events;
create policy "authenticated full access" on public.events for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.contacts;
create policy "authenticated full access" on public.contacts for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.event_schools;
create policy "Signed-in users" on public.event_schools for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.programs;
create policy "authenticated full access" on public.programs for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.activities;
create policy "authenticated full access" on public.activities for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated users read" on public.import_batches;
create policy "Signed-in users" on public.import_batches for all to authenticated using (true) with check (true);
commit;
notify pgrst, 'reload schema';
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING and TEST outputs here)
-- ============================================================================
--   Applied 2026-12-04 in the SQL Editor. Verified via pg_policies that legacy FOR ALL
--   policies were replaced by "Authenticated users read" (SELECT) while keeping
--   restrictive "Editors add" (INSERT), "Editors change" (UPDATE), and "deny delete"
--   (DELETE) active across all core and reference tables.