-- 041 — A file can have only one live activity import (A13)
--
-- Applied to production 2026-12-14. Needs 040, whose functions give the clear message.
--
-- Why: the app checks whether a file was already imported, then saves. Two people (or two
-- tabs) importing the same file at the same moment both pass the check and it counts twice.
-- With this index the database lets exactly one of them through. Archived imports don't
-- count, so a file can be imported again after its import is rolled back.
--
-- What it does NOT change: no existing row. The double imports of Mar 22 and Oct 4, 2025
-- stay (client decision, Dec 14): they came from different files.
--
-- BEFORE APPLYING (read-only). Paste the output into "Checked before applying".
--   -- 1. Live imports that share a file. Expect no rows. STOP if there are any: the index
--   --    can't be made, and nothing may be archived to make room for it.
--   select left(file_hash, 12) as file, count(*) as live_imports, array_agg(batch_id order by created_at) as batches,
--          array_agg(file_name order by created_at) as names, array_agg(activity_date order by created_at) as dates
--   from public.import_batches where not archived group by file_hash having count(*) > 1;

begin;
create unique index import_batches_one_live_per_file on public.import_batches (file_hash) where not archived;
commit;

-- AFTER APPLYING (read-only).
--   -- 1. The index is there, unique, valid and partial. Expect one row:
--   --      import_batches_one_live_per_file | true | true | (NOT archived)
--   --      | CREATE UNIQUE INDEX import_batches_one_live_per_file ON public.import_batches USING btree (file_hash) WHERE (NOT archived)
--   select indexrelid::regclass as index, indisunique as is_unique, indisvalid as is_valid,
--          pg_get_expr(indpred, indrelid) as only_where, pg_get_indexdef(indexrelid) as definition
--   from pg_index where indexrelid = to_regclass('public.import_batches_one_live_per_file');
--   -- 2. Live imports that share a file. Expect 0.
--   select count(*) as live_duplicate_hashes from (select file_hash from public.import_batches
--   where not archived group by file_hash having count(*) > 1) x;


-- ============================================================================
-- TEST (after applying). One block; run it whole. It ends with an exception so EVERYTHING it
-- did is rolled back (the exception is expected). Expect 5 PASS, 0 FAIL.
-- Two people at the same moment can't be shown in one block: that was tested locally with
-- two connections, see "Checked before applying".
-- ============================================================================
/*
do $test$
declare
  e uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  editor_claims text; viewer_claims text;
  res text[] := '{}'; pass integer; fail integer;
  k text; b uuid; h text := md5('test041') || md5('test041'); q text;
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
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test041-editor@example.invalid')::text;
  viewer_claims := json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test041-viewer@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values
    (e, 'test041-editor@example.invalid', 'editor'), (v, 'test041-viewer@example.invalid', 'viewer');
  select min(facility_key) into k from public.schools where not archived;
  q := format('insert into public.import_batches (file_name, file_hash, row_count, activity_type, activity_date) values (''x'', %L, 1, ''visit'', ''2026-10-01'')', h);
  execute q;
  res := res || pg_temp.no('1 the index refuses a second live import of a file', q, 'import_batches_one_live_per_file');
  update public.import_batches set archived = true where file_hash = h;
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  b := public.create_import_batch('TEST 041.xlsx', h, 1, 'visit', '2026-10-01', '', null, jsonb_build_array(jsonb_build_object('school_id', k, 'attendee_count', 1)));
  res := res || pg_temp.ok('2 a file whose import was archived can be imported again', b is not null);
  res := res || pg_temp.no('3 the app''s message is clear', format('select public.create_import_batch(''again.xlsx'', %L, 1, ''visit'', ''2026-10-01'', '''', null, ''[{"school_id": "x"}]'')', h), 'already imported ("TEST 041.xlsx"');
  b := public.create_import_batch(p_file_name => 'TEST 041 again.xlsx', p_file_hash => h, p_row_count => 1, p_activity_type => 'visit', p_activity_date => '2026-10-02', p_description => '', p_event_id => null,
    p_schools => jsonb_build_array(jsonb_build_object('school_id', k, 'attendee_count', 1)), p_replaces => b);
  res := res || pg_temp.ok('4 an import can be replaced from the same file', (select count(*) = 1 from public.import_batches where file_hash = h and not archived));
  res := res || pg_temp.no('5 and the replaced one can''t come back beside it', format('select public.restore_import_batch(%L)', (select replaces from public.import_batches where batch_id = b)), 'both would count');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) filter (where x like 'PASS%'), count(*) filter (where x is null or x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 041 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(coalesce(x, 'FAIL: a check gave no answer'), E'\n') from unnest(res) as x where x is null or x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE
-- ============================================================================
/*
drop index public.import_batches_one_live_per_file;
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: no rows          expected: no rows
Migration: no error. (No warning shown.)
TEST: TEST 041 finished: 5 PASS, 0 FAIL. Everything above was rolled back.          expected: 5 PASS, 0 FAIL
AFTER 1: import_batches_one_live_per_file | true | true | (NOT archived) |
          CREATE UNIQUE INDEX import_batches_one_live_per_file ON public.import_batches USING btree (file_hash) WHERE (NOT archived)
          expected: that one row
AFTER 2: 0          expected: 0

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 5 PASS, 0 FAIL.
Two connections importing the same file at the same moment: without this file both saved;
with it one saved and the other was told the file is being imported by someone else.
*/
