-- 033 — SIUE student counts by high school (editors and admins only)
--
-- APPLIED 2026-12-08 (results under "Checked before applying" at the bottom).
-- Applied to production on 2026-12-08 under its draft name 032_siue_student_counts.sql;
-- renamed to 033 the same day because 032_drop_legacy_all_policies.sql (applied
-- 2026-12-02) had taken 032. Only the file name changed, not the database. The TEST
-- block keeps its test032 names, which the recorded results below refer to.
--
-- Why: the client uploads, about once a term, how many current SIUE students came from
-- each high school (freshmen and transfers), to see which schools feed SIUE and to set
-- that against our outreach. The file holds counts only: no names, IDs or any other
-- student-level detail, and nothing here can store one (see "No student-level data").
--
-- What it adds:
--   * public.siue_student_batches — one row per saved upload: the SIUE term it covers
--     ("Fall 2026"), file name, SHA-256 of the file, row count, who and when.
--   * public.siue_student_counts — per upload, school and student type (freshman,
--     transfer, other, or unspecified when the file has no type column): the number of
--     students, at least 1. The CEEB code is kept as typed, never used to match.
--   * public.siue_student_other_sources — per upload, the institutions that aren't one
--     of our schools (colleges, schools outside the list, placeholders such as
--     "Homeschool"): the name, city, state and CEEB as typed, type and count, so the
--     upload's total is always the file's total. Institution names, not student data.
--   * Protections on all three, as on every data table: RLS, deny delete (010), the
--     bulk-delete guard (002), archive stamps (009), SELECT/INSERT/UPDATE for signed-in
--     users only (021), and the editors-only rule from 029 for reading as well as
--     writing: can_edit(), which needs the authenticator step since 025. Viewers (and
--     editors without the authenticator step) get no rows; anon has no access.
--   * Saved uploads can't be edited: a trigger refuses any change except archiving
--     and restoring. A correction is a new upload.
--   * Replace, don't add. Each upload is the term's complete snapshot. The CURRENT
--     upload of a term is its newest one that isn't archived; earlier ones stay as
--     history and are never added in. Nothing stores "current": three views work it
--     out, so archiving the current upload brings the previous one back, and restoring
--     it makes it current again. Restoring an older, replaced upload keeps it as history.
--       - siue_student_current_batches: the current upload of each term.
--       - siue_student_current: its counts per school and type.
--       - siue_student_current_other: its other institutions.
--     The views run as the caller (security_invoker), so the same RLS applies. The app,
--     the Reports figures and the SQL checks read only these views.
--   * save_siue_student_batch(term, file name, hash, row count, counts, others) — saves
--     an upload and its rows in one transaction and returns its id. Takes a per-term
--     lock, so two uploads for one term at the same moment are saved one after the
--     other and the later one is current. Refuses: a term not written like "Fall 2026",
--     a count that isn't a whole number of at least 1, an unknown student type, a
--     school that is archived or not in the list, the same school and type twice, an
--     empty upload, more than 5000 rows of either kind.
--   * archive_siue_student_batch / restore_siue_student_batch — the upload and its rows
--     with one timestamp; restore brings back exactly what that archive took (as 022).
--   All three functions run as the caller (security invoker): RLS and can_edit() apply.
--
-- No student-level data: the tables have no column for a name, ID, birth date or email
-- of a student (created_by / archived_by are the staff member's sign-in, as everywhere).
-- The save function reads only the named keys of each JSON row (school_id,
-- student_type, student_count, ceeb_as_typed; name_as_typed, city_as_typed,
-- state_as_typed, kind), so any other field sent is dropped, never stored.
--
-- Not affected: every existing table, row, policy and function. No column is added to
-- an existing table. schools.enrollment (the school's own size) is unrelated. The
-- scraper never touches these tables. Additive only: the app on main keeps working.
--
-- BEFORE APPLYING (read-only):
--   -- 1. Nothing with these names yet. Expect six nulls.
--   select to_regclass('public.siue_student_batches'), to_regclass('public.siue_student_counts'),
--          to_regclass('public.siue_student_other_sources'), to_regclass('public.siue_student_current_batches'),
--          to_regclass('public.siue_student_current'), to_regclass('public.siue_student_current_other');
--   -- 2. Postgres 15 or later (views that run as the caller). Expect 150000 or more.
--   select current_setting('server_version_num')::int;
--   -- 3. The helpers this file uses exist. Expect can_edit(), guard_bulk_delete(),
--   --    stamp_archive().
--   select p.oid::regprocedure from pg_proc p
--   where p.pronamespace = 'public'::regnamespace
--     and p.proname in ('can_edit', 'guard_bulk_delete', 'stamp_archive') order by 1;
--   -- 4. The school key type. Expect text.
--   select data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'schools' and column_name = 'facility_key';
--
-- Reversible: see REVERSE at the bottom (it keeps the tables and their rows).

begin;

-- 1. The tables.
create table public.siue_student_batches (
  batch_id     uuid primary key default gen_random_uuid(),
  term         text not null check (term ~ '^(Spring|Summer|Fall) [0-9]{4}$'),
  file_name    text not null check (char_length(file_name) between 1 and 300),
  file_hash    text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  row_count    integer not null check (row_count >= 0),
  created_at   timestamptz not null default now(),
  created_by   text default (auth.jwt() ->> 'email'),
  archived     boolean not null default false,
  archived_at  timestamptz,
  archived_by  text
);
create index siue_student_batches_term on public.siue_student_batches (term, created_at desc);
create index siue_student_batches_file_hash on public.siue_student_batches (file_hash);

create table public.siue_student_counts (
  count_id       bigint generated always as identity primary key,
  batch_id       uuid not null references public.siue_student_batches (batch_id),
  school_id      text not null references public.schools (facility_key),
  student_type   text not null check (student_type in ('freshman', 'transfer', 'other', 'unspecified')),
  student_count  integer not null check (student_count >= 1),
  ceeb_as_typed  text not null default '' check (char_length(ceeb_as_typed) <= 100),
  created_at     timestamptz not null default now(),
  created_by     text default (auth.jwt() ->> 'email'),
  archived       boolean not null default false,
  archived_at    timestamptz,
  archived_by    text,
  unique (batch_id, school_id, student_type)
);
create index siue_student_counts_school_id on public.siue_student_counts (school_id);

create table public.siue_student_other_sources (
  source_id      bigint generated always as identity primary key,
  batch_id       uuid not null references public.siue_student_batches (batch_id),
  name_as_typed  text not null check (char_length(btrim(name_as_typed)) between 1 and 200),
  city_as_typed  text not null default '' check (char_length(city_as_typed) <= 100),
  state_as_typed text not null default '' check (char_length(state_as_typed) <= 50),
  ceeb_as_typed  text not null default '' check (char_length(ceeb_as_typed) <= 100),
  kind           text not null check (kind in ('college', 'not_in_list', 'placeholder')),
  student_type   text not null check (student_type in ('freshman', 'transfer', 'other', 'unspecified')),
  student_count  integer not null check (student_count >= 1),
  created_at     timestamptz not null default now(),
  created_by     text default (auth.jwt() ->> 'email'),
  archived       boolean not null default false,
  archived_at    timestamptz,
  archived_by    text,
  unique (batch_id, name_as_typed, city_as_typed, state_as_typed, ceeb_as_typed, student_type)
);
create index siue_student_other_sources_batch_id on public.siue_student_other_sources (batch_id);

-- 2. Saved uploads can't be edited: only the archive columns may change.
create or replace function public.refuse_siue_student_edit()
returns trigger
language plpgsql
set search_path = ''
as $fn$
declare
  archive_columns text[] := array['archived', 'archived_at', 'archived_by'];
begin
  if (to_jsonb(new) - archive_columns) is distinct from (to_jsonb(old) - archive_columns) then
    raise exception 'A saved SIUE students upload can''t be changed. Upload the term again: the new upload replaces it.';
  end if;
  return new;
end;
$fn$;
revoke all on function public.refuse_siue_student_edit() from public, anon, authenticated;

-- 3. Protections, as on every data table. Editors and admins only, for reading too.
do $protect$
declare
  t text;
begin
  foreach t in array array['siue_student_batches', 'siue_student_counts', 'siue_student_other_sources'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Editors only" on public.%I for all to authenticated using (public.can_edit()) with check (public.can_edit())', t);
    execute format('create policy "deny delete" on public.%I as restrictive for delete to authenticated using (false)', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create trigger guard_bulk_delete after delete on public.%I referencing old table as deleted for each statement execute function public.guard_bulk_delete()', t);
    execute format('create trigger stamp_archive before update of archived on public.%I for each row execute function public.stamp_archive()', t);
    execute format('create trigger refuse_edit before update on public.%I for each row execute function public.refuse_siue_student_edit()', t);
  end loop;
end
$protect$;

-- 4. The current upload of each term, and its rows. Newest first; the id breaks a tie.
create view public.siue_student_current_batches with (security_invoker = true) as
select distinct on (b.term) b.term, b.batch_id, b.file_name, b.row_count, b.created_at, b.created_by
from public.siue_student_batches b
where not b.archived
order by b.term, b.created_at desc, b.batch_id desc;

create view public.siue_student_current with (security_invoker = true) as
select cb.term, cb.batch_id, c.school_id, c.student_type, c.student_count
from public.siue_student_current_batches cb
join public.siue_student_counts c on c.batch_id = cb.batch_id and not c.archived;

create view public.siue_student_current_other with (security_invoker = true) as
select cb.term, cb.batch_id, o.name_as_typed, o.city_as_typed, o.state_as_typed, o.kind,
       o.student_type, o.student_count
from public.siue_student_current_batches cb
join public.siue_student_other_sources o on o.batch_id = cb.batch_id and not o.archived;

revoke all on public.siue_student_current_batches, public.siue_student_current,
              public.siue_student_current_other from public, anon, authenticated;
grant select on public.siue_student_current_batches, public.siue_student_current,
                public.siue_student_current_other to authenticated;

-- 5. Save an upload and its rows together. Returns the new upload's id.
--    p_counts: [{"school_id": "...", "student_type": "freshman", "student_count": 12,
--                "ceeb_as_typed": "..."}, ...]
--    p_other:  [{"name_as_typed": "...", "city_as_typed": "...", "state_as_typed": "...",
--                "ceeb_as_typed": "...", "kind": "college", "student_type": "transfer",
--                "student_count": 7}, ...]
create or replace function public.save_siue_student_batch(
  p_term text,
  p_file_name text,
  p_file_hash text,
  p_row_count integer,
  p_counts jsonb,
  p_other jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_counts jsonb := coalesce(p_counts, '[]'::jsonb);
  v_other jsonb := coalesce(p_other, '[]'::jsonb);
  v_batch uuid;
  v_saved integer;
  v_bad text;
begin
  if p_term is null or p_term !~ '^(Spring|Summer|Fall) [0-9]{4}$' then
    raise exception 'The term must be written like "Fall 2026" (got %)', coalesce(p_term, 'nothing');
  end if;
  if jsonb_typeof(v_counts) <> 'array' or jsonb_typeof(v_other) <> 'array' then
    raise exception 'Counts must be JSON arrays';
  end if;
  if jsonb_array_length(v_counts) + jsonb_array_length(v_other) = 0 then
    raise exception 'An upload needs at least one count';
  end if;
  if jsonb_array_length(v_counts) > 5000 or jsonb_array_length(v_other) > 5000 then
    raise exception 'An upload is limited to 5000 schools and 5000 other institutions';
  end if;

  -- Every count a whole number of at least 1 (and below a million), every type known.
  select coalesce(e ->> 'student_count', 'nothing') into v_bad
  from jsonb_array_elements(v_counts || v_other) e
  where jsonb_typeof(e -> 'student_count') is distinct from 'number'
     or (e ->> 'student_count') !~ '^[1-9][0-9]{0,5}$'
  limit 1;
  if found then
    raise exception 'Every count must be a whole number of at least 1 (found %)', v_bad;
  end if;
  select coalesce(e ->> 'student_type', 'nothing') into v_bad
  from jsonb_array_elements(v_counts || v_other) e
  where coalesce(e ->> 'student_type', '') not in ('freshman', 'transfer', 'other', 'unspecified')
  limit 1;
  if found then
    raise exception 'Unknown student type (%): use freshman, transfer, other or unspecified', v_bad;
  end if;

  -- Schools: in the list, not archived, each school and type once.
  select coalesce(e ->> 'school_id', 'nothing') into v_bad
  from jsonb_array_elements(v_counts) e
  where not exists (select 1 from public.schools s
                    where s.facility_key = btrim(e ->> 'school_id') and not s.archived)
  limit 1;
  if found then
    raise exception 'One of the schools is archived or no longer in the list (%)', v_bad;
  end if;
  select btrim(e ->> 'school_id') || ', ' || (e ->> 'student_type') into v_bad
  from jsonb_array_elements(v_counts) e
  group by btrim(e ->> 'school_id'), e ->> 'student_type'
  having count(*) > 1
  limit 1;
  if found then
    raise exception 'The same school and student type is listed twice (%): add the counts up first', v_bad;
  end if;

  -- One upload per term at a time; the timestamp is taken after the lock, so the
  -- upload saved last is the newest.
  perform pg_advisory_xact_lock(hashtextextended('siue_student_batches:' || p_term, 0));

  insert into public.siue_student_batches (term, file_name, file_hash, row_count, created_at)
  values (p_term, p_file_name, p_file_hash, p_row_count, clock_timestamp())
  returning batch_id into v_batch;

  insert into public.siue_student_counts (batch_id, school_id, student_type, student_count, ceeb_as_typed)
  select v_batch, btrim(e ->> 'school_id'), e ->> 'student_type', (e ->> 'student_count')::integer,
         coalesce(btrim(e ->> 'ceeb_as_typed'), '')
  from jsonb_array_elements(v_counts) e;
  get diagnostics v_saved = row_count;
  if v_saved <> jsonb_array_length(v_counts) then
    raise exception 'Expected % school counts, saved %', jsonb_array_length(v_counts), v_saved;
  end if;

  insert into public.siue_student_other_sources
    (batch_id, name_as_typed, city_as_typed, state_as_typed, ceeb_as_typed, kind, student_type, student_count)
  select v_batch, btrim(e ->> 'name_as_typed'), coalesce(btrim(e ->> 'city_as_typed'), ''),
         coalesce(btrim(e ->> 'state_as_typed'), ''), coalesce(btrim(e ->> 'ceeb_as_typed'), ''),
         e ->> 'kind', e ->> 'student_type', (e ->> 'student_count')::integer
  from jsonb_array_elements(v_other) e;
  get diagnostics v_saved = row_count;
  if v_saved <> jsonb_array_length(v_other) then
    raise exception 'Expected % other institutions, saved %', jsonb_array_length(v_other), v_saved;
  end if;

  return v_batch;
end;
$fn$;

-- 6. Archive an upload: it and its rows, with one timestamp.
create or replace function public.archive_siue_student_batch(p_batch_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  ts timestamptz := now();
  who text := coalesce(auth.jwt() ->> 'email', 'database');
begin
  update public.siue_student_batches
     set archived = true, archived_at = ts, archived_by = who
   where batch_id = p_batch_id and not archived;
  if not found then
    raise exception 'Upload % not found or already archived', p_batch_id;
  end if;
  update public.siue_student_counts
     set archived = true, archived_at = ts, archived_by = who
   where batch_id = p_batch_id and not archived;
  update public.siue_student_other_sources
     set archived = true, archived_at = ts, archived_by = who
   where batch_id = p_batch_id and not archived;
end;
$fn$;

-- 7. Restore an upload and exactly the rows archived with it.
create or replace function public.restore_siue_student_batch(p_batch_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  ts timestamptz;
begin
  select archived_at into ts from public.siue_student_batches
   where batch_id = p_batch_id and archived;
  if not found then
    raise exception 'Upload % not found or not archived', p_batch_id;
  end if;
  update public.siue_student_counts
     set archived = false
   where batch_id = p_batch_id and archived and archived_at = ts;
  update public.siue_student_other_sources
     set archived = false
   where batch_id = p_batch_id and archived and archived_at = ts;
  update public.siue_student_batches set archived = false where batch_id = p_batch_id;
end;
$fn$;

revoke all on function public.save_siue_student_batch(text, text, text, integer, jsonb, jsonb) from public, anon;
revoke all on function public.archive_siue_student_batch(uuid) from public, anon;
revoke all on function public.restore_siue_student_batch(uuid) from public, anon;
grant execute on function public.save_siue_student_batch(text, text, text, integer, jsonb, jsonb) to authenticated;
grant execute on function public.archive_siue_student_batch(uuid) to authenticated;
grant execute on function public.restore_siue_student_batch(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- VERIFICATION
-- ============================================================================

-- TEST 1 — grants, policies, triggers. Expect, for each of the three tables:
-- authenticated INSERT, SELECT, UPDATE and nothing for anon; policies "Editors only"
-- (permissive, ALL) and "deny delete" (restrictive, DELETE); RLS on; triggers
-- guard_bulk_delete, refuse_edit, stamp_archive. For the three views: authenticated
-- SELECT only, and security_invoker=true. For the three functions: prosecdef false and
-- {search_path=""}.
/*
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
from information_schema.role_table_grants
where table_schema = 'public' and table_name like 'siue_student%' and grantee in ('anon', 'authenticated')
group by 1, 2 order by 1, 2;
select tablename, policyname, permissive, cmd from pg_policies
where schemaname = 'public' and tablename like 'siue_student%' order by 1, 2;
select relname, relkind, relrowsecurity, reloptions from pg_class
where relnamespace = 'public'::regnamespace and relname like 'siue_student%' and relkind in ('r', 'v') order by 1;
select tgrelid::regclass, tgname from pg_trigger
where tgrelid::regclass::text like '%siue_student%' and not tgisinternal order by 1, 2;
select proname, prosecdef, proconfig from pg_proc
where pronamespace = 'public'::regnamespace and proname like '%siue_student%' order by 1;
*/

-- TEST 2 — nothing existing changed and the new tables are empty. Expect 0, 0, 0, and
-- the same school count as before applying.
/*
select (select count(*) from public.siue_student_batches) as batches,
       (select count(*) from public.siue_student_counts) as counts,
       (select count(*) from public.siue_student_other_sources) as other_sources,
       (select count(*) from public.schools) as schools;
*/

-- TEST 3 — the rules, for the SQL Editor. Select from "do $test032$" to the end of the
-- final select and run it. It adds two made-up role rows (an editor and a viewer) and
-- works through the functions as each, using three real schools; the inner block always
-- ends by raising an exception, so every change is undone and only the report survives.
-- Expect every line to start with PASS.
/*
do $test032$
declare
  report text := '';
  e uuid := '00000000-0000-4000-8000-0000000032e1';
  v uuid := '00000000-0000-4000-8000-0000000032f1';
  k text[];
  a uuid;
  b uuid;
  c uuid;
  n integer;
  total integer;
  ok boolean;
  editor_claims text := json_build_object('sub', '00000000-0000-4000-8000-0000000032e1', 'role', 'authenticated', 'aal', 'aal2', 'email', 'test032-editor@siue.edu')::text;
  hash_a text := repeat('a', 64);
  hash_b text := repeat('b', 64);
begin
  begin
    insert into public.user_roles (user_id, email, role) values
      (e, 'test032-editor@siue.edu', 'editor'), (v, 'test032-viewer@siue.edu', 'viewer');
    select array_agg(facility_key) into k from (
      select facility_key from public.schools where not archived order by facility_key limit 3) s;

    set local role authenticated;
    perform set_config('request.jwt.claims', editor_claims, true);

    -- 1. Saving: Fall 2026, upload A. School 1: 12 freshmen and 3 transfers; school 2: 4
    --    (no type column); a college: 7 transfers. 26 students in all.
    a := public.save_siue_student_batch('Fall 2026', 'test032-a.xlsx', hash_a, 5,
      jsonb_build_array(
        jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 12, 'ceeb_as_typed', '140000'),
        jsonb_build_object('school_id', k[1], 'student_type', 'transfer', 'student_count', 3),
        jsonb_build_object('school_id', k[2], 'student_type', 'unspecified', 'student_count', 4, 'student_name', 'NOT STORED')),
      jsonb_build_array(
        jsonb_build_object('name_as_typed', 'Test032 Community College', 'city_as_typed', 'Godfrey', 'state_as_typed', 'IL',
                           'kind', 'college', 'student_type', 'transfer', 'student_count', 7)));
    select count(*) into n from public.siue_student_counts where batch_id = a;
    ok := n = 3
      and (select created_by from public.siue_student_batches where batch_id = a) = 'test032-editor@siue.edu'
      and (select ceeb_as_typed from public.siue_student_counts where batch_id = a and school_id = k[1] and student_type = 'freshman') = '140000'
      and (select count(*) from public.siue_student_other_sources where batch_id = a) = 1;
    report := report || case when ok then 'PASS 1 saved upload A: 3 school counts, 1 college, CEEB kept, who saved it recorded'
      else 'FAIL 1 upload A saved ' || n || ' school counts' end || E'\n';
    select coalesce(sum(student_count), 0) into total from public.siue_student_current where term = 'Fall 2026';
    select total + coalesce(sum(student_count), 0) into total from public.siue_student_current_other where term = 'Fall 2026';
    report := report || case when total = 26 then 'PASS 1b Fall 2026 current total is 26 (A)'
      else 'FAIL 1b Fall 2026 current total is ' || total || ', expected 26' end || E'\n';

    -- 2. Superseding: upload B for the same term (school 1: 20 freshmen). Only B counts;
    --    A is kept as history. Spring 2027 (upload C) is its own term.
    b := public.save_siue_student_batch('Fall 2026', 'test032-b.xlsx', hash_b, 1,
      jsonb_build_array(jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 20)), '[]');
    c := public.save_siue_student_batch('Spring 2027', 'test032-c.xlsx', hash_a, 1,
      jsonb_build_array(jsonb_build_object('school_id', k[3], 'student_type', 'freshman', 'student_count', 5)), '[]');
    select coalesce(sum(student_count), 0) into total from public.siue_student_current where term = 'Fall 2026';
    ok := total = 20
      and (select batch_id from public.siue_student_current_batches where term = 'Fall 2026') = b
      and not exists (select 1 from public.siue_student_current_other where term = 'Fall 2026')
      and (select count(*) from public.siue_student_counts where batch_id = a and not archived) = 3;
    report := report || case when ok then 'PASS 2 B replaced A: Fall 2026 is 20 (not 46), A kept as history'
      else 'FAIL 2 Fall 2026 current total is ' || total end || E'\n';
    ok := (select batch_id from public.siue_student_current_batches where term = 'Spring 2027') = c
      and (select sum(student_count) from public.siue_student_current where term = 'Spring 2027') = 5
      and (select count(*) from public.siue_student_current_batches) >= 2;
    report := report || case when ok then 'PASS 2b another term (Spring 2027) has its own current upload'
      else 'FAIL 2b Spring 2027 isn''t its own current upload' end || E'\n';

    -- 3. Archive and restore: archiving B makes A current again; restoring B puts it back.
    perform public.archive_siue_student_batch(b);
    ok := (select batch_id from public.siue_student_current_batches where term = 'Fall 2026') = a
      and (select sum(student_count) from public.siue_student_current where term = 'Fall 2026') = 19
      and not exists (select 1 from public.siue_student_counts where batch_id = b and not archived);
    report := report || case when ok then 'PASS 3 archiving B: B and its rows archived, A is current again (19 + 7)'
      else 'FAIL 3 archiving B didn''t bring A back' end || E'\n';
    perform public.restore_siue_student_batch(b);
    ok := (select batch_id from public.siue_student_current_batches where term = 'Fall 2026') = b
      and (select sum(student_count) from public.siue_student_current where term = 'Fall 2026') = 20
      and not (select archived from public.siue_student_batches where batch_id = b);
    report := report || case when ok then 'PASS 3b restoring B: B is current again'
      else 'FAIL 3b restoring B didn''t make it current' end || E'\n';
    -- An older upload restored stays history: archive A, restore it, B is still current.
    perform public.archive_siue_student_batch(a);
    perform public.restore_siue_student_batch(a);
    ok := (select batch_id from public.siue_student_current_batches where term = 'Fall 2026') = b
      and (select count(*) from public.siue_student_counts where batch_id = a and not archived) = 3;
    report := report || case when ok then 'PASS 3c restoring replaced upload A keeps B current'
      else 'FAIL 3c restoring A changed the current upload' end || E'\n';

    -- 4. Counts below 1 (and other non-whole numbers) are refused, by the function and
    --    by the tables themselves.
    begin
      perform public.save_siue_student_batch('Fall 2026', 'test032-zero.xlsx', hash_a, 1,
        jsonb_build_array(jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 0)), '[]');
      report := report || 'FAIL 4 a count of 0 was saved' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 4 a count of 0 is refused: ' || sqlerrm || E'\n';
    end;
    begin
      perform public.save_siue_student_batch('Fall 2026', 'test032-neg.xlsx', hash_a, 1, '[]',
        jsonb_build_array(jsonb_build_object('name_as_typed', 'Test032 College', 'kind', 'college',
                                             'student_type', 'transfer', 'student_count', -1)));
      report := report || 'FAIL 4b a count of -1 was saved' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 4b a count of -1 is refused' || E'\n';
    end;
    begin
      perform public.save_siue_student_batch('Fall 2026', 'test032-half.xlsx', hash_a, 1,
        jsonb_build_array(jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 2.5)), '[]');
      report := report || 'FAIL 4c a count of 2.5 was saved' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 4c a count of 2.5 is refused' || E'\n';
    end;
    begin
      insert into public.siue_student_counts (batch_id, school_id, student_type, student_count)
      values (b, k[2], 'freshman', 0);
      report := report || 'FAIL 4d the table took a count of 0' || E'\n';
    exception when check_violation then
      report := report || 'PASS 4d the table itself refuses a count of 0' || E'\n';
    end;

    -- 5. Other refusals: a bad term, an unknown type, the same school and type twice, a
    --    school not in the list. And a saved upload can't be edited.
    begin
      perform public.save_siue_student_batch('Autumn 2026', 'test032-term.xlsx', hash_a, 1,
        jsonb_build_array(jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 5)), '[]');
      report := report || 'FAIL 5 term "Autumn 2026" was saved' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 5 a term not written like "Fall 2026" is refused' || E'\n';
    end;
    begin
      perform public.save_siue_student_batch('Fall 2026', 'test032-type.xlsx', hash_a, 1,
        jsonb_build_array(jsonb_build_object('school_id', k[1], 'student_type', 'sophomore', 'student_count', 5)), '[]');
      report := report || 'FAIL 5b an unknown type was saved' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 5b an unknown student type is refused' || E'\n';
    end;
    begin
      perform public.save_siue_student_batch('Fall 2026', 'test032-twice.xlsx', hash_a, 2,
        jsonb_build_array(jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 5),
                          jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 6)), '[]');
      report := report || 'FAIL 5c the same school and type twice was saved' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 5c the same school and type twice is refused' || E'\n';
    end;
    begin
      perform public.save_siue_student_batch('Fall 2026', 'test032-unknown.xlsx', hash_a, 1,
        jsonb_build_array(jsonb_build_object('school_id', 'NOT-A-SCHOOL', 'student_type', 'freshman', 'student_count', 5)), '[]');
      report := report || 'FAIL 5d a school not in the list was saved' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 5d a school not in the list is refused' || E'\n';
    end;
    begin
      update public.siue_student_counts set student_count = 99 where batch_id = b;
      report := report || 'FAIL 5e a saved count was changed' || E'\n';
    exception when raise_exception then
      report := report || 'PASS 5e a saved count can''t be changed' || E'\n';
    end;
    select (select count(*) from public.siue_student_batches where file_name like 'test032-%') into n;
    report := report || case when n = 3 then 'PASS 5f nothing refused was saved (3 uploads: A, B, C)'
      else 'FAIL 5f ' || n || ' test uploads exist, expected 3' end || E'\n';

    -- 6. A viewer reads 0 rows from every table and view, and can't save.
    perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test032-viewer@siue.edu')::text, true);
    select (select count(*) from public.siue_student_batches) + (select count(*) from public.siue_student_counts)
         + (select count(*) from public.siue_student_other_sources) + (select count(*) from public.siue_student_current_batches)
         + (select count(*) from public.siue_student_current) + (select count(*) from public.siue_student_current_other)
      into n;
    report := report || case when n = 0 then 'PASS 6 a viewer reads 0 rows from the 3 tables and 3 views'
      else 'FAIL 6 a viewer reads ' || n || ' rows' end || E'\n';
    begin
      perform public.save_siue_student_batch('Fall 2026', 'test032-viewer.xlsx', hash_a, 1,
        jsonb_build_array(jsonb_build_object('school_id', k[1], 'student_type', 'freshman', 'student_count', 5)), '[]');
      report := report || 'FAIL 6b a viewer saved an upload' || E'\n';
    exception when insufficient_privilege then
      report := report || 'PASS 6b a viewer can''t save an upload' || E'\n';
    end;
    -- An editor without the authenticator step counts as a viewer (025).
    perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test032-editor@siue.edu')::text, true);
    select (select count(*) from public.siue_student_batches) + (select count(*) from public.siue_student_current) into n;
    report := report || case when n = 0 then 'PASS 6c an editor without the authenticator step reads 0 rows'
      else 'FAIL 6c an aal1 editor reads ' || n || ' rows' end || E'\n';

    -- 7. Nobody can delete: DELETE isn't granted (and "deny delete" backs it up).
    perform set_config('request.jwt.claims', editor_claims, true);
    begin
      delete from public.siue_student_counts where batch_id = a;
      get diagnostics n = row_count;
      report := report || case when n = 0 then 'PASS 7 delete on counts removes nothing' else 'FAIL 7 deleted ' || n || ' counts' end || E'\n';
    exception when insufficient_privilege then
      report := report || 'PASS 7 an editor''s delete on counts is refused' || E'\n';
    end;
    begin
      delete from public.siue_student_other_sources where batch_id = a;
      get diagnostics n = row_count;
      report := report || case when n = 0 then 'PASS 7b delete on other institutions removes nothing' else 'FAIL 7b deleted ' || n || ' rows' end || E'\n';
    exception when insufficient_privilege then
      report := report || 'PASS 7b an editor''s delete on other institutions is refused' || E'\n';
    end;
    begin
      delete from public.siue_student_batches where batch_id = a;
      get diagnostics n = row_count;
      report := report || case when n = 0 then 'PASS 7c delete on uploads removes nothing' else 'FAIL 7c deleted ' || n || ' uploads' end || E'\n';
    exception when insufficient_privilege then
      report := report || 'PASS 7c an editor''s delete on uploads is refused' || E'\n';
    end;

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
             and (select count(*) from public.siue_student_batches) = 0
             and (select count(*) from public.siue_student_counts) = 0
             and (select count(*) from public.siue_student_other_sources) = 0
            then 'PASS 8 rolled back: no test rows left'
            else 'FAIL 8 test rows were left behind' end;
*/


-- ============================================================================
-- REVERSE (keeps the three tables and their rows; the app then can't save or read them)
-- ============================================================================
/*
begin;
drop function if exists public.save_siue_student_batch(text, text, text, integer, jsonb, jsonb);
drop function if exists public.archive_siue_student_batch(uuid);
drop function if exists public.restore_siue_student_batch(uuid);
drop view if exists public.siue_student_current_other;
drop view if exists public.siue_student_current;
drop view if exists public.siue_student_current_batches;
commit;
notify pgrst, 'reload schema';
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING and TEST outputs here)
-- ============================================================================
--   2026-12-03, on a throwaway local Postgres 18 with a stub of Supabase's roles (anon and
--   authenticated, with Supabase's default grants on new tables), auth.jwt(), auth.uid(),
--   user_roles, assigned_role() / app_role() / can_edit() (025 rules), guard_bulk_delete
--   (002), stamp_archive (009) and four schools (one archived):
--   * BEFORE APPLYING: six nulls; 180004; can_edit(), guard_bulk_delete(), stamp_archive();
--     text.
--   * Migration: success.
--   * TEST 1: authenticated INSERT, SELECT, UPDATE on the three tables and SELECT on the
--     three views; no row for anon. "Editors only" (permissive, ALL) and "deny delete"
--     (restrictive, DELETE) on each table; RLS on; views security_invoker=true; triggers
--     guard_bulk_delete, refuse_edit, stamp_archive on each table; the four functions
--     prosecdef false, search_path "".
--   * TEST 2: 0, 0, 0, 4.
--   * TEST 3: all 24 PASS (1, 1b, 2, 2b, 3, 3b, 3c, 4, 4b, 4c, 4d, 5, 5b–5f, 6, 6b, 6c,
--     7, 7b, 7c, 8).
--   * Deliberate breaks, each applied in a transaction and rolled back, to show the tests
--     catch them:
--       - a permissive "viewers read" policy on the three tables: FAIL 6 (a viewer reads
--         13 rows) and FAIL 6c (an aal1 editor reads 5 rows); the other 22 PASS.
--       - DELETE granted and "deny delete" dropped: FAIL 7, 7b, 7c (3 counts, 1 other
--         institution, 1 upload deleted).
--       - the current-upload view without DISTINCT ON (uploads added up): FAIL 2 (Fall
--         2026 total 39, not 20).
--       - the count >= 1 rule dropped from siue_student_counts: FAIL 4d.
--     After the rollbacks, TEST 3 again: all 24 PASS.
--
--   Applied 2026-12-08 in the SQL Editor. Results as reported:
--   * BEFORE APPLYING 1: six nulls. 2: 170011. 3: can_edit(), guard_bulk_delete(),
--     stamp_archive(). 4: text.
--   * Migration: success.
--   * TEST 1: authenticated INSERT, SELECT, UPDATE on the three tables and SELECT on the
--     three views; nothing for anon. "Editors only" (permissive, ALL) and "deny delete"
--     (restrictive, DELETE) on each table; RLS on; views security_invoker=true; triggers
--     guard_bulk_delete, refuse_edit and stamp_archive on each table; the four functions
--     not security definer, search_path "".
--   * TEST 2: 0, 0, 0, schools 1806.
--   * TEST 3: all 24 PASS. (A first run showed FAIL 1b only because a copied literal had
--     been wrapped across lines; run again from the file, it passed.)
--
--   Applied under the draft name 032_siue_student_counts.sql. Renamed to
--   033_siue_student_counts.sql on 2026-12-08, after 032_drop_legacy_all_policies.sql
--   (applied 2026-12-02) took 032; the database was not touched again.
