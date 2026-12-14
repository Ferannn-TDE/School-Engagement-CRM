-- 044 — Event end time and notes (EV1)
--
-- Applied to production 2026-12-14. Apply before deploying the app that shows the two fields (see "Order").
--
-- Why: the event form used to ask for an end and for notes, but the events table had no
-- columns for them, so neither was ever saved (audit A09 removed the fields). The client
-- wants both back, saved this time.
--
-- What it adds to public.events, both optional (NULL on every existing event):
--   * end_time: a time on the event's own day. America/Chicago wall time, like
--     events.time. It must be after the start. An event with no date, no start time, or a
--     start of exactly midnight (an all-day event) can't have one.
--   * notes: plain text, up to 2,000 characters.
--
-- Who can do what, unchanged: everyone signed in reads both; only editors and admins
-- change them (the "Editors add" and "Editors change" policies cover every column).
--
-- A scraped event whose start moves to or past its end time (or loses its date or start)
-- loses the end time, instead of making the scraper's save fail: one refused event would
-- undo the scraper's whole run. Today's scraper never updates an existing event (ON CONFLICT
-- DO NOTHING in Scraper/helpers.py), so this is for a later one. In the app the same edit is
-- refused, with a message, so the person decides.
--
-- What it does NOT change: no existing row and no policy. The scraper names the columns it
-- inserts, so it doesn't write these.
--
-- Order: this file FIRST, then the app. The app on main ignores both columns. The new app
-- deployed first still reads and saves events, but saving an end time or notes would say
-- "the database is missing an update this screen needs", and save nothing.
--
-- BEFORE APPLYING (read-only). Paste the outputs into "Checked before applying".
--   -- 1. Neither column exists. Expect no rows.
--   select column_name, data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'events' and column_name in ('end_time', 'notes');
--   -- 2. Dates and starts are stored as this file assumes. Expect date = date,
--   --    time = time without time zone.
--   select column_name, data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'events' and column_name in ('date', 'time') order by 1;
--   -- 3. Only editors write events. Expect "Editors add" (INSERT) and "Editors change"
--   --    (UPDATE), both RESTRICTIVE.
--   select policyname, permissive, cmd from pg_policies
--   where schemaname = 'public' and tablename = 'events' and policyname like 'Editors%' order by 1;
--   -- 4. Nobody is limited to certain columns, which would leave the new ones out. Expect
--   --    no rows.
--   select grantee, privilege_type, column_name from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'events' and grantee = 'authenticated'
--     and not exists (select 1 from information_schema.table_privileges t
--                     where t.table_schema = 'public' and t.table_name = 'events' and t.grantee = 'authenticated'
--                       and t.privilege_type = column_privileges.privilege_type);
--   -- 5. Counts, to compare after.
--   select count(*) as events, count(*) filter (where is_scraped) as scraped, max(updated_at) as newest_change
--   from public.events;

begin;

alter table public.events
  add column end_time time without time zone,
  add column notes text,
  add constraint events_end_time_check check (
    end_time is null
    or (date is not null and "time" is not null and "time" <> time '00:00' and end_time > "time")
  ),
  add constraint events_notes_check check (char_length(notes) <= 2000);

create function public.clear_stale_event_end()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  if coalesce(current_setting('request.jwt.claims', true), '') = '' and new.is_scraped
     and (new.date is null or new."time" is null or new."time" = time '00:00' or new.end_time <= new."time")
     and (new.date, new."time") is distinct from (old.date, old."time") then
    new.end_time := null;
  end if;
  return new;
end;
$fn$;
revoke all on function public.clear_stale_event_end() from public, anon, authenticated;
create trigger clear_stale_event_end before update on public.events
  for each row when (new.end_time is not null) execute function public.clear_stale_event_end();

comment on column public.events.end_time is 'Optional end on the same day, America/Chicago wall time; after "time" (db/044).';
comment on column public.events.notes is 'Optional plain-text notes, up to 2,000 characters (db/044).';

commit;

notify pgrst, 'reload schema';

-- AFTER APPLYING (read-only). Expect check 5's counts and newest_change, unchanged, and 0, 0.
--   select count(*) as events, count(*) filter (where is_scraped) as scraped, max(updated_at) as newest_change,
--          count(end_time) as with_end, count(notes) as with_notes from public.events;


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes two test accounts and test
-- events, works as an editor, a viewer and the scraper, and ends with an exception so
-- EVERYTHING it did is rolled back (the exception is expected). Its message gives the
-- counts and prints any line that isn't a PASS. Expect 22 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  v uuid := gen_random_uuid();
  e uuid := gen_random_uuid();
  ev integer;
  n integer;
  untouched text; after_text text;
  s record; c record;
  res text[] := '{}';
  pass integer; fail integer;
begin
  perform set_config('request.jwt.claims', '', true);
  select md5(coalesce(string_agg(t::text, '|' order by event_id), '')) into untouched from public.events t;
  select count(*) into n from public.events where end_time is not null or notes is not null;
  res := res || format('%s 0 nobody''s event got an end time or notes from this file (or it was set in the app since: %s)', case when n = 0 then 'PASS' else 'FAIL' end, n);
  insert into public.user_roles (user_id, email, role) values
    (e, 'test044-editor@example.invalid', 'editor'), (v, 'test044-viewer@example.invalid', 'viewer');

  -- 1. An editor makes an event with both, and one with neither.
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test044-editor@example.invalid')::text, true);
  set local role authenticated;
  insert into public.events (fair_name, date, "time", end_time, notes, is_scraped)
  values ('TEST 044 event', '2026-11-12', '09:00', '10:30', E'Bring the robot.\nRoom 204', false) returning event_id into ev;
  select * into s from public.events where event_id = ev;
  res := res || format('%s 1 an editor sets both', case when s.end_time = '10:30' and s.notes = E'Bring the robot.\nRoom 204' then 'PASS' else 'FAIL' end);
  insert into public.events (fair_name, date, "time", is_scraped) values ('TEST 044 plain event', '2026-11-12', '09:00', false);
  res := res || 'PASS 1b an event with neither still saves'::text;

  -- 2. What is refused: an end at or before the start, or with no start to be after.
  for c in select * from (values
      ('2 an end before the start',            $q$update public.events set end_time = '08:00' where event_id = $1$q$, 'events_end_time_check'),
      ('2b an end equal to the start',         $q$update public.events set end_time = '09:00' where event_id = $1$q$, 'events_end_time_check'),
      ('2c a start moved past the end',        $q$update public.events set "time" = '11:00' where event_id = $1$q$, 'events_end_time_check'),
      ('2d an end on an all-day event',        $q$update public.events set "time" = '00:00' where event_id = $1$q$, 'events_end_time_check'),
      ('2e an end with no start time',         $q$update public.events set "time" = null where event_id = $1$q$, 'events_end_time_check'),
      ('2f an end with no date',               $q$update public.events set date = null where event_id = $1$q$, 'events_end_time_check'),
      ('3 notes of 2,001 characters',          $q$update public.events set notes = repeat('x', 2001) where event_id = $1$q$, 'events_notes_check')
    ) as x(what, q, rule) loop
    begin
      execute c.q using ev;
      res := res || format('FAIL %s: saved', c.what);
    exception when check_violation then
      res := res || format('%s %s: refused', case when sqlerrm like '%' || c.rule || '%' then 'PASS' else 'FAIL ' || sqlerrm end, c.what);
    end;
  end loop;
  update public.events set notes = repeat('x', 2000) where event_id = ev;
  res := res || 'PASS 3b notes of exactly 2,000 characters save'::text;
  update public.events set "time" = '13:00', end_time = '14:15' where event_id = ev;
  select * into s from public.events where event_id = ev;
  res := res || format('%s 4 start and end moved together save', case when s."time" = '13:00' and s.end_time = '14:15' then 'PASS' else 'FAIL' end);

  -- 5. A viewer reads both and changes neither.
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test044-viewer@example.invalid')::text, true);
  select * into s from public.events where event_id = ev;
  res := res || format('%s 5 a viewer reads both', case when s.end_time = '14:15' and char_length(s.notes) = 2000 then 'PASS' else 'FAIL' end);
  foreach after_text in array array['end_time = ''15:00''', 'notes = ''changed''', 'end_time = null, notes = null'] loop
    begin
      execute format('update public.events set %s where event_id = $1', after_text) using ev;
      get diagnostics n = row_count;
      res := res || format('%s 5b a viewer''s "%s" changes nothing', case when n = 0 then 'PASS' else 'FAIL' end, after_text);
    exception when insufficient_privilege then
      res := res || format('PASS 5b a viewer''s "%s" is refused', after_text);
    end;
  end loop;

  -- 6. Clearing both saves null.
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test044-editor@example.invalid')::text, true);
  update public.events set end_time = null, notes = null where event_id = ev;
  select * into s from public.events where event_id = ev;
  res := res || format('%s 6 cleared fields are null', case when s.end_time is null and s.notes is null then 'PASS' else 'FAIL' end);

  -- 7. The scraper's own insert (no sign-in, its column list), twice.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  for n in 1..2 loop
    insert into public.events (schools_involved, location, time, date, attendance, is_scraped, external_id, fair_name, created_at, updated_at, category)
    values (null, 'TEST 044 gym', '00:00', '2026-11-13', null, true, 'schoolreach:test044', 'TEST 044 scraped', now(), now(), null)
    on conflict do nothing;
  end loop;
  select count(*) into n from public.events where external_id = 'schoolreach:test044' and end_time is null and notes is null;
  res := res || format('%s 7 the scraper''s insert works as before, once', case when n = 1 then 'PASS' else 'FAIL' end);

  -- 7b. A scraped event with an end time whose start the scraper moves.
  update public.events set "time" = '09:00', end_time = '10:30', notes = 'ours' where external_id = 'schoolreach:test044';
  update public.events set "time" = '09:30' where external_id = 'schoolreach:test044';
  select * into s from public.events where external_id = 'schoolreach:test044';
  res := res || format('%s 7b a start the scraper moves to before the end keeps the end', case when s."time" = '09:30' and s.end_time = '10:30' then 'PASS' else 'FAIL' end);
  update public.events set "time" = '11:00' where external_id = 'schoolreach:test044';
  select * into s from public.events where external_id = 'schoolreach:test044';
  res := res || format('%s 7c a start it moves past the end saves, and only the end time goes', case when s."time" = '11:00' and s.end_time is null and s.notes = 'ours' then 'PASS' else 'FAIL' end);
  begin
    update public.events set end_time = '10:00' where external_id = 'schoolreach:test044';
    res := res || 'FAIL 7d an end before the start typed in the SQL Editor was saved'::text;
  exception when check_violation then
    res := res || 'PASS 7d an end before the start is still refused when the start didn''t move'::text;
  end;

  -- 8. No other event was touched.
  select md5(coalesce(string_agg(t::text, '|' order by event_id), '')) into after_text from public.events t
   where fair_name is null or fair_name not like 'TEST 044%';
  res := res || format('%s 8 every other event is as it was', case when after_text = untouched then 'PASS' else 'FAIL' end);

  select count(*) filter (where x like 'PASS%'), count(*) filter (where x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 044 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(x, E'\n') from unnest(res) as x where x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE. Deploy the app from before this change first. It keeps both columns and
-- everything typed in them (nothing is deleted); it only lifts the rules. The older
-- app ignores the columns.
-- ============================================================================
/*
begin;
drop trigger clear_stale_event_end on public.events;
drop function public.clear_stale_event_end();
alter table public.events drop constraint events_end_time_check, drop constraint events_notes_check;
commit;

notify pgrst, 'reload schema';

-- To put the rules back later:
-- alter table public.events
--   add constraint events_end_time_check check (end_time is null or (date is not null and "time" is not null and "time" <> time '00:00' and end_time > "time")),
--   add constraint events_notes_check check (char_length(notes) <= 2000);
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: no rows          expected: no rows
BEFORE 2: date date; time time without time zone          expected: the same
BEFORE 3: Editors add RESTRICTIVE INSERT; Editors change RESTRICTIVE UPDATE          expected: the same
BEFORE 4: no rows          expected: no rows
BEFORE 5: events 266, scraped 260, newest_change 2026-12-14 06:35:27.585476+00          expected: record
Migration: no error. (No warning shown.)
TEST: TEST 044 finished: 22 PASS, 0 FAIL. Everything above was rolled back.          expected: 22 PASS, 0 FAIL
AFTER 1: events 266, scraped 260, newest_change 2026-12-14 06:35:27.585476+00, with_end 0, with_notes 0
          expected: BEFORE 5's three values unchanged, with_end 0, with_notes 0

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 22 PASS, 0 FAIL.
*/
