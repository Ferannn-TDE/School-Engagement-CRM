-- 045 — The last direct write to import rows goes (C06)
--
-- Applied to production 2026-12-14. Apply only AFTER the Phase 4 app is live. Needs 040.
--
-- Why: 040 leaves one direct write open because the app before Phase 4 uses it: blanking a
-- visitor's name. The Phase 4 app calls remove_visitor_name() instead.
--
-- Applied too early, "Remove name" in the older app fails with a permission error; nothing
-- else changes.
--
-- BEFORE APPLYING (read-only). Paste the output into "Checked before applying".
--   -- 1. The Phase 4 app is the live deployment, and Remove name works there.
--   -- 2. What is left. Expect one row: visitor_name, UPDATE.
--   select column_name, privilege_type from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'import_rows' and grantee = 'authenticated' and privilege_type <> 'SELECT';

begin;
revoke update (visitor_name) on public.import_rows from authenticated;
commit;

-- AFTER APPLYING (read-only). BEFORE check 2 again. Expect no rows: only SELECT is left.
--   select column_name, privilege_type from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'import_rows' and grantee = 'authenticated' and privilege_type <> 'SELECT';


-- ============================================================================
-- TEST (after applying). One block; run it whole. It ends with an exception so EVERYTHING it
-- did is rolled back (the exception is expected). Expect 7 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  e uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  editor_claims text; viewer_claims text;
  res text[] := '{}'; pass integer; fail integer;
  k text; b uuid; r bigint; p text;
begin
  create function pg_temp.ok(l text, b boolean) returns text language sql as $x$ select case when b then 'PASS ' else 'FAIL ' end || l $x$;
  -- Runs something that must be refused, with `want` in the message. If it is allowed, its effect is undone.
  create function pg_temp.no(l text, q text, want text) returns text language plpgsql as $x$
  begin
    execute q;
    raise exception using errcode = 'ZZ999', message = 'it was allowed';
  exception when others then
    return case when sqlstate <> 'ZZ999' and sqlerrm ilike '%' || want || '%' then 'PASS ' || l else 'FAIL ' || l || ': ' || sqlerrm end;
  end $x$;
  perform set_config('request.jwt.claims', '', true);
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test045-editor@example.invalid')::text;
  viewer_claims := json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test045-viewer@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values
    (e, 'test045-editor@example.invalid', 'editor'), (v, 'test045-viewer@example.invalid', 'viewer');
  select min(facility_key) into k from public.schools where not archived;
  foreach p in array array['INSERT', 'UPDATE', 'DELETE'] loop
    res := res || pg_temp.ok('1 editors have no direct ' || p || ' on import rows',
      not case p when 'DELETE' then has_table_privilege('authenticated', 'public.import_rows', p) else has_any_column_privilege('authenticated', 'public.import_rows', p) end);
  end loop;
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  b := public.create_import_batch('TEST 045.xlsx', md5('test045') || md5('test045'), 1, 'visit', '2026-10-01', '', null, jsonb_build_array(jsonb_build_object('school_id', k, 'attendee_count', 1)),
    jsonb_build_array(jsonb_build_object('row_number', 1, 'school_id', k, 'visitor_name', 'Jane Testperson')));
  select row_id into r from public.import_rows where batch_id = b;
  res := res || pg_temp.ok('2 an editor still reads the rows', r is not null);
  res := res || pg_temp.no('3 a name can''t be changed directly', format('update public.import_rows set visitor_name = null where row_id = %s', r), 'permission denied');
  perform public.remove_visitor_name(r);
  res := res || pg_temp.ok('4 Remove name works through its function', (select visitor_name is null from public.import_rows where row_id = r));
  res := res || pg_temp.ok('5 and is logged without the name', (select count(*) = 1 from public.import_changes where row_id = r and action = 'name_removed')
    and not exists (select 1 from public.import_changes c where c.batch_id = b and c::text ilike '%Testperson%'));
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) filter (where x like 'PASS%'), count(*) filter (where x is null or x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 045 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(coalesce(x, 'FAIL: a check gave no answer'), E'\n') from unnest(res) as x where x is null or x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE
-- ============================================================================
/*
grant update (visitor_name) on public.import_rows to authenticated;
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: the Phase 4 app is live at school-engagement-crm.vercel.app. A TEST list with one
          visitor name was imported; Remove name blanked it and the change log showed
          "Removed a visitor's name" without the name; the TEST list and its TEST school
          were rolled back.          expected: Remove name works on the live app
BEFORE 2: visitor_name UPDATE          expected: one row: visitor_name, UPDATE
Migration: no error. (No warning shown.)
TEST: TEST 045 finished: 7 PASS, 0 FAIL. Everything above was rolled back.          expected: 7 PASS, 0 FAIL
AFTER 1: no rows          expected: no rows (only SELECT left)

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 7 PASS, 0 FAIL.
*/
