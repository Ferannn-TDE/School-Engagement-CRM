-- 046 — An upload's rollback compares content only, so a rolled-back upload no longer blocks the one before it
--
-- Applied to production 2026-12-14. Needs 042.
--
-- Why: on production (Dec 14), upload A added a TEST contact, upload B changed its phone, and
-- B was rolled back, which put the phone back. A's rollback was then refused: "TEST - delete me
-- P4 Contact: was edited by oodedai@siue.edu". The contact's content was exactly what A left,
-- but 042's directory_fingerprint hashed the whole record except archive stamps and scraper
-- bookkeeping, so the updated_at and updated_by that B and its rollback stamped counted as an
-- edit.
--
-- What it does:
--   * directory_fingerprint compares content only: updated_at, updated_by and created_at are
--     left out, as well as what 042 already left out (archive stamps and scraper bookkeeping).
--     Everything else still counts, as in 042, including a contact's live school links.
--   * A person's edit and a value the scraper changes still count as edits. A scraper run that
--     only touches its own bookkeeping still doesn't.
--   * The fingerprints stored for the TEST uploads on production are recomputed with the new
--     rule. It stops, changing nothing, if any other upload exists: recomputing a real
--     upload's fingerprints would hide an edit made since.
--   * No table changes. The function keeps its name, arguments and grants (callable by no one
--     but the functions that use it).
--
-- BEFORE APPLYING (read-only). Paste the output into "Checked before applying".
--   -- 1. Every upload. Expect exactly these three rows, all TEST files:
--   --      5aff3e75-d1e5-4a2b-849f-8b991a059f04  TEST-p4-directory.xlsx      archived false
--   --      85e78e3d-528f-41ee-aeab-7410ad057452  TEST-p4-contacts-edit.xlsx  archived true
--   --      671fa543-0e2e-45f2-905a-d17a7e97a34d  TEST-p5-school.xlsx         archived true
--   select import_id, file_name, archived from public.directory_imports order by created_at;
--   -- 2. The function being replaced is 042's. Expect both 3b9c59e5a105e3942eb483c3c9f73196,
--   --    security definer true, config {search_path=""}.
--   select md5(prosrc) as md5, md5(replace(prosrc, E'\r', '')) as md5_no_cr, prosecdef as security_definer, proconfig as config
--   from pg_proc where oid = 'public.directory_fingerprint(text,integer)'::regprocedure;
--   -- 3. The items whose fingerprints are recomputed. Expect 6: 4 for 5aff3e75 (three schools and
--   --    a contact), 1 for 85e78e3d, 1 for 671fa543.
--   select import_id, count(*) as items from public.directory_import_items group by import_id order by import_id;

begin;

do $only_test_uploads$
begin
  if exists (select 1 from public.directory_imports
             where import_id not in ('5aff3e75-d1e5-4a2b-849f-8b991a059f04', '85e78e3d-528f-41ee-aeab-7410ad057452', '671fa543-0e2e-45f2-905a-d17a7e97a34d')
                or file_name not like 'TEST-%') then
    raise exception '046 stopped, nothing changed: an upload other than the three TEST uploads exists';
  end if;
end
$only_test_uploads$;

-- A record without what isn't an edit: archive stamps, what every scraper run touches, and
-- (new in 046) the created and updated stamps.
create or replace function public.directory_fingerprint(p_school_id text, p_staff_id integer)
returns text language sql stable security definer set search_path = '' as $fn$
  select case when p_staff_id is null
    then (select md5((to_jsonb(s) - not_content)::text) from public.schools s where s.facility_key = p_school_id)
    else (select md5((to_jsonb(t) - not_content)::text
                 || (select coalesce(string_agg(c.school_id, ',' order by c.school_id), '') from public.contacts c where c.staff_id = t.staff_id and (not c.archived or t.archived)))
            from public.staff t where t.staff_id = p_staff_id) end
  from (select array['archived', 'archived_at', 'archived_by', 'pending_scraped', 'last_scraped_at', 'source_status', 'source_checked_at',
                     'missed_runs', 'missing_since', 'scraper_score', 'scraper_score_at',
                     'updated_at', 'updated_by', 'created_at'] as not_content) x;
$fn$;

update public.directory_import_items set fingerprint = public.directory_fingerprint(school_id, staff_id)
 where import_id in ('5aff3e75-d1e5-4a2b-849f-8b991a059f04', '85e78e3d-528f-41ee-aeab-7410ad057452', '671fa543-0e2e-45f2-905a-d17a7e97a34d');

commit;

-- AFTER APPLYING (read-only).
--   -- 1. Every stored fingerprint matches the new rule. Expect total 6 (BEFORE 3's sum), stale 0.
--   select count(*) as total, count(*) filter (where fingerprint is distinct from public.directory_fingerprint(school_id, staff_id)) as stale
--   from public.directory_import_items;
--   -- 2. The new body. Expect security definer true, config {search_path=""}, and md5 recorded.
--   select md5(prosrc) as md5, prosecdef as security_definer, proconfig as config
--   from pg_proc where oid = 'public.directory_fingerprint(text,integer)'::regprocedure;


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes a test editor, test schools and
-- contacts, works as the editor and as the scraper, and ends with an exception so EVERYTHING it
-- did is rolled back (the exception is expected). Its message gives the counts and prints any
-- line that isn't a PASS. Expect 16 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  e uuid := gen_random_uuid();
  editor_claims text;
  res text[] := '{}'; pass integer; fail integer;
  st text;
  a jsonb; a2 jsonb; b jsonb; p jsonb; s jsonb; k jsonb; got jsonb;
  c_a integer; c_p integer; c_s integer; c_k integer; s_k text;
  fp_046 text;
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
  -- Runs a rollback or restore; a refusal comes back as {"error"} so later checks still run.
  create function pg_temp.try(q text) returns jsonb language plpgsql as $x$
  declare r jsonb;
  begin
    execute q into r;
    return r;
  exception when others then
    return jsonb_build_object('error', sqlerrm);
  end $x$;
  -- What would stop a rollback, whoever is signed in.
  create function pg_temp.blocks(i jsonb) returns text language sql as $x$
    select string_agg(b.label || ' ' || b.reason, '; ') from public.directory_import_blockers((i ->> 'import_id')::uuid) b where b.blocks $x$;
  -- An upload of one school and one contact at it.
  create function pg_temp.up(f text, school text, person text, email text, phone text, st text) returns jsonb language sql as $x$
    select public.import_directory('schools_and_contacts', f, md5('test046') || md5('test046'), 2,
      jsonb_build_array(jsonb_build_object('key', 's', 'name', school, 'city', 'Testville', 'state', st)),
      jsonb_build_array(jsonb_build_object('key', 'c', 'name', person, 'email', email, 'phone', phone, 'school_key', 's'))) $x$;

  perform set_config('request.jwt.claims', '', true);
  select min(state_code) into st from public.state;
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test046-editor@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values (e, 'test046-editor@example.invalid', 'editor');
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;

  -- 1. A adds a contact, B changes its phone, B is rolled back: A rolls back (the production case).
  a := pg_temp.up('TEST 046 A.xlsx', 'TEST 046 School A', 'Test Ann', 'test046-ann@example.invalid', '618-555-0100', st);
  c_a := (a #>> '{contacts,c,id}')::integer;
  b := pg_temp.up('TEST 046 B.xlsx', 'TEST 046 School A', 'Test Ann', 'test046-ann@example.invalid', '618-555-0199', st);
  res := res || pg_temp.ok('1 B updates the contact A added', b #>> '{contacts,c,outcome}' = 'updated' and (select phone = '618-555-0199' from public.staff where staff_id = c_a));
  -- A scraper run between B and its rollback touches only its bookkeeping.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.staff set last_scraped_at = now(), missed_runs = 1, scraper_score = 0.9, scraper_score_at = now() where staff_id = c_a;
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  got := public.roll_back_directory_import((b ->> 'import_id')::uuid);
  res := res || pg_temp.ok('1b B''s rollback puts the phone back despite the scraper run', (got ->> 'put_back')::integer = 1 and got -> 'skipped' = '[]'
    and (select phone = '618-555-0100' from public.staff where staff_id = c_a));
  res := res || pg_temp.ok('1c the contact''s stamps did change (what 042 counted as an edit)', (select updated_by = 'test046-editor@example.invalid' from public.staff where staff_id = c_a));
  res := res || pg_temp.ok('1d nothing blocks A''s rollback', pg_temp.blocks(a) is null);
  got := pg_temp.try(format('select public.roll_back_directory_import(%L)', a ->> 'import_id'));
  res := res || pg_temp.ok('1e A rolls back: its school and contact are archived', (got ->> 'schools')::integer = 1 and (got ->> 'contacts')::integer = 1
    and (select archived from public.staff where staff_id = c_a) and (select archived from public.schools where facility_key = a #>> '{schools,s,id}'));
  got := pg_temp.try(format('select public.restore_directory_import(%L)', a ->> 'import_id'));
  res := res || pg_temp.ok('1f and restores', (got ->> 'contacts')::integer = 1 and (select not archived from public.staff where staff_id = c_a));

  -- 2. The deliberate break: a fingerprint that counts the updated stamps, as 042's did. Under it, the
  -- production case is blocked again, so check 1d can fail. Then the migration's recompute.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  fp_046 := pg_get_functiondef('public.directory_fingerprint(text,integer)'::regprocedure);
  execute replace(fp_046, '''updated_at'', ''updated_by'', ', '');
  res := res || pg_temp.ok('2 the break is in place', pg_get_functiondef('public.directory_fingerprint(text,integer)'::regprocedure) <> fp_046);
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  a2 := pg_temp.up('TEST 046 A2.xlsx', 'TEST 046 School Bo', 'Test Bo', 'test046-bo@example.invalid', '618-555-0104', st);
  b := pg_temp.up('TEST 046 B2.xlsx', 'TEST 046 School Bo', 'Test Bo', 'test046-bo@example.invalid', '618-555-0188', st);
  perform public.roll_back_directory_import((b ->> 'import_id')::uuid);
  res := res || pg_temp.ok('2b the break is caught: counting stamps blocks the same case', pg_temp.blocks(a2) = 'Test Bo was edited by test046-editor@example.invalid');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  execute fp_046;
  -- What the migration does: recompute the stored fingerprints with the content-only rule.
  update public.directory_import_items set fingerprint = public.directory_fingerprint(school_id, staff_id) where import_id = (a2 ->> 'import_id')::uuid;
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  res := res || pg_temp.ok('2c with 046''s fingerprint back and the stored ones recomputed, nothing blocks it', pg_temp.blocks(a2) is null);

  -- 3. A person's edit still counts.
  p := pg_temp.up('TEST 046 P.xlsx', 'TEST 046 School P', 'Test Pat', 'test046-pat@example.invalid', '618-555-0101', st);
  c_p := (p #>> '{contacts,c,id}')::integer;
  update public.staff set job_name = 'Principal' where staff_id = c_p;
  res := res || pg_temp.ok('3 a person''s edit blocks the rollback, with who', pg_temp.blocks(p) = 'Test Pat was edited by test046-editor@example.invalid');
  res := res || pg_temp.no('3b and the rollback is refused', format('select public.roll_back_directory_import(%L)', p ->> 'import_id'), 'Test Pat was edited by test046-editor@example.invalid');
  update public.schools set notes = 'mine' where facility_key = p #>> '{schools,s,id}';
  res := res || pg_temp.ok('3c an edit to a school it added counts too', pg_temp.blocks(p) like '%TEST 046 School P was edited by test046-editor@example.invalid%');

  -- 4. A value the scraper changes counts; a run that only touches its bookkeeping doesn't.
  s := pg_temp.up('TEST 046 S.xlsx', 'TEST 046 School S', 'Test Sam', 'test046-sam@example.invalid', '618-555-0102', st);
  c_s := (s #>> '{contacts,c,id}')::integer;
  k := pg_temp.up('TEST 046 K.xlsx', 'TEST 046 School K', 'Test Kim', 'test046-kim@example.invalid', '618-555-0103', st);
  c_k := (k #>> '{contacts,c,id}')::integer; s_k := k #>> '{schools,s,id}';
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.staff set phone = '618-555-0777' where staff_id = c_s;
  update public.staff set last_scraped_at = now(), missed_runs = 3, missing_since = now(), scraper_score = 0.4, scraper_score_at = now(),
         pending_scraped = '{"phone": "618-555-0666"}' where staff_id = c_k;
  update public.schools set last_scraped_at = now(), source_status = 'working', source_checked_at = now(), missed_runs = 1 where facility_key = s_k;
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  res := res || pg_temp.ok('4 a value the scraper changed blocks the rollback', pg_temp.blocks(s) = 'Test Sam was edited by database');
  res := res || pg_temp.ok('4b a bookkeeping-only scraper run on the contact and school blocks nothing', pg_temp.blocks(k) is null);
  got := pg_temp.try(format('select public.roll_back_directory_import(%L)', k ->> 'import_id'));
  res := res || pg_temp.ok('4c and that upload rolls back', (got ->> 'schools')::integer = 1 and (got ->> 'contacts')::integer = 1 and (select archived from public.staff where staff_id = c_k));

  -- 5. Still callable by no one directly.
  res := res || pg_temp.no('5 an editor can''t call the fingerprint', format('select public.directory_fingerprint(null, %s)', c_a), 'permission denied');

  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) filter (where x like 'PASS%'), count(*) filter (where x is null or x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 046 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(coalesce(x, 'FAIL: a check gave no answer'), E'\n') from unnest(res) as x where x is null or x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE (042's body, and the TEST uploads' fingerprints recomputed with it)
-- ============================================================================
/*
begin;
create or replace function public.directory_fingerprint(p_school_id text, p_staff_id integer)
returns text language sql stable security definer set search_path = '' as $fn$
  select case when p_staff_id is null
    then (select md5((to_jsonb(s) - not_edits)::text) from public.schools s where s.facility_key = p_school_id)
    else (select md5((to_jsonb(t) - not_edits)::text
                 || (select coalesce(string_agg(c.school_id, ',' order by c.school_id), '') from public.contacts c where c.staff_id = t.staff_id and (not c.archived or t.archived)))
            from public.staff t where t.staff_id = p_staff_id) end
  from (select array['archived', 'archived_at', 'archived_by', 'pending_scraped', 'last_scraped_at', 'source_status', 'source_checked_at',
                     'missed_runs', 'missing_since', 'scraper_score', 'scraper_score_at'] as not_edits) x;
$fn$;
update public.directory_import_items set fingerprint = public.directory_fingerprint(school_id, staff_id)
 where import_id in ('5aff3e75-d1e5-4a2b-849f-8b991a059f04', '85e78e3d-528f-41ee-aeab-7410ad057452', '671fa543-0e2e-45f2-905a-d17a7e97a34d');
commit;
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: 5aff3e75-d1e5-4a2b-849f-8b991a059f04 TEST-p4-directory.xlsx false;
          85e78e3d-528f-41ee-aeab-7410ad057452 TEST-p4-contacts-edit.xlsx true;
          671fa543-0e2e-45f2-905a-d17a7e97a34d TEST-p5-school.xlsx true          expected: the same
BEFORE 2: 3b9c59e5a105e3942eb483c3c9f73196, 3b9c59e5a105e3942eb483c3c9f73196, true, {search_path=""}          expected: the same
BEFORE 3: 5aff3e75-… 4; 671fa543-… 1; 85e78e3d-… 1          expected: the same
Migration: no error. (No warning shown.)
TEST: STOPPED. It didn't reach its message:
          ERROR: 23514: new row for relation "staff" violates check constraint "staff_missing_after_three_runs"
          at "update public.staff set last_scraped_at = now(), missed_runs = 2, missing_since = now(), …" (check 4)
          expected: 16 PASS, 0 FAIL
          The error rolled back everything the TEST did. Cause: the TEST sets missing_since with
          missed_runs = 2, and db/011 allows missing_since only once missed_runs reaches 3. The local
          base the TEST was rehearsed on didn't have that rule. Not fixed; AFTER checks not run.
TEST, corrected (that line now sets missed_runs = 3, still bookkeeping only; the local base now
          has production's 49 CHECK rules, and gave 16 PASS):
          TEST 046 finished: 16 PASS, 0 FAIL. Everything above was rolled back.          expected: 16 PASS, 0 FAIL
AFTER 1: total 6, stale 0          expected: total 6, stale 0
AFTER 2: 78dd80a2faab3120e7c7f70b52ab84d5, true, {search_path=""}          expected: true, {search_path=""}, md5 recorded
Then, in the app: D1 (5aff3e75-…, TEST-p4-directory.xlsx) rolled back from its Imports page.
          The dialog listed nothing in the way. It now shows "Rolled back" on its page and in
          the Imports list; its three schools and the contact show as Archived.
*/
