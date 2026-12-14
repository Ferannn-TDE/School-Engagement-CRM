-- 043 — Answering one website update changes that field only (audit C03)
--
-- Applied to production 2026-12-14. Apply before deploying the app that calls it (see "Order").
--
-- Why: "The website now says X — keep yours or use this?" (db/012) was saved by the
-- browser, which read the record's whole lock list and whole pending_scraped, changed one
-- entry and wrote both back. Anything saved to the same record in between was undone: two
-- answers given close together kept only the second, and a lock a colleague had just added
-- disappeared, so the next scraper run could overwrite their edit.
--
-- The rule after this file: the app sends one answer, resolve_website_update(table, id,
-- column, 'use' or 'keep', the value the person saw), and the database changes one field
-- while it holds the record:
--   * keep: that field's pending entry is marked dismissed, with who and when from the
--     sign-in, not from the browser. The value and the lock stay.
--   * use: that field gets the website's value, its pending entry goes and its lock goes.
--     No other lock and no other pending entry is touched. For a contact's school, their
--     link in contacts moves to the new school too, as the contact form does.
--   * which fields: the ones the db/012 lock trigger on that table protects, read from the
--     trigger's own arguments each time, so the two can't drift apart.
--   * refused, with nothing changed: a viewer, a field that isn't waiting any more, a value
--     that has changed since the page was opened, an archived record, an unknown field.
--
-- What it does NOT change: no existing row, no table, no policy, and not the db/012 lock
-- trigger. It runs as the signed-in person, so RLS and the role checks still apply.
--
-- Order: this file FIRST, then the app. The app on main doesn't call it, so it keeps
-- working as before in between. The new app deployed first would show "the database is
-- missing an update this screen needs" on Keep yours / Use this; nothing would be saved.
--
-- BEFORE APPLYING (read-only). Paste the outputs into "Checked before applying".
--   -- 1. Not there yet. Expect no rows.
--   select oid::regprocedure from pg_proc where proname = 'resolve_website_update';
--   -- 2. The db/012 lock trigger is on both tables. Expect 2 rows: schools and staff.
--   select tgrelid::regclass, tgname from pg_trigger where tgname = 'protect_manual_edits' order by 1::text;
--   -- 3. The fields each lock trigger protects: these are the ones that can be answered.
--   --    Expect 16 for schools and 7 for staff (db/006).
--   select t.tgrelid::regclass as on_table, count(*), string_agg(c.col, ', ' order by c.col)
--   from pg_trigger t, unnest(string_to_array(encode(t.tgargs, 'escape'), '\000')) as c(col)
--   where t.tgname = 'protect_manual_edits' and c.col <> '' group by 1 order by 1::text;
--   -- 4. contacts has one link per school and contact. Expect a unique or primary key
--   --    on exactly (school_id, staff_id).
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--   where conrelid = 'public.contacts'::regclass and contype in ('p', 'u');
--   -- 5. The lock trigger is the one this was tested against. Expect
--   --    56ba06597b96e0b0ea46b76ff2d12312 (comments and spaces are left out of it). If not, stop.
--   select md5(regexp_replace(regexp_replace(prosrc, '--[^\n]*', '', 'g'), '\s+', '', 'g')) from pg_proc
--   where oid = 'public.protect_manual_edits()'::regprocedure;
--   -- 6. Questions waiting now, to compare after (applying changes none of them).
--   select 'schools' as t, count(*) from public.schools where pending_scraped <> '{}'
--   union all select 'staff', count(*) from public.staff where pending_scraped <> '{}';

begin;

create function public.resolve_website_update(p_table text, p_id text, p_column text, p_choice text, p_expected jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_key text := case p_table when 'schools' then 'facility_key' when 'staff' then 'staff_id' end;
  v_row jsonb;
  v_pending jsonb;
begin
  if not public.can_edit() then
    raise exception 'Only editors and admins can answer a website update' using errcode = '42501';
  end if;
  -- The fields are the ones this table's own lock trigger protects (its arguments).
  if v_key is null or p_choice is null or p_choice not in ('use', 'keep') or p_column is null or not exists (
       select 1 from pg_catalog.pg_trigger g, unnest(string_to_array(encode(g.tgargs, 'escape'), '\000')) as f(col)
        where g.tgrelid = format('public.%I', p_table)::regclass and g.tgname = 'protect_manual_edits' and f.col <> '' and f.col = p_column) then
    raise exception 'Unknown field or answer';
  end if;

  -- The row stays locked until this saves, so two answers can't overwrite each other.
  execute format('select to_jsonb(t) from public.%I t where t.%I::text = $1 and not t.archived for update', p_table, v_key)
    into v_row using p_id;
  if v_row is null then raise exception 'That record is archived or no longer exists'; end if;
  v_pending := v_row -> 'pending_scraped' -> p_column;
  if v_pending is null then raise exception 'That website update was already answered. Reload the page.'; end if;
  -- A blank website value arrives as an SQL null, and is a JSON null in the entry.
  if coalesce(v_pending -> 'value', 'null') is distinct from coalesce(p_expected, 'null') then
    raise exception 'The website has changed again since you opened this page. Reload to see the new value.';
  end if;

  if p_choice = 'keep' then
    execute format('update public.%I t set pending_scraped = jsonb_set(t.pending_scraped, array[$2], $3) where t.%I::text = $1 returning to_jsonb(t)', p_table, v_key)
      into v_row using p_id, p_column,
        v_pending || jsonb_build_object('dismissed', true, 'dismissed_at', now(), 'dismissed_by', auth.jwt() ->> 'email');
  else
    execute format('update public.%1$I t set %2$I = (jsonb_populate_record(null::public.%1$I, jsonb_build_object($2, $3))).%2$I,
                      pending_scraped = t.pending_scraped - $2, manual_fields = array_remove(t.manual_fields, $2)
                    where t.%3$I::text = $1 returning to_jsonb(t)', p_table, p_column, v_key)
      into v_row using p_id, p_column, v_pending -> 'value';
    -- Accepting a new school moves the contact's school link with it.
    if p_table = 'staff' and p_column = 'school_worked_at' then
      update public.contacts set archived = true
       where staff_id = p_id::integer and not archived and school_id is distinct from (v_row ->> 'school_worked_at');
      insert into public.contacts (school_id, staff_id)
      select v_row ->> 'school_worked_at', p_id::integer where v_row ->> 'school_worked_at' is not null
      on conflict (school_id, staff_id) do update set archived = false;
    end if;
  end if;
  return v_row;
end;
$fn$;
revoke all on function public.resolve_website_update(text, text, text, text, jsonb) from public, anon;
grant execute on function public.resolve_website_update(text, text, text, text, jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes two test accounts, two schools
-- and a contact, answers website updates as an editor and as a viewer, and ends with an
-- exception so EVERYTHING it did is rolled back (the exception is expected). Its message
-- gives the counts and prints any line that isn't a PASS. Expect 25 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  v uuid := gen_random_uuid();
  e uuid := gen_random_uuid();
  sid text := 'TEST043-' || replace(gen_random_uuid()::text, '-', '');
  sid2 text := 'TEST043-' || replace(gen_random_uuid()::text, '-', '');
  stid integer;
  editor_claims text; viewer_claims text;
  s record; before_row jsonb; after_row jsonb; got jsonb;
  res text[] := '{}'; refused text[] := '{}';
  pass integer; fail integer;
  wait jsonb := '{"phone":   {"value": "618-555-0199", "seen_at": "2026-12-01T00:00:00Z"},
                  "address": {"value": "2 New Street", "seen_at": "2026-12-01T00:00:00Z"},
                  "notes":   {"value": null,           "seen_at": "2026-12-01T00:00:00Z"}}';
begin
  perform set_config('request.jwt.claims', '', true);
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test043-editor@example.invalid')::text;
  viewer_claims := json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test043-viewer@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values
    (e, 'test043-editor@example.invalid', 'editor'), (v, 'test043-viewer@example.invalid', 'viewer');
  -- Three questions waiting and a fourth lock (city) with nothing waiting.
  insert into public.schools (facility_key, name, state_code, phone, address, city, notes, manual_fields, pending_scraped) values
    (sid, 'TEST 043 school', (select min(state_code) from public.state), '618-555-0100', '1 Old Street', 'Testville', 'ours',
     array['phone', 'address', 'notes', 'city'], wait),
    (sid2, 'TEST 043 second school', (select min(state_code) from public.state), null, null, null, null, '{}', '{}');
  insert into public.staff (name, email, school_worked_at, manual_fields, pending_scraped)
  values ('TEST 043 contact', 'test043-contact@example.invalid', sid, array['school_worked_at', 'phone'],
          jsonb_build_object('school_worked_at', jsonb_build_object('value', sid2, 'seen_at', now()),
                             'phone', jsonb_build_object('value', '618-555-0111', 'seen_at', now())))
  returning staff_id into stid;
  insert into public.contacts (school_id, staff_id) values (sid, stid);

  res := res || format('%s 0 the lock trigger is the one this was tested against', (select case when
    md5(regexp_replace(regexp_replace(prosrc, '--[^\n]*', '', 'g'), '\s+', '', 'g')) = '56ba06597b96e0b0ea46b76ff2d12312' then 'PASS' else 'FAIL' end
    from pg_catalog.pg_proc where oid = 'public.protect_manual_edits()'::regprocedure));
  res := res || format('%s 0b and it is on, on both tables', (select case when count(*) = 2 and bool_and(tgenabled in ('O', 'A')) then 'PASS' else 'FAIL' end
    from pg_catalog.pg_trigger where tgname = 'protect_manual_edits' and tgrelid in ('public.schools'::regclass, 'public.staff'::regclass)));

  set local role authenticated;

  -- 1. A viewer is refused and changes nothing.
  perform set_config('request.jwt.claims', viewer_claims, true);
  select to_jsonb(t) into before_row from public.schools t where facility_key = sid;
  begin
    perform public.resolve_website_update('schools', sid, 'phone', 'use', '"618-555-0199"');
    res := res || 'FAIL 1 a viewer could answer'::text;
  exception when insufficient_privilege then
    -- The function's own refusal, not only the table policy behind it.
    res := res || format('%s 1 a viewer is refused', case when sqlerrm like 'Only editors and admins%' then 'PASS' else 'FAIL ' || sqlerrm end);
  end;
  select to_jsonb(t) into after_row from public.schools t where facility_key = sid;
  res := res || format('%s 1b the viewer changed nothing', case when before_row = after_row then 'PASS' else 'FAIL' end);

  -- 2. Keep yours: only that entry is marked; value, locks and the other entries stay.
  perform set_config('request.jwt.claims', editor_claims, true);
  select to_jsonb(t) into before_row from public.schools t where facility_key = sid;
  got := public.resolve_website_update('schools', sid, 'phone', 'keep', '"618-555-0199"');
  select * into s from public.schools where facility_key = sid;
  res := res || format('%s 2e keep: no field and no lock changed, only the list of questions',
    case when to_jsonb(s) - 'pending_scraped' = before_row - 'pending_scraped' then 'PASS' else 'FAIL' end);
  res := res || format('%s 2 keep: the phone stays and stays locked', case when s.phone = '618-555-0100' and 'phone' = any (s.manual_fields) then 'PASS' else 'FAIL' end);
  res := res || format('%s 2b keep: marked dismissed, by the signed-in person',
    case when s.pending_scraped #>> '{phone,dismissed}' = 'true' and s.pending_scraped #>> '{phone,dismissed_by}' = 'test043-editor@example.invalid'
      and s.pending_scraped #>> '{phone,dismissed_at}' is not null then 'PASS' else 'FAIL' end);
  res := res || format('%s 2c keep: the other entries and all four locks are as they were',
    case when s.pending_scraped - 'phone' = wait - 'phone' and s.manual_fields @> array['phone', 'address', 'notes', 'city'] and cardinality(s.manual_fields) = 4 then 'PASS' else 'FAIL' end);
  res := res || format('%s 2d the saved row comes back', case when got = to_jsonb(s) then 'PASS' else 'FAIL' end);

  -- 3. A colleague locks another field after this page was opened; then "use this".
  update public.schools set grade_range = '9-12' where facility_key = sid;
  select to_jsonb(t) into before_row from public.schools t where facility_key = sid;
  perform public.resolve_website_update('schools', sid, 'address', 'use', '"2 New Street"');
  select * into s from public.schools where facility_key = sid;
  res := res || format('%s 3e use: the only differences are the address, its lock, its question and the edit stamp',
    case when to_jsonb(s) - array['address', 'manual_fields', 'pending_scraped', 'updated_at', 'updated_by'] = before_row - array['address', 'manual_fields', 'pending_scraped', 'updated_at', 'updated_by']
      and to_jsonb(s.manual_fields) = (before_row -> 'manual_fields') - 'address' and s.pending_scraped = (before_row -> 'pending_scraped') - 'address' then 'PASS' else 'FAIL' end);
  res := res || format('%s 3 use: the address is the website''s, unlocked, and its entry is gone',
    case when s.address = '2 New Street' and not ('address' = any (s.manual_fields)) and not (s.pending_scraped ? 'address') then 'PASS' else 'FAIL' end);
  res := res || format('%s 3b use: every other lock stays, the colleague''s too',
    case when s.manual_fields @> array['phone', 'notes', 'city', 'grade_range'] and cardinality(s.manual_fields) = 4 then 'PASS' else 'FAIL ' || s.manual_fields::text end);
  res := res || format('%s 3c use: the other entries stay, the phone answer too',
    case when s.pending_scraped ? 'notes' and s.pending_scraped #>> '{phone,dismissed}' = 'true' then 'PASS' else 'FAIL' end);
  res := res || format('%s 3d use: no other value changed',
    case when s.phone = '618-555-0100' and s.city = 'Testville' and s.notes = 'ours' and s.grade_range = '9-12' then 'PASS' else 'FAIL' end);

  -- 4. A website value that is blank. The app sends null.
  perform public.resolve_website_update('schools', sid, 'notes', 'use', null);
  select * into s from public.schools where facility_key = sid;
  res := res || format('%s 4 use: a blank website value clears the field', case when s.notes is null and not ('notes' = any (s.manual_fields)) then 'PASS' else 'FAIL' end);

  -- 5. Refusals.
  begin
    perform public.resolve_website_update('schools', sid, 'address', 'keep', '"2 New Street"');
    res := res || 'FAIL 5 an answered question could be answered again'::text;
  exception when raise_exception then
    res := res || format('%s 5 an answered question is refused', case when sqlerrm like '%already answered%' then 'PASS' else 'FAIL ' || sqlerrm end);
  end;
  begin
    perform public.resolve_website_update('schools', sid, 'phone', 'use', '"618-555-0000"');
    res := res || 'FAIL 5b a value nobody saw was applied'::text;
  exception when raise_exception then
    res := res || format('%s 5b a value that changed since is refused', case when sqlerrm like '%changed again%' then 'PASS' else 'FAIL ' || sqlerrm end);
  end;
  begin
    perform public.resolve_website_update('schools', sid, 'archived', 'use', 'true');
    res := res || 'FAIL 5c a field outside the list was accepted'::text;
  exception when raise_exception then
    res := res || format('%s 5c a field outside the list is refused', case when sqlerrm like 'Unknown field%' then 'PASS' else 'FAIL ' || sqlerrm end);
  end;
  begin
    perform public.resolve_website_update('user_roles', e::text, 'role', 'use', '"admin"');
    res := res || 'FAIL 5d another table was accepted'::text;
  exception when raise_exception then
    res := res || format('%s 5d another table is refused', case when sqlerrm like 'Unknown field%' then 'PASS' else 'FAIL ' || sqlerrm end);
  end;

  -- 6. A contact's school: the link moves with it, and the contact's other entry stays.
  perform public.resolve_website_update('staff', stid::text, 'school_worked_at', 'use', to_jsonb(sid2));
  select * into s from public.staff where staff_id = stid;
  res := res || format('%s 6 use: the contact''s school changed, its other question stays',
    case when s.school_worked_at = sid2 and s.manual_fields = array['phone'] and s.pending_scraped ? 'phone' and not s.pending_scraped ? 'school_worked_at' then 'PASS' else 'FAIL' end);
  res := res || format('%s 6b the link moved: the new one live, the old one archived, not deleted',
    case when (select count(*) from public.contacts where staff_id = stid and school_id = sid2 and not archived) = 1
      and (select count(*) from public.contacts where staff_id = stid and school_id = sid and archived) = 1 then 'PASS' else 'FAIL' end);

  -- 6c. After "use", the trigger really treats the field as unlocked: the scraper may change it,
  --     and a field still locked stays as the person left it.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.schools set address = '3 Scraped Street', city = 'Scrapedville' where facility_key = sid;
  select * into s from public.schools where facility_key = sid;
  res := res || format('%s 6c the scraper can now change the unlocked field, and not a locked one',
    case when s.address = '3 Scraped Street' and s.city = 'Testville' and s.pending_scraped ? 'city' then 'PASS' else 'FAIL' end);
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;

  -- 6d. Every field the two triggers protect can be answered, and no other one.
  for s in select t.tgrelid::regclass::text as tab, f.col from pg_catalog.pg_trigger t, unnest(string_to_array(encode(t.tgargs, 'escape'), '\000')) as f(col)
            where t.tgname = 'protect_manual_edits' and f.col <> '' loop
    begin
      perform public.resolve_website_update(replace(s.tab, 'public.', ''), case when s.tab like '%staff' then stid::text else sid2 end, s.col, 'keep', '"nothing is waiting"');
      refused := refused || (s.tab || '.' || s.col);
    exception when raise_exception then
      if sqlerrm like 'Unknown field%' then refused := refused || (s.tab || '.' || s.col); end if;
    end;
  end loop;
  res := res || format('%s 6d every field the triggers protect can be answered%s', case when refused = '{}' then 'PASS' else 'FAIL' end, case when refused <> '{}' then ': not ' || refused::text end);

  -- 7. An archived record.
  update public.schools set archived = true where facility_key = sid;
  begin
    perform public.resolve_website_update('schools', sid, 'phone', 'use', '"618-555-0199"');
    res := res || 'FAIL 7 an archived record was changed'::text;
  exception when raise_exception then
    res := res || format('%s 7 an archived record is refused', case when sqlerrm like '%archived%' then 'PASS' else 'FAIL ' || sqlerrm end);
  end;

  reset role;
  res := res || format('%s 8 signed-out visitors can''t call it',
    case when has_function_privilege('anon', 'public.resolve_website_update(text,text,text,text,jsonb)', 'execute') then 'FAIL' else 'PASS' end);

  select count(*) filter (where x like 'PASS%'), count(*) filter (where x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 043 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(x, E'\n') from unnest(res) as x where x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE. Deploy the app from before this change first: the new one calls the function.
-- Answers already given stay; nothing is deleted from any table.
-- ============================================================================
/*
begin;
drop function public.resolve_website_update(text, text, text, text, jsonb);
commit;

notify pgrst, 'reload schema';
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: no rows          expected: no rows
BEFORE 2: schools protect_manual_edits; staff protect_manual_edits          expected: exactly those two
BEFORE 3: schools 16 address, admin, city, county_name, enrollment, grade_range, grades_served, is_active,
          name, notes, phone, priority_tier, state_code, type_of_school, website, zipcode;
          staff 7 email, is_active, job_name, name, notes, phone, school_worked_at
          expected: schools 16, staff 7; the field lists: record
BEFORE 4: contacts_pkey PRIMARY KEY (school_id, staff_id)          expected: a primary or unique key on exactly (school_id, staff_id)
BEFORE 5: 56ba06597b96e0b0ea46b76ff2d12312          expected: 56ba06597b96e0b0ea46b76ff2d12312
BEFORE 6: schools 0, staff 4          expected: record
Migration: no error. (No warning shown.)
TEST: TEST 043 finished: 25 PASS, 0 FAIL. Everything above was rolled back.          expected: 25 PASS, 0 FAIL
AFTER 1: schools 0, staff 4          expected: the same counts as BEFORE 6

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 25 PASS, 0 FAIL; 4 rules broken on purpose, each caught.
*/
