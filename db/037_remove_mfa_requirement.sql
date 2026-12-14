-- 037 — Remove the two-factor (authenticator, aal2) requirement: access is by role only
--
-- Applied on production 2026-12-13 (see "Checked before applying" at the bottom). Deploy
-- the app that drops the authenticator screens (branch remove-2fa) after it.
--
-- Why: the client's decision. Access is role-based only and nobody needs an authenticator
-- at any level:
--   * new sign-ups are viewers (db/023's add_viewer_role, unchanged);
--   * admins promote people in Settings → Team;
--   * editors and admins read and change data; viewers only read.
--
-- The rule after this file: a password sign-in (aal1) gets the account's assigned role.
-- Before it (db/025), editors and admins counted as viewers until they finished the
-- authenticator step, and Team (user_roles, role_changes) needed aal2 on top.
--
-- What it changes:
--   1. public.app_role() returns the assigned role, with no aal check. This is the body it
--      had in db/023 before 025. security definer, search_path = '' and its grants are kept
--      (CREATE OR REPLACE keeps the owner and grants; step 4 stops if they changed).
--      is_admin(), can_edit() and every policy built on them follow automatically.
--   2. Drops the two restrictive "Require MFA (aal2)" policies, on user_roles and
--      role_changes. Their other policies stay: own row or admin to read user_roles,
--      admins only to read role_changes, guard_role_change for every role change.
--
-- What it does NOT change:
--   * auth.mfa_factors: factors people already enrolled stay. They are just no longer
--     required, and nothing asks for them.
--   * public.assigned_role() (025) stays. It now equals app_role(). The app before this
--     branch calls it, so dropping it would break that app during the deploy window.
--   * Problem reports (bug_reports). The client's decision is: viewers may submit problem
--     reports, only as themselves, and may not read anyone else's. The current policies
--     already do exactly that, so they are left as they are:
--       "Add a report"  INSERT, any signed-in user (viewers included);
--       stamp_bug_report (before insert) sets reporter_id and reporter_email from the
--         sign-in token, whatever the request sends, so a report is always filed as the
--         person sending it (a reporter_id for someone else is replaced, not refused);
--       "Own reports, or all for admins"  SELECT;
--       "Admins update"  UPDATE; "deny delete"; no delete grant.
--     025 already dropped bug_reports' aal2 rule. TEST below proves all of it.
--   * Viewers' access to restricted data, which never depended on aal: import_rows
--     (visitor names) and the SIUE student tables are can_edit() only, so viewers get no
--     rows. On user_roles a viewer reads only their own row; role_changes is admins only.
--   * The scraper and the SQL Editor connect as the table owner, so RLS doesn't apply.
--
-- Order: apply this file FIRST, then deploy the app. The current app keeps working against
-- it (it still sends editors and admins through the authenticator screens, which still
-- work, and the database no longer needs them). The new app deployed before this file
-- would leave editors and admins as viewers until it is applied.
--
-- BEFORE APPLYING (read-only). Paste the outputs, inside a comment, into "Checked before
-- applying" at the bottom.
--   -- 1. app_role() today. Expect the 025 body: "case when (auth.jwt() ->> 'aal') = 'aal2'
--   --    then public.assigned_role() else 'viewer' end", SECURITY DEFINER,
--   --    SET search_path TO ''.
--   select pg_get_functiondef('public.app_role()'::regprocedure);
--   -- 2. Its owner and grants (kept by this file). Expect prosecdef true,
--   --    {search_path=""}, anon_can_run false, signed_in_can_run true. Note the owner.
--   select p.proowner::regrole as owner, p.prosecdef, p.proconfig, p.proacl,
--          has_function_privilege('anon', p.oid, 'execute') as anon_can_run,
--          has_function_privilege('authenticated', p.oid, 'execute') as signed_in_can_run
--   from pg_proc p where p.oid = 'public.app_role()'::regprocedure;
--   -- 3. Both policies exist. Expect exactly two rows: role_changes and user_roles,
--   --    RESTRICTIVE, ALL, authenticated, both using and with check
--   --    ((auth.jwt() ->> 'aal'::text) = 'aal2'::text).
--   select tablename, policyname, permissive, cmd, roles, qual, with_check
--   from pg_policies where schemaname = 'public' and policyname = 'Require MFA (aal2)'
--   order by tablename;
--   -- 4. Nothing else checks aal. Expect the same two policies and app_role only.
--   select 'policy' as kind, tablename || ': ' || policyname as name from pg_policies
--   where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') ~* 'aal'
--   union all
--   select 'function', p.oid::regprocedure::text from pg_proc p
--   where p.pronamespace = 'public'::regnamespace and p.prosrc ~* 'aal'
--   order by 1, 2;
--   -- 5. At least two usable admins (the same test guard_role_change uses: an active admin
--   --    row whose account exists and isn't banned). Expect 2 or more rows.
--   select r.email, r.role from public.user_roles r
--   join auth.users u on u.id = r.user_id
--   where r.role = 'admin' and not r.archived and u.deleted_at is null
--     and (u.banned_until is null or u.banned_until <= now())
--   order by r.email;
--   -- 6. Problem report policies (left as they are). Expect four: "Add a report" (INSERT,
--   --    true), "Admins update" (UPDATE, is_admin()), "Own reports, or all for admins"
--   --    (SELECT, reporter_id = auth.uid() OR is_admin()), "deny delete" (RESTRICTIVE,
--   --    DELETE, false). And stamp_bug_report enabled ('O').
--   select policyname, permissive, cmd, roles, qual, with_check from pg_policies
--   where schemaname = 'public' and tablename = 'bug_reports' order by policyname;
--   select tgname, tgenabled from pg_trigger
--   where tgrelid = 'public.bug_reports'::regclass and not tgisinternal order by 1;
--
-- Reversible: see REVERSE at the bottom.

begin;

-- 0. Snapshot of what this changes, and a stop if the starting point isn't as expected.
create schema if not exists backup;
create table backup.policies_before_037 as
  select * from pg_policies where schemaname = 'public' and tablename in ('user_roles', 'role_changes');
create table backup.app_role_before_037 as
  select pg_get_functiondef('public.app_role()'::regprocedure) as definition;
revoke all on schema backup from public, anon, authenticated;
revoke all on all tables in schema backup from public, anon, authenticated;

do $guard$
begin
  if (select count(*) from pg_policies
      where schemaname = 'public' and policyname = 'Require MFA (aal2)'
        and tablename in ('user_roles', 'role_changes')) <> 2 then
    raise exception 'Expected "Require MFA (aal2)" on user_roles and role_changes. Nothing was changed.';
  end if;
  if (select count(*) from public.user_roles r
      join auth.users u on u.id = r.user_id
      where r.role = 'admin' and not r.archived and u.deleted_at is null
        and (u.banned_until is null or u.banned_until <= now())) < 2 then
    raise exception 'Fewer than two usable admins. Nothing was changed.';
  end if;
end
$guard$;

-- 1. The role is the assigned role, at any sign-in level.
create or replace function public.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    (select r.role from public.user_roles r where r.user_id = auth.uid() and not r.archived),
    'viewer'
  );
$fn$;

-- 2. Team no longer needs aal2.
drop policy "Require MFA (aal2)" on public.user_roles;
drop policy "Require MFA (aal2)" on public.role_changes;

-- 3. Nothing else may check aal, and app_role keeps its shape and grants.
do $after$
declare
  f oid := 'public.app_role()'::regprocedure;
begin
  if exists (select 1 from pg_policies where schemaname = 'public'
             and coalesce(qual, '') || coalesce(with_check, '') ~* 'aal') then
    raise exception 'A policy still checks aal. Nothing was changed.';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'aal') then
    raise exception 'A function still checks aal. Nothing was changed.';
  end if;
  if not (select prosecdef from pg_proc where oid = f)
     or (select proconfig from pg_proc where oid = f) is distinct from array['search_path=""']
     or has_function_privilege('anon', f, 'execute')
     or not has_function_privilege('authenticated', f, 'execute') then
    raise exception 'app_role() lost security definer, its search_path or its grants. Nothing was changed.';
  end if;
end
$after$;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes test accounts and records,
-- plays a viewer, an editor, an admin and a signed-out visitor, each with a password-only
-- sign-in (aal1), prints a PASS / FAIL / SKIP line per check, and ends with an exception so
-- EVERYTHING it did is rolled back (the exception is expected; read the NOTICE lines and
-- the counts in its message). Expect 0 FAIL.
--
-- The test accounts exist only in user_roles (no auth.users row), so the admin test
-- account never counts as "another admin". The last-admin check demotes the real admins
-- one at a time as that test admin, inside this rolled-back block: every one but the last
-- must succeed, and the last must be refused.
-- ============================================================================
/*
do $test$
declare
  v  uuid := gen_random_uuid();  -- viewer
  v2 uuid := gen_random_uuid();  -- viewer the admin promotes
  e  uuid := gen_random_uuid();  -- editor
  a  uuid := gen_random_uuid();  -- admin
  crm text[] := array['schools', 'staff', 'contacts', 'events', 'programs', 'activities',
                      'import_batches', 'event_schools', 'state', 'county', 'district'];
  editors_only text[] := array['import_rows', 'siue_student_batches', 'siue_student_counts',
                               'siue_student_other_sources'];
  views_editors_only text[] := array['siue_student_current_batches', 'siue_student_current',
                                     'siue_student_current_other'];
  owner_rows jsonb := '{}';
  res text[] := '{}';
  t text; col text; r text; line text; f record;
  n bigint; m bigint; k bigint;
  sid text := 'TEST037-' || replace(gen_random_uuid()::text, '-', '');
  stid integer; evid integer; bid uuid;
  admin_ids uuid[]; demoted integer := 0; refused_last boolean := false;
  pass integer := 0; fail integer := 0; skip integer := 0;
begin
  -- ── 0. As the owner: catalog checks, test accounts, row counts ──────────────────────
  perform set_config('request.jwt.claims', '', true);

  select count(*) into n from pg_policies where schemaname = 'public'
    and coalesce(qual, '') || coalesce(with_check, '') ~* 'aal';
  res := res || format('%s catalog: policies that check aal = %s (want 0)', case when n = 0 then 'PASS' else 'FAIL' end, n);
  select count(*) into n from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'aal';
  res := res || format('%s catalog: functions that check aal = %s (want 0)', case when n = 0 then 'PASS' else 'FAIL' end, n);
  select count(*) into n from pg_proc p where p.oid = 'public.app_role()'::regprocedure
    and p.prosecdef and p.proconfig = array['search_path=""']
    and not has_function_privilege('anon', p.oid, 'execute')
    and has_function_privilege('authenticated', p.oid, 'execute');
  res := res || format('%s catalog: app_role() security definer, search_path '''', signed-in only', case when n = 1 then 'PASS' else 'FAIL' end);
  res := res || format('%s catalog: auth.mfa_factors still there', case when to_regclass('auth.mfa_factors') is not null then 'PASS' else 'FAIL' end);

  insert into public.user_roles (user_id, email, role) values
    (v,  'test037-viewer@example.invalid',   'viewer'),
    (v2, 'test037-viewer2@example.invalid',  'viewer'),
    (e,  'test037-editor@example.invalid',   'editor'),
    (a,  'test037-admin@example.invalid',    'admin');

  foreach t in array crm || editors_only || views_editors_only || array['user_roles', 'role_changes'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select count(*) from public.%I', t) into n;
      owner_rows := owner_rows || jsonb_build_object(t, n);
    end if;
  end loop;

  -- ── 1. Editor (aal1) files a problem report, for the viewer checks below ──────────────
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated',
    'aal', 'aal1', 'email', 'test037-editor@example.invalid')::text, true);
  set local role authenticated;
  insert into public.bug_reports (page, description) values ('/test037', 'TEST 037 editor report');

  -- ── 2. Viewer (aal1) ──────────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated',
    'aal', 'aal1', 'email', 'test037-viewer@example.invalid')::text, true);
  r := public.app_role();
  res := res || format('%s viewer: app_role() = %s (want viewer)', case when r = 'viewer' then 'PASS' else 'FAIL' end, r);

  foreach t in array array['schools', 'staff', 'contacts', 'events', 'activities'] loop
    execute format('select count(*) from public.%I', t) into n;
    k := (owner_rows ->> t)::bigint;
    res := res || format('%s viewer: reads %s (%s of %s rows)',
      case when k = 0 then 'SKIP' when n = k then 'PASS' else 'FAIL' end, t, n, k);
  end loop;

  foreach t in array crm || editors_only loop
    begin
      execute format('insert into public.%I default values', t);
      res := res || format('FAIL viewer: insert into %s was allowed', t);
    exception
      when insufficient_privilege then res := res || format('PASS viewer: insert into %s refused', t);
      when others then res := res || format('FAIL viewer: insert into %s gave %s, not a permission error: %s', t, sqlstate, sqlerrm);
    end;
  end loop;

  foreach t in array crm || editors_only loop
    select coalesce(
      (select attname from pg_attribute where attrelid = ('public.' || t)::regclass and attname = 'archived'),
      (select attname from pg_attribute where attrelid = ('public.' || t)::regclass and attnum > 0
         and not attisdropped and attidentity = '' and attgenerated = '' order by attnum limit 1))
      into col;
    k := (owner_rows ->> t)::bigint;
    begin
      execute format('update public.%I set %I = %I where ctid = (select ctid from public.%I limit 1)', t, col, col, t);
      get diagnostics m = row_count;
      res := res || format('%s viewer: update %s changed %s rows',
        case when k = 0 then 'SKIP' when m = 0 then 'PASS' else 'FAIL' end, t, m);
    exception
      when insufficient_privilege then res := res || format('PASS viewer: update %s refused', t);
      when others then res := res || format('FAIL viewer: update %s gave %s: %s', t, sqlstate, sqlerrm);
    end;
  end loop;

  begin
    update public.user_roles set role = 'admin' where user_id = v;
    get diagnostics m = row_count;
    res := res || format('%s viewer: raising own role changed %s rows', case when m = 0 then 'PASS' else 'FAIL' end, m);
  exception when insufficient_privilege then res := res || 'PASS viewer: raising own role refused'::text;
  end;
  begin
    update public.user_roles set role = 'editor' where user_id = v2;
    get diagnostics m = row_count;
    res := res || format('%s viewer: changing someone else''s role changed %s rows', case when m = 0 then 'PASS' else 'FAIL' end, m);
  exception when insufficient_privilege then res := res || 'PASS viewer: changing someone else''s role refused'::text;
  end;
  begin
    insert into public.user_roles (user_id, role) values (gen_random_uuid(), 'admin');
    res := res || 'FAIL viewer: adding a role row was allowed'::text;
  exception when insufficient_privilege then res := res || 'PASS viewer: adding a role row refused'::text;
  end;

  select count(*), count(*) filter (where user_id = v) into n, m from public.user_roles;
  res := res || format('%s viewer: user_roles shows %s rows, own row %s (want 1 and 1)', case when n = 1 and m = 1 then 'PASS' else 'FAIL' end, n, m);
  select count(*) into n from public.role_changes;
  res := res || format('%s viewer: role_changes shows %s rows (want 0)', case when n = 0 then 'PASS' else 'FAIL' end, n);

  begin
    insert into public.bug_reports (page, description) values ('/test037', 'TEST 037 viewer report');
    res := res || 'PASS viewer: submitted a problem report'::text;
  exception when others then res := res || format('FAIL viewer: problem report refused: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.bug_reports (page, description, reporter_id, reporter_email)
    values ('/test037', 'TEST 037 as someone else', e, 'test037-editor@example.invalid');
  exception when insufficient_privilege then null;  -- refused outright is also fine; checked below
  end;
  select count(*) filter (where reporter_id = v), count(*) filter (where reporter_id is distinct from v)
    into n, m from public.bug_reports;
  res := res || format('%s viewer: reads own reports (%s)', case when n >= 1 then 'PASS' else 'FAIL' end, n);
  res := res || format('%s viewer: reads other people''s reports = %s (want 0)', case when m = 0 then 'PASS' else 'FAIL' end, m);
  begin
    update public.bug_reports set status = 'resolved' where page = '/test037';
    get diagnostics m = row_count;
    res := res || format('%s viewer: resolving reports changed %s rows', case when m = 0 then 'PASS' else 'FAIL' end, m);
  exception when insufficient_privilege then res := res || 'PASS viewer: resolving reports refused'::text;
  end;

  foreach t in array editors_only || views_editors_only loop
    if to_regclass('public.' || t) is null then continue; end if;
    k := (owner_rows ->> t)::bigint;
    begin
      execute format('select count(*) from public.%I', t) into n;
      res := res || format('%s viewer: reads %s rows of %s (owner sees %s; want 0)',
        case when k = 0 then 'SKIP' when n = 0 then 'PASS' else 'FAIL' end, n, t, k);
    exception when insufficient_privilege then res := res || format('PASS viewer: reading %s refused', t);
    end;
  end loop;

  -- ── 3. Editor (aal1) ─────────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated',
    'aal', 'aal1', 'email', 'test037-editor@example.invalid')::text, true);
  r := public.app_role();
  res := res || format('%s editor: app_role() = %s (want editor)', case when r = 'editor' then 'PASS' else 'FAIL' end, r);

  -- Every insert below fills each NOT NULL column without a default, as production has them
  -- (db "Senior Project Architecture and Schema Doc", section 2): schools facility_key, name,
  -- state_code (a real state, for its foreign key); staff name; contacts school_id, staff_id;
  -- programs school_id, name, category; activities activity_type, date.
  begin
    insert into public.schools (facility_key, name, state_code, type_of_school, is_active, priority_tier, data_source, is_verified)
    values (sid, 'TEST 037 school', (select min(state_code) from public.state), 'High School', true, 'standard', 'manual', false);
    res := res || 'PASS editor: insert into schools'::text;
  exception when others then res := res || format('FAIL editor: insert into schools: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.staff (name, email, school_worked_at, is_active, data_source)
    values ('TEST 037 contact', 'test037-contact@example.invalid', sid, true, 'manual') returning staff_id into stid;
    res := res || 'PASS editor: insert into staff'::text;
  exception when others then res := res || format('FAIL editor: insert into staff: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.contacts (school_id, staff_id) values (sid, stid);
    res := res || 'PASS editor: insert into contacts'::text;
  exception when others then res := res || format('FAIL editor: insert into contacts: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.events (fair_name, is_scraped) values ('TEST 037 event', false) returning event_id into evid;
    res := res || 'PASS editor: insert into events'::text;
  exception when others then res := res || format('FAIL editor: insert into events: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.event_schools (event_id, school_id) values (evid, sid);
    res := res || 'PASS editor: insert into event_schools'::text;
  exception when others then res := res || format('FAIL editor: insert into event_schools: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.programs (school_id, name, category, is_active) values (sid, 'TEST 037 program', 'robotics', true);
    res := res || 'PASS editor: insert into programs'::text;
  exception when others then res := res || format('FAIL editor: insert into programs: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.activities (school_id, activity_type, date, description)
    values (sid, 'visit', current_date, 'TEST 037');
    res := res || 'PASS editor: insert into activities'::text;
  exception when others then res := res || format('FAIL editor: insert into activities: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.import_batches (file_name, file_hash, row_count, activity_type, activity_date)
    values ('test037.xlsx', repeat('0', 64), 1, 'visit', current_date) returning batch_id into bid;
    res := res || 'PASS editor: insert into import_batches'::text;
  exception when others then res := res || format('FAIL editor: insert into import_batches: %s %s', sqlstate, sqlerrm);
  end;
  begin
    insert into public.import_rows (batch_id, row_number) values (bid, 1);
    res := res || 'PASS editor: insert into import_rows'::text;
  exception when others then res := res || format('FAIL editor: insert into import_rows: %s %s', sqlstate, sqlerrm);
  end;

  foreach t in array crm || editors_only loop
    select coalesce(
      (select attname from pg_attribute where attrelid = ('public.' || t)::regclass and attname = 'archived'),
      (select attname from pg_attribute where attrelid = ('public.' || t)::regclass and attnum > 0
         and not attisdropped and attidentity = '' and attgenerated = '' order by attnum limit 1))
      into col;
    k := (owner_rows ->> t)::bigint;
    begin
      execute format('update public.%I set %I = %I where ctid = (select ctid from public.%I limit 1)', t, col, col, t);
      get diagnostics m = row_count;
      res := res || format('%s editor: update %s changed %s rows',
        case when k = 0 then 'SKIP' when m = 1 then 'PASS' else 'FAIL' end, t, m);
    exception when others then res := res || format('FAIL editor: update %s: %s %s', t, sqlstate, sqlerrm);
    end;
  end loop;

  -- Deletes: no table may grant DELETE to signed-in users, and deleting this test's own
  -- rows must change nothing.
  foreach t in array crm || editors_only loop
    res := res || format('%s editor: no delete permission on %s',
      case when has_table_privilege('authenticated', 'public.' || t, 'delete') then 'FAIL' else 'PASS' end, t);
  end loop;
  foreach line in array array[
      format('delete from public.activities where school_id = %L', sid),
      format('delete from public.programs where school_id = %L', sid),
      format('delete from public.event_schools where event_id = %s', coalesce(evid, -1)),
      format('delete from public.contacts where school_id = %L', sid),
      format('delete from public.import_rows where batch_id = %L', bid),
      format('delete from public.import_batches where batch_id = %L', bid),
      format('delete from public.events where event_id = %s', coalesce(evid, -1)),
      format('delete from public.staff where staff_id = %s', coalesce(stid, -1)),
      format('delete from public.schools where facility_key = %L', sid)] loop
    begin
      execute line;
      get diagnostics m = row_count;
      res := res || format('%s editor: %s deleted %s rows', case when m = 0 then 'PASS' else 'FAIL' end, split_part(line, ' where', 1), m);
    exception
      when insufficient_privilege then
        res := res || format('PASS editor: %s refused', split_part(line, ' where', 1));
      when others then
        res := res || format('FAIL editor: %s was permitted (stopped only by %s: %s)', split_part(line, ' where', 1), sqlstate, sqlerrm);
    end;
  end loop;

  begin
    update public.user_roles set role = 'admin' where user_id = e;
    get diagnostics m = row_count;
    res := res || format('%s editor: raising own role changed %s rows', case when m = 0 then 'PASS' else 'FAIL' end, m);
  exception when insufficient_privilege then res := res || 'PASS editor: raising own role refused'::text;
  end;
  begin
    update public.user_roles set role = 'editor' where user_id = v;
    get diagnostics m = row_count;
    res := res || format('%s editor: changing a viewer''s role changed %s rows', case when m = 0 then 'PASS' else 'FAIL' end, m);
  exception when insufficient_privilege then res := res || 'PASS editor: changing a viewer''s role refused'::text;
  end;

  -- ── 4. Admin (aal1) ──────────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated',
    'aal', 'aal1', 'email', 'test037-admin@example.invalid')::text, true);
  r := public.app_role();
  res := res || format('%s admin: app_role() = %s (want admin)', case when r = 'admin' then 'PASS' else 'FAIL' end, r);

  select count(*) into n from public.user_roles;
  k := (owner_rows ->> 'user_roles')::bigint;
  res := res || format('%s admin: Team reads %s of %s role rows', case when n = k then 'PASS' else 'FAIL' end, n, k);
  select count(*) into n from public.role_changes;
  res := res || format('%s admin: reads the role log (%s rows)', case when n > 0 then 'PASS' else 'FAIL' end, n);

  begin
    update public.user_roles set role = 'editor' where user_id = v2;
    get diagnostics m = row_count;
    res := res || format('%s admin: promoted a viewer to editor (%s rows)', case when m = 1 then 'PASS' else 'FAIL' end, m);
  exception when others then res := res || format('FAIL admin: promoting a viewer: %s %s', sqlstate, sqlerrm);
  end;
  select count(*) into n from public.role_changes
  where user_id = v2 and old_role = 'viewer' and new_role = 'editor' and changed_by = a;
  res := res || format('%s admin: the promotion is in role_changes (%s entries, want 1)', case when n = 1 then 'PASS' else 'FAIL' end, n);

  -- The real admins, as guard_role_change counts them (the test admin isn't one).
  reset role;
  select array_agg(r2.user_id order by r2.email) into admin_ids
  from public.user_roles r2 join auth.users u on u.id = r2.user_id
  where r2.role = 'admin' and not r2.archived and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now());
  set local role authenticated;
  for i in 1 .. coalesce(array_length(admin_ids, 1), 0) loop
    begin
      update public.user_roles set role = 'editor' where user_id = admin_ids[i];
      get diagnostics m = row_count;
      demoted := demoted + m;
    exception when insufficient_privilege then
      if i = array_length(admin_ids, 1) then refused_last := true; end if;
    end;
  end loop;
  res := res || format('%s admin: demoted %s of %s admins; demoting the last one refused: %s',
    case when coalesce(array_length(admin_ids, 1), 0) >= 1 and demoted = array_length(admin_ids, 1) - 1 and refused_last
         then 'PASS' else 'FAIL' end,
    demoted, coalesce(array_length(admin_ids, 1), 0), refused_last);

  -- ── 5. Signed out (anon) ─────────────────────────────────────────────────────────────
  reset role;
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
  foreach t in array crm || editors_only || views_editors_only || array['bug_reports', 'user_roles', 'role_changes'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    begin
      execute format('select count(*) from public.%I', t) into n;
      res := res || format('%s anon: reads %s rows of %s (want 0)', case when n = 0 then 'PASS' else 'FAIL' end, n, t);
    exception when insufficient_privilege then res := res || format('PASS anon: reading %s refused', t);
    end;
  end loop;
  begin
    insert into public.bug_reports (page, description) values ('/test037', 'TEST 037 anon');
    res := res || 'FAIL anon: submitted a problem report'::text;
  exception when insufficient_privilege then res := res || 'PASS anon: problem report refused'::text;
  end;
  begin
    perform public.app_role();
    res := res || 'FAIL anon: ran app_role()'::text;
  exception when insufficient_privilege then res := res || 'PASS anon: running app_role() refused'::text;
  end;
  reset role;
  n := 0;
  for f in
    select p.oid::regprocedure as fn from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
      and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
      -- Extension utilities (pgcrypto and the like) aren't the app's functions.
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass
                      and d.objid = p.oid and d.deptype = 'e')
  loop
    n := n + 1;
    res := res || format('FAIL anon: can run %s', f.fn);
  end loop;
  if n = 0 then res := res || 'PASS anon: can run no function in public'::text; end if;

  -- ── 6. As the owner: the report filed "as someone else" ─────────────────────────────
  perform set_config('request.jwt.claims', '', true);
  select count(*) into n from public.bug_reports where description = 'TEST 037 as someone else' and reporter_id is distinct from v;
  select count(*) into m from public.bug_reports where description = 'TEST 037 as someone else';
  res := res || format('%s viewer: a report sent as someone else was %s',
    case when n = 0 then 'PASS' else 'FAIL' end,
    case when m = 0 then 'refused' when n = 0 then 'filed as the viewer (reporter replaced by the database)' else 'filed as the other person' end);

  -- ── Results ──────────────────────────────────────────────────────────────────────────
  foreach line in array res loop
    raise notice '%', line;
    if line like 'PASS%' then pass := pass + 1; elsif line like 'SKIP%' then skip := skip + 1; else fail := fail + 1; end if;
  end loop;
  raise exception 'TEST 037 finished: % PASS, % FAIL, % SKIP. Everything above was rolled back.%',
    pass, fail, skip,
    coalesce(E'\n' || (select string_agg(x, E'\n') from unnest(res) as x where x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE (puts back the 025 app_role and both "Require MFA (aal2)" policies exactly).
-- Deploy the app from before branch remove-2fa first: without its authenticator screens,
-- editors and admins would be viewers again.
-- ============================================================================
/*
begin;
create or replace function public.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select case
    when (auth.jwt() ->> 'aal') = 'aal2' then public.assigned_role()
    else 'viewer'
  end;
$fn$;

create policy "Require MFA (aal2)" on public.user_roles
  as restrictive for all to authenticated
  using ((auth.jwt() ->> 'aal') = 'aal2') with check ((auth.jwt() ->> 'aal') = 'aal2');
create policy "Require MFA (aal2)" on public.role_changes
  as restrictive for all to authenticated
  using ((auth.jwt() ->> 'aal') = 'aal2') with check ((auth.jwt() ->> 'aal') = 'aal2');
commit;

notify pgrst, 'reload schema';
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
2026-12-13, production (Supabase SQL Editor), by the owner:

BEFORE APPLYING: every check matched what it expects.
  1-2. app_role(): the 025 body, security definer, search_path ''.
  3.   "Require MFA (aal2)": the 2 restrictive policies, on user_roles and role_changes.
  4.   aal found only in app_role() and those two policies.
  5.   Both admins listed: 2 usable admins.
  6.   bug_reports policies and trigger as expected.

Migration: applied, no errors.
Post-checks: both "gone" checks (policies and functions that check aal) returned no rows.

TEST: 129 PASS, 6 FAIL, 3 SKIP. All 6 FAILs came from the TEST's own school insert, not
from 037: production has schools.state_code NOT NULL and the local copy the TEST was written
against didn't, so the school insert failed and staff, contacts, event_schools, programs and
activities failed after it (no test school to point at). The SKIPs are tables that were empty
before the TEST ran. The insert now sets state_code; the local copy now has production's NOT
NULLs and keys for these tables, where the old TEST gives the same 6 FAILs and the fixed one
138 PASS. Re-run of the fixed TEST on production: 135 PASS, 0 FAIL, 3 SKIP. The 3 SKIPs
are the SIUE current views (siue_student_current_batches, siue_student_current,
siue_student_current_other), empty because the only SIUE upload is archived.
*/
