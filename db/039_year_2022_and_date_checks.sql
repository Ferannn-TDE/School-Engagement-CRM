-- 039 — The year-0022 import is 2022, and no date before 2000 again (D1)
--
-- Applied to production 2026-12-14. Needs 038 (the stamps and the log).
--
-- Why: one import (176 rows, 93 live activities) was saved with its date as 0022-08-15:
-- "22" typed for the year. Dr. Gordon confirmed it is August 15, 2022.
--
-- What it does:
--   * Sets that import's date, and the date of every activity in it, archived ones
--     included, to 2022-08-15, stamped with your CRM account, and logs it as 'corrected',
--     which the app shows but can't undo. It checks first that everything is as expected,
--     compares every other record before and after, and stops with nothing changed if
--     anything is off.
--   * Activities and imports: a check refuses any date before 2000-01-01.
--   * Events: a trigger, not a check, because the scraper writes a whole run in one
--     transaction with no handling per row (DatabaseWriter.write in Scraper/database.py):
--     one refused event would lose the entire run. So
--       - the app, and anyone adding an event by hand, is refused, as with a check;
--       - a scraped event with no sign-in is saved without the bad date (a new one has no
--         date; an existing one keeps the date it had), and what was skipped is written to
--         scraper_skipped_dates, which editors can read.
--
-- BEFORE APPLYING (read-only). Paste the outputs into "Checked before applying".
--   -- 1. The import. Expect 0022-08-15, row_count 176, not archived.
--   select batch_id, file_name, activity_type, activity_date, row_count, event_id, archived, created_by
--   from public.import_batches where batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7';
--   -- 2. Its activities by date and state. Expect 93 live on 0022-08-15, and any archived
--   --    ones on that date too. Stop if any other date appears.
--   select date, archived, count(*), sum(attendee_count) as visitors from public.activities
--   where import_batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7' group by 1, 2 order by 1, 2;
--   -- 3. Everything else before 2000. Expect no rows. Stop if there are any.
--   select 'activity' as what, activity_id::text as id, date, archived from public.activities
--   where date < date '2000-01-01' and import_batch_id is distinct from '8a2048d3-5a93-4f18-b3c9-90a26a4861d7'
--   union all select 'import', batch_id::text, activity_date, archived from public.import_batches
--   where activity_date < date '2000-01-01' and batch_id <> '8a2048d3-5a93-4f18-b3c9-90a26a4861d7'
--   union all select 'event', event_id::text, date, archived from public.events where date < date '2000-01-01';
--   -- 4. Was the same list already imported as August 2022? Expect no rows. Stop if there are any.
--   select batch_id, file_name, activity_date, archived from public.import_batches
--   where batch_id <> '8a2048d3-5a93-4f18-b3c9-90a26a4861d7' and (activity_date = date '2022-08-15'
--     or file_hash = (select file_hash from public.import_batches where batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7'));
--   -- 5. Triggers on events. Expect guard_bulk_delete, require_other_text and stamp_archive.
--   select tgname from pg_trigger where not tgisinternal and tgrelid = 'public.events'::regclass order by 1;

begin;

-- Put your CRM sign-in email here: the correction is stamped with it. It must belong to an
-- editor or admin, or nothing is changed. (Don't save it in the repository.)
select set_config('crm.actor', 'YOUR-CRM-EMAIL', true);

do $fix$
declare
  b constant uuid := '8a2048d3-5a93-4f18-b3c9-90a26a4861d7';
  actor text := lower(current_setting('crm.actor'));
  actor_id uuid;
  before_other text;
  after_other text;
  n_all integer;
  n integer;
begin
  select user_id into actor_id from public.user_roles
   where lower(email) = actor and role in ('admin', 'editor') and not archived;
  if actor_id is null then
    raise exception 'Set crm.actor to the CRM email of an editor or admin (got %)', actor;
  end if;
  lock table public.activities, public.import_batches, public.import_rows, public.events in share row exclusive mode;

  perform 1 from public.import_batches where batch_id = b and activity_date = date '0022-08-15' and row_count = 176 and not archived;
  if not found then raise exception 'The import is not as expected (0022-08-15, 176 rows, live)'; end if;
  select count(*) filter (where not archived), count(*) into n, n_all from public.activities where import_batch_id = b;
  if n <> 93 then raise exception 'Expected 93 live activities, found %', n; end if;
  select count(*) into n from public.activities where import_batch_id = b and date <> date '0022-08-15';
  if n > 0 then raise exception '% of the import''s activities have another date', n; end if;
  select (select count(*) from public.activities where date < date '2000-01-01' and import_batch_id is distinct from b)
       + (select count(*) from public.import_batches where activity_date < date '2000-01-01' and batch_id <> b)
       + (select count(*) from public.events where date < date '2000-01-01') into n;
  if n > 0 then raise exception '% other records are dated before 2000', n; end if;

  select md5(coalesce((select string_agg(md5(a::text), '' order by a.activity_id) from public.activities a where a.import_batch_id is distinct from b), '')
          || coalesce((select string_agg(md5(i::text), '' order by i.batch_id) from public.import_batches i where i.batch_id <> b), '')
          || coalesce((select string_agg(md5(r::text), '' order by r.row_id) from public.import_rows r), '')
          || coalesce((select string_agg(md5(x::text), '' order by x.event_id) from public.events x), '')) into before_other;

  perform set_config('request.jwt.claims', json_build_object('sub', actor_id, 'email', actor)::text, true);
  update public.import_batches set activity_date = date '2022-08-15' where batch_id = b;
  update public.activities set date = date '2022-08-15' where import_batch_id = b;
  get diagnostics n = row_count;
  if n <> n_all then raise exception 'Changed % activities, expected %', n, n_all; end if;
  insert into public.import_changes (batch_id, action, old_values, new_values, activities)
  values (b, 'corrected', '{"activity_date": "0022-08-15"}', '{"activity_date": "2022-08-15"}', n);
  perform set_config('request.jwt.claims', '', true);

  select md5(coalesce((select string_agg(md5(a::text), '' order by a.activity_id) from public.activities a where a.import_batch_id is distinct from b), '')
          || coalesce((select string_agg(md5(i::text), '' order by i.batch_id) from public.import_batches i where i.batch_id <> b), '')
          || coalesce((select string_agg(md5(r::text), '' order by r.row_id) from public.import_rows r), '')
          || coalesce((select string_agg(md5(x::text), '' order by x.event_id) from public.events x), '')) into after_other;
  if after_other is distinct from before_other then raise exception 'Something outside the import changed'; end if;
  select count(*) into n from public.activities
   where import_batch_id = b and not archived and date = date '2022-08-15' and updated_by = actor;
  if n <> 93 then raise exception 'Read back % corrected live activities, expected 93', n; end if;
end
$fix$;

alter table public.activities add constraint activities_date_from_2000 check (date >= date '2000-01-01');
alter table public.import_batches add constraint import_batches_date_from_2000 check (activity_date >= date '2000-01-01');

-- Dates a scraper run gave that were skipped, once each.
create table public.scraper_skipped_dates (
  skip_id       bigint generated always as identity primary key,
  external_id   text not null default '',
  event_name    text,
  skipped_date  date not null,
  kept_date     date,
  skipped_at    timestamptz not null default now(),
  unique (external_id, skipped_date)
);
alter table public.scraper_skipped_dates enable row level security;
create policy "Editors read" on public.scraper_skipped_dates for select to authenticated using (public.can_edit());
revoke all on public.scraper_skipped_dates from public, anon, authenticated;
grant select on public.scraper_skipped_dates to authenticated;

create function public.check_event_date()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  kept date := case when tg_op = 'UPDATE' and old.date >= date '2000-01-01' then old.date end;
begin
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' or not coalesce(new.is_scraped, false) then
    raise exception 'An event''s date must be 2000-01-01 or later (events_date_from_2000)' using errcode = 'check_violation';
  end if;
  insert into public.scraper_skipped_dates (external_id, event_name, skipped_date, kept_date)
  values (coalesce(new.external_id, ''), new.fair_name, new.date, kept)
  on conflict (external_id, skipped_date) do nothing;
  new.date := kept;
  return new;
end;
$fn$;
revoke all on function public.check_event_date() from public, anon, authenticated;
create trigger check_event_date before insert or update on public.events
  for each row when (new.date < date '2000-01-01') execute function public.check_event_date();

commit;

notify pgrst, 'reload schema';

-- AFTER APPLYING (read-only). Expect 2022-08-15 twice, 93 live, and the archived count from
-- BEFORE check 2; then check 3 with no rows.
--   select b.activity_date, a.date, a.archived, count(*) from public.import_batches b
--   join public.activities a on a.import_batch_id = b.batch_id
--   where b.batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7' group by 1, 2, 3;


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes test accounts, activities and
-- events, and ends with an exception so EVERYTHING it did is rolled back (the exception is
-- expected). Its message gives the counts and prints any line that isn't a PASS.
-- Expect 18 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  e uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  editor_claims text; viewer_claims text;
  res text[] := '{}'; pass integer; fail integer;
  b constant uuid := '8a2048d3-5a93-4f18-b3c9-90a26a4861d7';
  k text; ev integer; r record;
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
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test039-editor@example.invalid')::text;
  viewer_claims := json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test039-viewer@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values
    (e, 'test039-editor@example.invalid', 'editor'), (v, 'test039-viewer@example.invalid', 'viewer');
  select min(facility_key) into k from public.schools where not archived;

  -- 1. The correction.
  res := res || pg_temp.ok('1 the import is dated 2022-08-15', (select activity_date = '2022-08-15' from public.import_batches where batch_id = b));
  res := res || pg_temp.ok('1b so is every activity in it, 93 of them live', (select count(*) filter (where not archived) = 93 and bool_and(date = '2022-08-15')
    from public.activities where import_batch_id = b));
  res := res || pg_temp.ok('1c every one is stamped with the same person', (select count(distinct updated_by) = 1 and bool_and(updated_by like '%@%') from public.activities where import_batch_id = b));
  res := res || pg_temp.ok('1d logged once, as corrected, with the old and the new date', (select count(*) = 1 and min(old_values ->> 'activity_date') = '0022-08-15'
    and min(new_values ->> 'activity_date') = '2022-08-15' and min(activities) = (select count(*) from public.activities where import_batch_id = b)
    from public.import_changes where batch_id = b and action = 'corrected'));
  res := res || pg_temp.ok('1e nothing is dated before 2000', not exists (select 1 from public.activities where date < '2000-01-01')
    and not exists (select 1 from public.import_batches where activity_date < '2000-01-01') and not exists (select 1 from public.events where date < '2000-01-01'));

  -- 2. The app is refused 1999 everywhere, and allowed 2000-01-01.
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  res := res || pg_temp.no('2 an activity in 1999', format('insert into public.activities (school_id, activity_type, date) values (%L, ''visit'', ''1999-12-31'')', k), 'activities_date_from_2000');
  res := res || pg_temp.no('2b an event in 1999', 'insert into public.events (fair_name, date, is_scraped) values (''TEST 039'', ''1999-12-31'', false)', 'events_date_from_2000');
  res := res || pg_temp.no('2c an event in 1999 the app calls scraped', 'insert into public.events (fair_name, date, is_scraped) values (''TEST 039'', ''1999-12-31'', true)', 'events_date_from_2000');
  insert into public.events (fair_name, date, is_scraped) values ('TEST 039', '2000-01-01', false) returning event_id into ev;
  res := res || pg_temp.no('2d an event moved to 1999', format('update public.events set date = ''1999-12-31'' where event_id = %s', ev), 'events_date_from_2000');
  insert into public.activities (school_id, activity_type, date) values (k, 'visit', '2000-01-01');
  res := res || 'PASS 2e 2000-01-01 itself is allowed'::text;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  res := res || pg_temp.no('2f an import in 1999', format('insert into public.import_batches (file_name, file_hash, row_count, activity_type, activity_date) values (''x'', %L, 1, ''visit'', ''1999-12-31'')',
    md5('test039') || md5('test039')), 'import_batches_date_from_2000');
  res := res || pg_temp.no('2g an event in 1999 added by hand in the SQL Editor', 'insert into public.events (fair_name, date) values (''TEST 039'', ''1999-12-31'')', 'events_date_from_2000');

  -- 3. The scraper: its own insert, with one bad date among good ones. Nothing is refused.
  insert into public.events (schools_involved, location, time, date, attendance, is_scraped, external_id, fair_name, created_at, updated_at, category) values
    (null, 'TEST 039 gym', '09:00', '2026-11-13', null, true, 'schoolreach:test039-a', 'TEST 039 good', now(), now(), null),
    (null, 'TEST 039 gym', '09:00', '0026-11-13', null, true, 'schoolreach:test039-b', 'TEST 039 bad', now(), now(), null),
    (null, 'TEST 039 gym', '09:00', '2026-11-14', null, true, 'schoolreach:test039-c', 'TEST 039 good 2', now(), now(), null)
  on conflict do nothing;
  res := res || pg_temp.ok('3 the rest of the run is saved', (select count(*) = 2 from public.events where external_id in ('schoolreach:test039-a', 'schoolreach:test039-c') and date >= '2026-01-01'));
  res := res || pg_temp.ok('3b the event with the bad date is saved without it', (select date is null from public.events where external_id = 'schoolreach:test039-b'));
  res := res || pg_temp.ok('3c the skipped date is logged', (select count(*) = 1 and min(skipped_date) = '0026-11-13' and min(event_name) = 'TEST 039 bad'
    from public.scraper_skipped_dates where external_id = 'schoolreach:test039-b'));
  update public.events set date = '0026-12-01' where external_id = 'schoolreach:test039-a';
  res := res || pg_temp.ok('3d a scraped change to a bad date keeps the good one', (select date = '2026-11-13' from public.events where external_id = 'schoolreach:test039-a'));

  -- 4. Who reads the skipped dates.
  set local role authenticated;
  perform set_config('request.jwt.claims', editor_claims, true);
  res := res || pg_temp.ok('4 an editor reads the skipped dates', (select count(*) >= 2 from public.scraper_skipped_dates));
  perform set_config('request.jwt.claims', viewer_claims, true);
  res := res || pg_temp.ok('4b a viewer doesn''t', (select count(*) = 0 from public.scraper_skipped_dates));
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) filter (where x like 'PASS%'), count(*) filter (where x is null or x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 039 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(coalesce(x, 'FAIL: a check gave no answer'), E'\n') from unnest(res) as x where x is null or x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE. The first part lifts the date rules and keeps the list of skipped dates. The
-- second puts the year back to 0022: run it only if the client changes the decision.
-- ============================================================================
/*
begin;
alter table public.activities drop constraint activities_date_from_2000;
alter table public.import_batches drop constraint import_batches_date_from_2000;
drop trigger check_event_date on public.events;
drop function public.check_event_date();
commit;

begin;
update public.import_batches set activity_date = date '0022-08-15' where batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7';
update public.activities set date = date '0022-08-15' where import_batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7';
insert into public.import_changes (batch_id, action, old_values, new_values)
values ('8a2048d3-5a93-4f18-b3c9-90a26a4861d7', 'corrected', '{"activity_date": "2022-08-15"}', '{"activity_date": "0022-08-15"}');
commit;
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: batch 8a2048d3-5a93-4f18-b3c9-90a26a4861d7, Book16.xlsx, event_participation, 0022-08-15,
          row_count 176, event_id null, archived false, created_by a CRM email (not written here)
          expected: that batch, 0022-08-15, 176, false; the other columns: record
BEFORE 2: 0022-08-15, archived false, count 93, visitors 162 (no archived row)
          expected: 0022-08-15, false, 93; possibly an archived row; visitors: record
BEFORE 3: no rows          expected: no rows
BEFORE 4: no rows          expected: no rows
BEFORE 5: guard_bulk_delete, require_other_text, stamp_archive          expected: exactly those three
Migration: no error. (Actor line filled in the editor copy only; no warning shown.)
TEST: TEST 039 finished: 18 PASS, 0 FAIL. Everything above was rolled back.          expected: 18 PASS, 0 FAIL
AFTER 1: 2022-08-15, 2022-08-15, false, 93 (one row)
          expected: 2022-08-15, 2022-08-15, false, 93, and no archived row since BEFORE 2 had none; nothing on 0022
AFTER 2: no rows          expected: no rows

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 18 PASS, 0 FAIL; 5 rules broken on purpose, each caught.
The scraper's own DatabaseWriter.write with one event in the year 0026 among three: with a
plain check the whole run was lost; with this file the run saved, that event has no date,
and the date is in scraper_skipped_dates.
*/
