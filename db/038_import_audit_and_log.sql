-- 038 — Stamps on every activity, import and import row, and an import change log (C04)
--
-- Applied to production 2026-12-14. First of the Phase 4 files: 039 and 040 need it.
--
-- Why (audit C04): who created a record was a column default that a request could override;
-- changing only an activity's "Please specify" text wasn't stamped; an archive stamp sent
-- by the browser was kept; and imports and their rows had no "changed by" at all.
--
-- What it does:
--   * One trigger, stamp_import_record, on activities, import_batches and import_rows, in
--     place of stamp_activity_insert, stamp_activity_update and (on these three tables)
--     stamp_archive. It does everything they did:
--       - created_by: the signed-in email, or "database"; it never changes afterwards;
--       - updated_at and updated_by: set when the content changes and kept otherwise, so
--         archiving or restoring alone doesn't count as an edit;
--       - archived_at and archived_by: set on archive, cleared on restore.
--     New: every content column counts (activity_type_other too), and whatever an app
--     request sends for these seven columns is ignored. Without a sign-in (the SQL Editor,
--     a restore from a backup) the stamps given on an insert or an archive are kept.
--   * import_batches: updated_at, updated_by, created_event_id (the event this upload
--     made), replaces, link_skipped_at and link_skipped_by, and a foreign key on event_id.
--     import_rows: updated_at and updated_by.
--   * import_changes: the log of every change to an import. Everyone signed in reads it;
--     only the database's own functions write it; nobody edits or deletes an entry. It
--     never holds a visitor's name.
--
-- What it does NOT change: no existing row (the new columns start empty), no policy, and
-- not the three old functions, which other tables and REVERSE still use.
--
-- The app on main keeps working: what it sends for these columns was already the same.
--
-- BEFORE APPLYING (read-only). Paste the outputs into "Checked before applying".
--   -- 1. Nothing here exists yet. Expect null, then no rows.
--   select to_regclass('public.import_changes');
--   select table_name, column_name from information_schema.columns where table_schema = 'public'
--     and ((table_name = 'import_batches' and column_name in ('updated_at','updated_by','created_event_id','replaces','link_skipped_at','link_skipped_by'))
--       or (table_name = 'import_rows' and column_name in ('updated_at','updated_by')));
--   -- 2. The stamp columns today. Expect activities 7, import_batches 5 and import_rows 5:
--   --    those two lack only updated_at and updated_by, which this file adds. It then checks
--   --    that all 21 exist and stops, changing nothing, if one is missing.
--   select table_name, count(*), string_agg(column_name, ', ' order by column_name) from information_schema.columns
--   where table_schema = 'public' and table_name in ('activities', 'import_batches', 'import_rows')
--     and column_name in ('archived', 'archived_at', 'archived_by', 'created_at', 'created_by', 'updated_at', 'updated_by')
--   group by 1 order by 1;
--   -- 3. Generated columns. Expect no rows. (If there are any, this file leaves them out of
--   --    "changed" by itself: a BEFORE trigger sees them empty.)
--   select attrelid::regclass as on_table, attname from pg_attribute where attgenerated <> '' and not attisdropped
--     and attrelid in ('public.activities'::regclass, 'public.import_batches'::regclass, 'public.import_rows'::regclass);
--   -- 4. Every import's event exists (the new foreign key needs it). Expect 0.
--   select count(*) from public.import_batches b where b.event_id is not null
--     and not exists (select 1 from public.events e where e.event_id = b.event_id);
--   -- 5. Triggers on the three tables. Expect guard_bulk_delete, require_other_text and
--   --    stamp_archive on import_batches; those plus stamp_activity_insert and
--   --    stamp_activity_update on activities; guard_bulk_delete and stamp_archive on
--   --    import_rows. Stop if there is any other.
--   select tgrelid::regclass, tgname from pg_trigger where not tgisinternal and tgrelid in
--     ('public.activities'::regclass, 'public.import_batches'::regclass, 'public.import_rows'::regclass) order by 1, 2;
--   -- 6. Counts and the newest edit, to compare after.
--   select (select count(*) from public.activities) as activities, (select count(*) from public.import_batches) as batches,
--          (select count(*) from public.import_rows) as import_rows, (select max(updated_at) from public.activities) as newest_edit;

begin;

alter table public.import_batches
  add column updated_at timestamptz,
  add column updated_by text,
  -- The event this upload created (not one it was only linked to).
  add column created_event_id integer references public.events (event_id),
  -- The import this one replaced.
  add column replaces uuid references public.import_batches (batch_id),
  -- "Skip" on the Unlinked attendance lists screen.
  add column link_skipped_at timestamptz,
  add column link_skipped_by text,
  add constraint import_batches_event_id_fkey foreign key (event_id) references public.events (event_id);
alter table public.import_rows
  add column updated_at timestamptz,
  add column updated_by text;

-- Who and when, from the signed-in account. What an app request sends for these is ignored.
-- Its arguments are the table's generated columns, if it has any.
create function public.stamp_import_record()
returns trigger
language plpgsql
set search_path = ''
as $fn$
declare
  from_app boolean := coalesce(current_setting('request.jwt.claims', true), '') <> '';
  who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', 'database');
  not_content text[] := array['created_at', 'created_by', 'updated_at', 'updated_by', 'archived', 'archived_at', 'archived_by']
                        || coalesce(tg_argv::text[], '{}');
begin
  if tg_op = 'INSERT' then
    if from_app then
      new.created_at := now();
      new.created_by := who;
      new.updated_at := null;
      new.updated_by := null;
      new.archived_at := case when new.archived then now() end;
      new.archived_by := case when new.archived then who end;
    else
      new.created_at := coalesce(new.created_at, now());
      new.created_by := coalesce(new.created_by, who);
    end if;
    return new;
  end if;

  new.created_at := old.created_at;
  new.created_by := old.created_by;
  if (to_jsonb(new) - not_content) is distinct from (to_jsonb(old) - not_content) then
    new.updated_at := now();
    new.updated_by := who;
  else
    new.updated_at := old.updated_at;
    new.updated_by := old.updated_by;
  end if;

  if new.archived and not old.archived then
    new.archived_at := case when from_app then now() else coalesce(new.archived_at, now()) end;
    new.archived_by := case when from_app then who else coalesce(new.archived_by, who) end;
  elsif old.archived and not new.archived then
    new.archived_at := null;
    new.archived_by := null;
  elsif from_app then
    new.archived_at := old.archived_at;
    new.archived_by := old.archived_by;
  end if;
  return new;
end;
$fn$;
revoke all on function public.stamp_import_record() from public, anon, authenticated;

drop trigger stamp_activity_insert on public.activities;
drop trigger stamp_activity_update on public.activities;
drop trigger stamp_archive on public.activities;
drop trigger stamp_archive on public.import_batches;
drop trigger stamp_archive on public.import_rows;

do $triggers$
declare
  t text;
  n integer;
  generated text;
begin
  foreach t in array array['activities', 'import_batches', 'import_rows'] loop
    select count(*) into n from information_schema.columns where table_schema = 'public' and table_name = t
       and column_name in ('archived', 'archived_at', 'archived_by', 'created_at', 'created_by', 'updated_at', 'updated_by');
    if n <> 7 then raise exception 'public.% has % of the 7 stamp columns', t, n; end if;
    select coalesce(string_agg(quote_literal(attname), ', ' order by attnum), '') into generated from pg_catalog.pg_attribute
     where attrelid = format('public.%I', t)::regclass and attgenerated <> '' and not attisdropped;
    execute format('create trigger stamp_import_record before insert or update on public.%I for each row execute function public.stamp_import_record(%s)', t, generated);
  end loop;
end
$triggers$;

-- The change log. Never holds a visitor's name: a removed name is logged without it.
create table public.import_changes (
  change_id       bigint generated always as identity primary key,
  batch_id        uuid not null references public.import_batches (batch_id),
  row_id          bigint references public.import_rows (row_id),
  activity_id     uuid references public.activities (activity_id),
  action          text not null check (action in ('created', 'changed', 'undone', 'row_changed', 'row_removed',
                    'row_restored', 'name_removed', 'activity_changed', 'archived', 'restored', 'replaced',
                    'rows_attached', 'link_skipped', 'link_unskipped',
                    -- A fix made by the database owner (039). The app can't undo it.
                    'corrected')),
  old_values      jsonb not null default '{}',
  new_values      jsonb not null default '{}',
  -- Activities whose old value wasn't the batch's, so an undo puts each one back exactly.
  old_activities  jsonb not null default '{}',
  activities      integer,
  undoes          bigint unique references public.import_changes (change_id),
  changed_at      timestamptz not null default now(),
  changed_by_id   uuid default auth.uid(),
  changed_by      text not null default coalesce(auth.jwt() ->> 'email', 'database')
);
create index import_changes_batch_id on public.import_changes (batch_id, change_id desc);
alter table public.import_changes enable row level security;
create policy "Authenticated users read" on public.import_changes for select to authenticated using (true);
revoke all on public.import_changes from public, anon, authenticated;
grant select on public.import_changes to authenticated;

create function public.refuse_import_log_edit()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  raise exception 'import_changes is a log: entries can''t be changed or removed' using errcode = '42501';
end;
$fn$;
revoke all on function public.refuse_import_log_edit() from public, anon, authenticated;
create trigger refuse_import_log_edit before update or delete on public.import_changes
  for each row execute function public.refuse_import_log_edit();
create trigger refuse_import_log_truncate before truncate on public.import_changes
  for each statement execute function public.refuse_import_log_edit();

commit;

notify pgrst, 'reload schema';

-- AFTER APPLYING (read-only). Run BEFORE check 2 again and expect 7, 7, 7; then check 6 and
-- expect the same numbers as before.


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes two test accounts, activities and
-- an import, and ends with an exception so EVERYTHING it did is rolled back (the exception
-- is expected). Its message gives the counts and prints any line that isn't a PASS.
-- Expect 25 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  e uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  editor_claims text; viewer_claims text;
  res text[] := '{}'; pass integer; fail integer;
  k text; a uuid; b uuid; r record; t text;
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
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test038-editor@example.invalid')::text;
  viewer_claims := json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test038-viewer@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values
    (e, 'test038-editor@example.invalid', 'editor'), (v, 'test038-viewer@example.invalid', 'viewer');
  select min(facility_key) into k from public.schools where not archived;
  foreach t in array array['activities', 'import_batches', 'import_rows'] loop
    res := res || pg_temp.ok('0 all seven stamp columns on ' || t, (select count(*) = 7 from information_schema.columns
      where table_schema = 'public' and table_name = t
        and column_name in ('archived', 'archived_at', 'archived_by', 'created_at', 'created_by', 'updated_at', 'updated_by')));
  end loop;

  -- 1. The app: a creator, created date and archive stamp it sends are ignored.
  perform set_config('request.jwt.claims', editor_claims, true);
  insert into public.activities (school_id, activity_type, activity_type_other, date, description, created_by, created_at, updated_by, updated_at, archived_by, archived_at)
  values (k, 'other', 'Panel', '2026-10-01', 'TEST 038', 'forged', '2001-01-01', 'forged', '2001-01-01', 'forged', '2001-01-01') returning activity_id into a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('1 a forged creator and created date are ignored', r.created_by = 'test038-editor@example.invalid' and r.created_at = now());
  res := res || pg_temp.ok('1b a new activity has no edit or archive stamp', r.updated_at is null and r.updated_by is null and r.archived_at is null and r.archived_by is null);

  -- 2. C04: only the "Please specify" text changes.
  update public.activities set activity_type_other = 'Career panel', updated_by = 'forged', created_by = 'forged' where activity_id = a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('2 an edit of only activity_type_other is stamped', r.updated_by is not distinct from 'test038-editor@example.invalid' and r.updated_at is not distinct from now());
  res := res || pg_temp.ok('2b a forged creator is ignored on an edit too', r.created_by = 'test038-editor@example.invalid');

  -- 3. Archiving and restoring alone isn't an edit; archive stamps come from the sign-in.
  --    The edit stamp is first set back in time, so a new one would show.
  alter table public.activities disable trigger stamp_import_record;
  update public.activities set updated_at = '2026-01-02', updated_by = 'earlier editor' where activity_id = a;
  alter table public.activities enable trigger stamp_import_record;
  update public.activities set archived = true, archived_at = '2001-01-01', archived_by = 'forged' where activity_id = a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('3 a forged archive stamp is ignored', r.archived_by = 'test038-editor@example.invalid' and r.archived_at = now());
  res := res || pg_temp.ok('3b archiving alone keeps updated_at and updated_by', r.updated_at = '2026-01-02' and r.updated_by = 'earlier editor');
  update public.activities set archived_at = '2001-01-01', archived_by = 'forged' where activity_id = a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('3c an archive stamp can''t be rewritten afterwards', r.archived_by = 'test038-editor@example.invalid' and r.archived_at = now());
  update public.activities set archived = false where activity_id = a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('3d restoring clears the archive stamp', r.archived_at is null and r.archived_by is null);
  res := res || pg_temp.ok('3e restoring alone keeps updated_at and updated_by', r.updated_at = '2026-01-02' and r.updated_by = 'earlier editor');

  -- 4. Imports and their rows carry the same stamps.
  insert into public.import_batches (file_name, file_hash, row_count, activity_type, activity_date, created_by, created_at)
  values ('TEST 038.xlsx', md5('test038') || md5('test038'), 1, 'visit', '2026-10-01', 'forged', '2001-01-01') returning batch_id into b;
  update public.import_batches set description = 'changed' where batch_id = b;
  select * into r from public.import_batches where batch_id = b;
  res := res || pg_temp.ok('4 an import is stamped', r.created_by = 'test038-editor@example.invalid' and r.created_at = now() and r.updated_by = 'test038-editor@example.invalid');
  insert into public.import_rows (batch_id, row_number, created_by) values (b, 1, 'forged');
  update public.import_rows set visitors = 4 where batch_id = b;
  select * into r from public.import_rows where batch_id = b;
  res := res || pg_temp.ok('4b an import row is stamped', r.created_by = 'test038-editor@example.invalid' and r.updated_by = 'test038-editor@example.invalid');

  -- 5. Without a sign-in (the SQL Editor): given stamps stay, missing ones are "database".
  perform set_config('request.jwt.claims', '', true);
  insert into public.activities (school_id, activity_type, date, created_by, created_at, updated_by, updated_at, archived, archived_by, archived_at)
  values (k, 'visit', '2026-10-01', 'from backup', '2020-02-02', 'backup editor', '2020-03-03', true, 'backup archiver', '2020-04-04') returning activity_id into a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('5 an insert from the SQL Editor keeps the stamps it gives', r.created_by = 'from backup' and r.created_at = '2020-02-02'
    and r.updated_by = 'backup editor' and r.updated_at = '2020-03-03' and r.archived_by = 'backup archiver' and r.archived_at = '2020-04-04');
  insert into public.activities (school_id, activity_type, date) values (k, 'visit', '2026-10-01') returning activity_id into a;
  update public.activities set outcome = 'x' where activity_id = a;
  update public.activities set archived = true where activity_id = a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('5b otherwise it is stamped "database"', r.created_by = 'database' and r.updated_by = 'database' and r.archived_by = 'database' and r.archived_at = now());
  update public.activities set archived = false where activity_id = a;
  update public.activities set archived = true, archived_at = '2020-04-04', archived_by = 'backup archiver' where activity_id = a;
  select * into r from public.activities where activity_id = a;
  res := res || pg_temp.ok('5c an archive from the SQL Editor keeps the stamp it gives', r.archived_by = 'backup archiver' and r.archived_at = '2020-04-04');

  -- 6. The log: everyone signed in reads it; nobody edits it.
  insert into public.import_changes (batch_id, action) values (b, 'created'), (b, 'corrected');
  res := res || pg_temp.no('6 an action that isn''t on the list is refused', format('insert into public.import_changes (batch_id, action) values (%L, %L)', b, 'other'), 'import_changes_action_check');
  res := res || pg_temp.no('6b even the owner can''t edit an entry', 'update public.import_changes set activities = 1', 'is a log');
  res := res || pg_temp.no('6c even the owner can''t delete an entry', 'delete from public.import_changes', 'is a log');
  res := res || pg_temp.no('6d even the owner can''t empty it', 'truncate public.import_changes', 'is a log');
  set local role authenticated;
  perform set_config('request.jwt.claims', editor_claims, true);
  res := res || pg_temp.no('6e an editor can''t write to it', format('insert into public.import_changes (batch_id, action) values (%L, %L)', b, 'created'), 'permission denied');
  res := res || pg_temp.no('6f an editor can''t change it', 'update public.import_changes set activities = 1', 'permission denied');
  res := res || pg_temp.no('6g an editor can''t delete from it', 'delete from public.import_changes', 'permission denied');
  perform set_config('request.jwt.claims', viewer_claims, true);
  res := res || pg_temp.ok('6h a viewer reads it', (select count(*) = 2 from public.import_changes where batch_id = b));
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) filter (where x like 'PASS%'), count(*) filter (where x is null or x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 038 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(coalesce(x, 'FAIL: a check gave no answer'), E'\n') from unnest(res) as x where x is null or x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE. If 040 is applied, run its REVERSE first. This keeps the new columns and the log
-- with everything in them; only the triggers go back to what they were.
-- ============================================================================
/*
begin;
drop trigger stamp_import_record on public.activities;
drop trigger stamp_import_record on public.import_batches;
drop trigger stamp_import_record on public.import_rows;
drop function public.stamp_import_record();
create trigger stamp_activity_insert before insert on public.activities for each row execute function public.stamp_activity_insert();
create trigger stamp_activity_update before update on public.activities for each row execute function public.stamp_activity_update();
create trigger stamp_archive before update of archived on public.activities for each row execute function public.stamp_archive();
create trigger stamp_archive before update of archived on public.import_batches for each row execute function public.stamp_archive();
create trigger stamp_archive before update of archived on public.import_rows for each row execute function public.stamp_archive();
commit;
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1a: null          expected: one row, null
BEFORE 1b: no rows          expected: no rows
BEFORE 2: activities 7 archived, archived_at, archived_by, created_at, created_by, updated_at, updated_by;
          import_batches 5 archived, archived_at, archived_by, created_at, created_by;
          import_rows 5 archived, archived_at, archived_by, created_at, created_by
          expected: activities 7 (those seven), import_batches 5, import_rows 5 (the same five)
BEFORE 3: no rows          expected: no rows
BEFORE 4: 0          expected: 0
BEFORE 5: activities guard_bulk_delete, require_other_text, stamp_activity_insert, stamp_activity_update,
          stamp_archive; import_batches guard_bulk_delete, require_other_text, stamp_archive;
          import_rows guard_bulk_delete, stamp_archive (10 rows)
          expected: exactly those 10 rows
BEFORE 6: activities 1106, batches 41, import_rows 1571, newest_edit 2026-11-12 06:54:20.398206+00
          expected: activities 1106, batches 41; import_rows and newest_edit: record
Migration: no error. (The editor's generic "destructive operations" warning named no objects;
          the block's only drops are the five stamp_* triggers, so it was confirmed.)
TEST: TEST 038 finished: 25 PASS, 0 FAIL. Everything above was rolled back.          expected: 25 PASS, 0 FAIL
AFTER 1: activities, import_batches, import_rows each 7: archived, archived_at, archived_by, created_at,
          created_by, updated_at, updated_by          expected: all three 7, the same seven names
AFTER 2: activities 1106, batches 41, import_rows 1571, newest_edit 2026-11-12 06:54:20.398206+00
          expected: the same four values as BEFORE 6

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 25 PASS, 0 FAIL; 7 rules broken on purpose, each caught; REVERSE
gives back the same functions, triggers and grants.
*/
