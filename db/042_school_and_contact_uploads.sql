-- 042 — School and contact uploads: one record each, rollback and restore (E2, A05, A03, A04)
--
-- Applied to production 2026-12-14. Apply before the Phase 4 app. Independent of 038 to 041.
--
-- What it does:
--   * import_directory saves a whole school or contact upload in one step and records
--     exactly what it did: what it created, what it updated, with old and new values, and
--     what it restored. Every row's result comes back under that row's own key, so nothing
--     depends on the order things finish in (A04).
--   * Schools are matched by name, city and state (A03). A school already in the list is
--     used as it is, never changed (A02).
--   * Contacts are matched as the importer does today, by email in any letter case, the
--     newest contact winning. New: a contact with no email is accepted (today's importer
--     drops it) and matched by name plus school. If two contacts at that school have the
--     name, the row is reported and not saved, not guessed. A row with no email and no
--     school is reported too: there is nothing to match it by.
--   * As today, only filled-in cells are written to a contact who exists: a blank cell never
--     clears anything.
--   * A contact moved to another school has one live school link, so the move survives a
--     reload (A03). The old link is archived, not deleted.
--   * Rolling back an upload archives what it created, and puts back the old values of every
--     contact it updated, the school link and the edit locks included. A contact edited
--     since the upload, by a person or the scraper, is left as it is and listed with the
--     reason. It refuses, and says why, if something it CREATED was edited since or is used
--     by other records.
--   * Restoring the upload brings back what the rollback archived and re-applies the
--     upload's values, again skipping a contact edited in between.
--   * all_imports: one list of activity lists and uploads together, without names.
--
-- What it does NOT change: no existing row, table, policy or trigger. Earlier uploads have
-- no record and can't be rolled back this way. The app on main doesn't use any of this.
--
-- BEFORE APPLYING (read-only). Paste the outputs into "Checked before applying".
--   -- 1. Nothing here exists yet. Expect three nulls.
--   select to_regclass('public.directory_imports') as directory_imports, to_regclass('public.directory_import_items') as directory_import_items, to_regclass('public.all_imports') as all_imports;
--   -- 2. Live schools with the same name, city and state (no rule can tell them apart;
--   --    such a row is reported, not guessed). Any number is fine.
--   select lower(btrim(name)), lower(btrim(coalesce(city, ''))), state_code, count(*) from public.schools
--   where not archived group by 1, 2, 3 having count(*) > 1;
--   -- 3. Live contacts that share an email (an upload updates the newest, as today). Any number is fine.
--   select count(*) from (select lower(email) from public.staff where not archived and email <> '' group by lower(email) having count(*) > 1) x;
--   -- 4. Live contacts with no email, and how many share their name and school with another
--   --    contact (those rows would be reported as ambiguous). Any number is fine.
--   select count(*) as no_email, count(*) filter (where twins > 1) as ambiguous from (
--     select email, count(*) over (partition by lower(btrim(name)), school_worked_at) as twins from public.staff where not archived) x
--   where coalesce(btrim(email), '') = '';

begin;

create table public.directory_imports (
  import_id    uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('schools', 'contacts', 'schools_and_contacts')),
  file_name    text not null check (char_length(file_name) between 1 and 300),
  file_hash    text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  row_count    integer not null check (row_count >= 0),
  created_at   timestamptz not null default now(),
  created_by   text not null default coalesce(auth.jwt() ->> 'email', 'database'),
  archived     boolean not null default false,
  archived_at  timestamptz,
  archived_by  text,
  restored_at  timestamptz,
  restored_by  text
);

-- What each upload did, one line per record.
create table public.directory_import_items (
  item_id        bigint generated always as identity primary key,
  import_id      uuid not null references public.directory_imports (import_id),
  school_id      text references public.schools (facility_key),
  staff_id       integer references public.staff (staff_id),
  outcome        text not null check (outcome in ('created', 'updated', 'restored')),
  -- An updated contact before and after: name, phone, job_name, school_worked_at,
  -- manual_fields, and links (the schools it is linked to).
  old_values     jsonb,
  new_values     jsonb,
  -- The record as the upload (or its rollback) left it: different later means edited since.
  fingerprint    text,
  -- An updated contact whose old values are back.
  reverted       boolean not null default false,
  -- Why the last rollback or restore left this contact alone.
  skipped_reason text,
  check ((school_id is null) <> (staff_id is null)),
  check ((outcome = 'updated') = (old_values is not null))
);
create index directory_import_items_import_id on public.directory_import_items (import_id);

do $protect$
declare
  t text;
begin
  foreach t in array array['directory_imports', 'directory_import_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Authenticated users read" on public.%I for select to authenticated using (true)', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end
$protect$;
create trigger stamp_archive before update of archived on public.directory_imports
  for each row execute function public.stamp_archive();

-- ── Helpers (no one can call these directly) ────────────────────────────────

-- A record without what isn't an edit: archive stamps, and what every scraper run touches.
create function public.directory_fingerprint(p_school_id text, p_staff_id integer)
returns text language sql stable security definer set search_path = '' as $fn$
  select case when p_staff_id is null
    then (select md5((to_jsonb(s) - not_edits)::text) from public.schools s where s.facility_key = p_school_id)
    else (select md5((to_jsonb(t) - not_edits)::text
                 || (select coalesce(string_agg(c.school_id, ',' order by c.school_id), '') from public.contacts c where c.staff_id = t.staff_id and (not c.archived or t.archived)))
            from public.staff t where t.staff_id = p_staff_id) end
  from (select array['archived', 'archived_at', 'archived_by', 'pending_scraped', 'last_scraped_at', 'source_status', 'source_checked_at',
                     'missed_runs', 'missing_since', 'scraper_score', 'scraper_score_at'] as not_edits) x;
$fn$;

create function public.directory_contact_values(p_staff_id integer)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('name', t.name, 'phone', t.phone, 'job_name', t.job_name, 'school_worked_at', t.school_worked_at,
    'manual_fields', to_jsonb(t.manual_fields),
    'links', (select coalesce(jsonb_agg(c.school_id order by c.school_id), '[]') from public.contacts c where c.staff_id = t.staff_id and not c.archived))
  from public.staff t where t.staff_id = p_staff_id;
$fn$;

-- Gives a contact exactly p_values: the fields, then the school links, then the edit locks.
create function public.put_directory_contact(p_staff_id integer, p_values jsonb)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  v_links text[] := array(select jsonb_array_elements_text(p_values -> 'links'));
begin
  update public.staff set name = p_values ->> 'name', phone = p_values ->> 'phone', job_name = p_values ->> 'job_name',
         school_worked_at = p_values ->> 'school_worked_at'
   where staff_id = p_staff_id;
  update public.contacts set archived = true where staff_id = p_staff_id and not archived and school_id <> all (v_links);
  insert into public.contacts (school_id, staff_id) select k, p_staff_id from unnest(v_links) k
  on conflict (school_id, staff_id) do update set archived = false where public.contacts.archived;
  -- protect_manual_edits locked what changed just above, as for any edit in the app. Put the
  -- locks back as they were, except on a field the website has an unanswered update for.
  update public.staff t set manual_fields = array(
      select f from jsonb_array_elements_text(p_values -> 'manual_fields') f
      union select f from unnest(t.manual_fields) f where t.pending_scraped ? f)
   where staff_id = p_staff_id;
end;
$fn$;

-- Why an updated contact can't be given p_values back, or null if it can.
create function public.directory_contact_problem(p_item_id bigint, p_values jsonb)
returns text language plpgsql stable security definer set search_path = '' as $fn$
declare
  i public.directory_import_items;
  t public.staff;
begin
  select * into i from public.directory_import_items where item_id = p_item_id;
  select * into t from public.staff where staff_id = i.staff_id;
  if t.archived then return 'is archived now'; end if;
  if public.directory_fingerprint(null, i.staff_id) is distinct from i.fingerprint then
    return 'was edited afterwards by ' || coalesce(t.updated_by, 'someone');
  end if;
  if exists (select 1 from public.schools s where s.archived and (s.facility_key = p_values ->> 'school_worked_at' or p_values -> 'links' ? s.facility_key)) then
    return 'would go to a school that is archived now';
  end if;
  return null;
end;
$fn$;

-- ── Saving an upload ────────────────────────────────────────────────────────

-- p_schools:  [{"key", "name", "district_id", "county", "address", "city", "state", "zip", "type", "notes"}]
-- p_contacts: [{"key", "name", "email", "phone", "title", "notes", "school_id" or "school_key"}]
-- Returns {"import_id", "schools": {key: {"outcome", "id", "error"}}, "contacts": {...}}
create function public.import_directory(p_kind text, p_file_name text, p_file_hash text, p_row_count integer,
  p_schools jsonb, p_contacts jsonb, p_restore_schools text[] default '{}', p_restore_contacts integer[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_import uuid;
  v_schools jsonb := '{}';
  v_contacts jsonb := '{}';
  x jsonb;
  v_id text;
  v_staff integer;
  v_school text;
  v_name text;
  v_email text;
  v_count integer;
  v_outcome text;
  v_msg text;
  v_old jsonb;
  v_new jsonb;
begin
  if not public.can_edit() then
    raise exception 'Only editors and admins can import' using errcode = '42501';
  end if;
  if jsonb_array_length(coalesce(p_schools, '[]')) > 5000 or jsonb_array_length(coalesce(p_contacts, '[]')) > 5000 then
    raise exception 'An upload is limited to 5,000 schools and 5,000 contacts';
  end if;
  -- One upload at a time: the second one sees what the first one added.
  perform pg_advisory_xact_lock(hashtextextended('directory_imports', 0));
  insert into public.directory_imports (kind, file_name, file_hash, row_count)
  values (p_kind, p_file_name, p_file_hash, p_row_count) returning import_id into v_import;

  foreach v_id in array p_restore_schools loop
    perform public.restore_school(v_id);
    insert into public.directory_import_items (import_id, school_id, outcome) values (v_import, v_id, 'restored');
  end loop;
  foreach v_staff in array p_restore_contacts loop
    -- Restoring a school above may already have brought this contact back.
    if exists (select 1 from public.staff where staff_id = v_staff and archived) then perform public.restore_contact(v_staff); end if;
    insert into public.directory_import_items (import_id, staff_id, outcome) values (v_import, v_staff, 'restored');
  end loop;

  for x in select * from jsonb_array_elements(coalesce(p_schools, '[]')) loop
    begin
      select min(facility_key), count(*) into v_id, v_count from public.schools
       where not archived and lower(btrim(name)) = lower(btrim(x ->> 'name'))
         and lower(btrim(coalesce(city, ''))) = lower(btrim(coalesce(x ->> 'city', '')))
         and state_code = upper(btrim(x ->> 'state'));
      if v_count > 1 then raise exception 'More than one school has this name, city and state'; end if;
      v_outcome := 'existing';
      if v_count = 0 then
        if nullif(btrim(x ->> 'name'), '') is null then raise exception 'The name is missing'; end if;
        insert into public.schools (facility_key, name, district_id, county_name, address, city, zipcode, state_code,
                                    type_of_school, notes, is_active, data_source, is_verified, priority_tier)
        values (gen_random_uuid()::text, btrim(x ->> 'name'), (x ->> 'district_id')::integer, nullif(btrim(x ->> 'county'), ''),
                nullif(btrim(x ->> 'address'), ''), nullif(btrim(x ->> 'city'), ''), nullif(btrim(x ->> 'zip'), ''), upper(btrim(x ->> 'state')),
                coalesce(nullif(btrim(x ->> 'type'), ''), 'High School'), nullif(btrim(x ->> 'notes'), ''), true, 'imported', false, 'standard')
        returning facility_key into v_id;
        insert into public.directory_import_items (import_id, school_id, outcome) values (v_import, v_id, 'created');
        v_outcome := 'created';
      end if;
      v_schools := v_schools || jsonb_build_object(x ->> 'key', jsonb_build_object('outcome', v_outcome, 'id', v_id));
    exception when others then
      v_msg := case sqlstate when '23503' then 'The state, county or district isn''t in the CRM''s list'
                             when '23502' then 'The state is missing' else sqlerrm end;
      v_schools := v_schools || jsonb_build_object(x ->> 'key', jsonb_build_object('outcome', 'failed', 'error', v_msg));
    end;
  end loop;

  for x in select * from jsonb_array_elements(coalesce(p_contacts, '[]')) loop
    begin
      v_school := coalesce(x ->> 'school_id', v_schools -> (x ->> 'school_key') ->> 'id');
      if x ->> 'school_key' is not null and v_school is null then raise exception 'Its school couldn''t be saved'; end if;
      if v_school is not null and not exists (select 1 from public.schools where facility_key = v_school and not archived) then
        raise exception 'Its school is archived or no longer in the list';
      end if;
      v_name := nullif(regexp_replace(btrim(x ->> 'name'), '\s+', ' ', 'g'), '');
      v_email := nullif(btrim(x ->> 'email'), '');
      v_staff := null;
      if v_email is not null then
        select staff_id into v_staff from public.staff where not archived and lower(email) = lower(v_email)
         order by staff_id desc limit 1;
      elsif v_name is null then
        raise exception 'The name is missing';
      elsif v_school is null then
        raise exception 'It has no email and no school, so it can''t be matched to a contact';
      else
        select min(t.staff_id), count(*) into v_staff, v_count from public.staff t
         where not t.archived and lower(regexp_replace(btrim(t.name), '\s+', ' ', 'g')) = lower(v_name)
           and (t.school_worked_at = v_school or exists (select 1 from public.contacts c
                where c.staff_id = t.staff_id and c.school_id = v_school and not c.archived));
        if v_count > 1 then raise exception 'It has no email, and % contacts at that school have this name', v_count; end if;
        if v_staff is not null then v_name := null; end if;  -- the same name: the stored spelling stays
      end if;

      if v_staff is not null then
        perform 1 from public.staff where staff_id = v_staff for update;
        v_outcome := 'updated';
        v_old := public.directory_contact_values(v_staff);
        -- Only what the file gives. A blank cell never clears a stored value.
        update public.staff set name = coalesce(v_name, name),
               phone = coalesce(nullif(btrim(x ->> 'phone'), ''), phone),
               job_name = coalesce(nullif(btrim(x ->> 'title'), ''), job_name),
               school_worked_at = coalesce(v_school, school_worked_at)
         where staff_id = v_staff;
      else
        v_outcome := 'created';
        if v_name is null then raise exception 'The name is missing'; end if;
        insert into public.staff (name, email, phone, job_name, notes, school_worked_at, is_active, data_source, is_verified)
        values (v_name, v_email, nullif(btrim(x ->> 'phone'), ''), nullif(btrim(x ->> 'title'), ''),
                nullif(btrim(x ->> 'notes'), ''), v_school, true, 'imported', false)
        returning staff_id into v_staff;
      end if;
      -- One live school per contact: the old link is archived, so the move survives a reload.
      if v_school is not null then
        update public.contacts set archived = true where staff_id = v_staff and school_id <> v_school and not archived;
        insert into public.contacts (school_id, staff_id) values (v_school, v_staff)
        on conflict (school_id, staff_id) do update set archived = false where public.contacts.archived;
      end if;

      if v_outcome = 'created' then
        insert into public.directory_import_items (import_id, staff_id, outcome) values (v_import, v_staff, 'created');
      else
        v_new := public.directory_contact_values(v_staff);
        if v_new = v_old then
          v_outcome := 'existing';
        elsif not exists (select 1 from public.directory_import_items where import_id = v_import and staff_id = v_staff and outcome = 'created') then
          -- The same contact on two rows is one item: its first old values, its last new ones.
          update public.directory_import_items set new_values = v_new where import_id = v_import and staff_id = v_staff and outcome = 'updated';
          if not found then
            insert into public.directory_import_items (import_id, staff_id, outcome, old_values, new_values) values (v_import, v_staff, 'updated', v_old, v_new);
          end if;
        end if;
      end if;
      v_contacts := v_contacts || jsonb_build_object(x ->> 'key', jsonb_build_object('outcome', v_outcome, 'id', v_staff));
    exception when others then
      v_contacts := v_contacts || jsonb_build_object(x ->> 'key', jsonb_build_object('outcome', 'failed', 'error', sqlerrm));
    end;
  end loop;

  update public.directory_import_items set fingerprint = public.directory_fingerprint(school_id, staff_id) where import_id = v_import;
  return jsonb_build_object('import_id', v_import, 'schools', v_schools, 'contacts', v_contacts);
end;
$fn$;

-- ── Rolling back and restoring ──────────────────────────────────────────────

-- What rolling back would run into: one line per record and reason. blocks = true stops the
-- rollback; false is a contact the upload updated that would be left as it is.
create function public.directory_import_blockers(p_import_id uuid)
returns table (kind text, id text, label text, reason text, blocks boolean)
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if not public.can_edit() then raise exception 'Only editors and admins can roll back an upload' using errcode = '42501'; end if;
  return query
  with made_schools as (
    select s.*, i.fingerprint from public.directory_import_items i join public.schools s on s.facility_key = i.school_id
     where i.import_id = p_import_id and i.outcome = 'created' and not s.archived
  ), made_staff as (
    select t.*, i.fingerprint from public.directory_import_items i join public.staff t on t.staff_id = i.staff_id
     where i.import_id = p_import_id and i.outcome = 'created' and not t.archived
  ), changed as (
    select i.staff_id, t.name, public.directory_contact_problem(i.item_id, i.old_values) as problem
      from public.directory_import_items i join public.staff t on t.staff_id = i.staff_id
     where i.import_id = p_import_id and i.outcome = 'updated' and not i.reverted
  )
  select 'school', s.facility_key, s.name, r.reason, true from made_schools s cross join lateral (
    select 'was edited by ' || coalesce(s.updated_by, 'someone') as reason where public.directory_fingerprint(s.facility_key, null) is distinct from s.fingerprint
    union all select 'has contacts from elsewhere: ' || count(*) from public.staff t
      where not t.archived and t.staff_id not in (select m.staff_id from made_staff m)
        and t.staff_id not in (select c.staff_id from changed c where c.problem is null)
        and (t.school_worked_at = s.facility_key or exists (select 1 from public.contacts c
             where c.staff_id = t.staff_id and c.school_id = s.facility_key and not c.archived)) having count(*) > 0
    union all select 'has activities: ' || count(*) from public.activities a where a.school_id = s.facility_key and not a.archived having count(*) > 0
    union all select 'has programs: ' || count(*) from public.programs p where p.school_id = s.facility_key and not p.archived having count(*) > 0
    union all select 'is on events: ' || count(*) from public.events e where not e.archived and (e.schools_involved = s.facility_key
      or exists (select 1 from public.event_schools x where x.event_id = e.event_id and x.school_id = s.facility_key and not x.archived)) having count(*) > 0
    union all select 'is matched by imported lists: ' || count(distinct x.batch_id) from public.import_rows x where x.school_id = s.facility_key and not x.archived having count(*) > 0
    union all select 'has SIUE student counts' from public.siue_student_counts c where c.school_id = s.facility_key and not c.archived having count(*) > 0
  ) r
  union all
  select 'contact', t.staff_id::text, t.name, r.reason, true from made_staff t cross join lateral (
    select 'was edited by ' || coalesce(t.updated_by, 'someone') as reason where public.directory_fingerprint(null, t.staff_id) is distinct from t.fingerprint
    union all select 'is named on activities: ' || count(*) from public.activities a where a.contact_id = t.staff_id::text and not a.archived having count(*) > 0
  ) r
  union all
  select 'contact', c.staff_id::text, c.name, c.problem, false from changed c where c.problem is not null;
end;
$fn$;

-- Returns {"schools", "contacts": how many were archived, "put_back": contacts given their old
-- values, "skipped": [{"id", "name", "reason"}]}.
create function public.roll_back_directory_import(p_import_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_why text;
  i record;
  n_back integer := 0;
  n_schools integer;
  n_staff integer;
begin
  if not public.can_edit() then raise exception 'Only editors and admins can roll back an upload' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('directory_imports', 0));
  perform 1 from public.directory_imports where import_id = p_import_id and not archived for update;
  if not found then raise exception 'That upload no longer exists or was already rolled back'; end if;
  -- Nobody can edit its records until this is done.
  perform 1 from public.staff where staff_id in (select staff_id from public.directory_import_items where import_id = p_import_id) order by staff_id for update;
  perform 1 from public.schools where facility_key in (select school_id from public.directory_import_items where import_id = p_import_id) order by facility_key for update;
  select string_agg(b.label || ' ' || b.reason, '; ') into v_why from (select * from public.directory_import_blockers(p_import_id) where blocks limit 10) b;
  if v_why is not null then raise exception 'This upload can''t be rolled back: %', v_why; end if;

  for i in select item_id, staff_id, old_values, public.directory_contact_problem(item_id, old_values) as problem
             from public.directory_import_items where import_id = p_import_id and outcome = 'updated' and not reverted order by item_id loop
    if i.problem is null then
      perform public.put_directory_contact(i.staff_id, i.old_values);
      update public.directory_import_items set reverted = true, skipped_reason = null, fingerprint = public.directory_fingerprint(null, staff_id) where item_id = i.item_id;
      n_back := n_back + 1;
    else
      update public.directory_import_items set skipped_reason = i.problem where item_id = i.item_id;
    end if;
  end loop;

  update public.directory_imports set archived = true where import_id = p_import_id;
  update public.contacts set archived = true where not archived and staff_id in
    (select staff_id from public.directory_import_items where import_id = p_import_id and outcome = 'created');
  update public.staff set archived = true where not archived and staff_id in
    (select staff_id from public.directory_import_items where import_id = p_import_id and outcome = 'created');
  get diagnostics n_staff = row_count;
  update public.schools set archived = true where not archived and facility_key in
    (select school_id from public.directory_import_items where import_id = p_import_id and outcome = 'created');
  get diagnostics n_schools = row_count;
  return jsonb_build_object('schools', n_schools, 'contacts', n_staff, 'put_back', n_back, 'skipped', public.directory_skipped(p_import_id));
end;
$fn$;

create function public.directory_skipped(p_import_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.staff_id, 'name', t.name, 'reason', i.skipped_reason) order by i.item_id), '[]')
    from public.directory_import_items i join public.staff t on t.staff_id = i.staff_id
   where i.import_id = p_import_id and i.skipped_reason is not null;
$fn$;

-- Brings back what the rollback archived and re-applies the upload's values. Same result shape.
create function public.restore_directory_import(p_import_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  ts timestamptz;
  v_twin text;
  v_problem text;
  i record;
  n_back integer := 0;
  n_schools integer;
  n_staff integer;
begin
  if not public.can_edit() then raise exception 'Only editors and admins can restore an upload' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('directory_imports', 0));
  select archived_at into ts from public.directory_imports where import_id = p_import_id and archived for update;
  if not found then raise exception 'That upload isn''t rolled back'; end if;
  perform 1 from public.staff where staff_id in (select staff_id from public.directory_import_items where import_id = p_import_id) order by staff_id for update;
  select s.name into v_twin from public.directory_import_items x join public.schools s on s.facility_key = x.school_id
    join public.schools o on not o.archived and o.facility_key <> s.facility_key and lower(btrim(o.name)) = lower(btrim(s.name))
     and lower(btrim(coalesce(o.city, ''))) = lower(btrim(coalesce(s.city, ''))) and o.state_code = s.state_code
   where x.import_id = p_import_id and x.outcome = 'created' and s.archived_at = ts limit 1;
  if found then raise exception '% was added again since: restoring this upload would list it twice', v_twin; end if;
  select t.name into v_twin from public.directory_import_items x join public.staff t on t.staff_id = x.staff_id
    join public.staff o on not o.archived and o.staff_id <> t.staff_id
     and case when coalesce(btrim(t.email), '') <> '' then lower(o.email) = lower(t.email)
              else lower(btrim(o.name)) = lower(btrim(t.name)) and o.school_worked_at = t.school_worked_at end
   where x.import_id = p_import_id and x.outcome = 'created' and t.archived_at = ts limit 1;
  if found then raise exception '% was added again since: restoring this upload would list them twice', v_twin; end if;

  update public.schools set archived = false where archived and archived_at = ts and facility_key in
    (select school_id from public.directory_import_items where import_id = p_import_id and outcome = 'created');
  get diagnostics n_schools = row_count;
  update public.staff set archived = false where archived and archived_at = ts and staff_id in
    (select staff_id from public.directory_import_items where import_id = p_import_id and outcome = 'created');
  get diagnostics n_staff = row_count;
  update public.contacts set archived = false where archived and archived_at = ts and staff_id in
    (select staff_id from public.directory_import_items where import_id = p_import_id and outcome = 'created');

  for i in select item_id, staff_id, new_values from public.directory_import_items where import_id = p_import_id and outcome = 'updated' and reverted order by item_id loop
    v_problem := public.directory_contact_problem(i.item_id, i.new_values);
    if v_problem is null then
      perform public.put_directory_contact(i.staff_id, i.new_values);
      update public.directory_import_items set reverted = false, skipped_reason = null, fingerprint = public.directory_fingerprint(null, staff_id) where item_id = i.item_id;
      n_back := n_back + 1;
    else
      update public.directory_import_items set skipped_reason = v_problem where item_id = i.item_id;
    end if;
  end loop;
  update public.directory_imports set archived = false, restored_at = now(), restored_by = auth.jwt() ->> 'email' where import_id = p_import_id;
  return jsonb_build_object('schools', n_schools, 'contacts', n_staff, 'put_back', n_back, 'skipped', public.directory_skipped(p_import_id));
end;
$fn$;

revoke all on function public.directory_fingerprint(text, integer), public.directory_contact_values(integer),
  public.put_directory_contact(integer, jsonb), public.directory_contact_problem(bigint, jsonb), public.directory_skipped(uuid),
  public.import_directory(text, text, text, integer, jsonb, jsonb, text[], integer[]),
  public.directory_import_blockers(uuid), public.roll_back_directory_import(uuid), public.restore_directory_import(uuid)
  from public, anon, authenticated;
grant execute on function public.import_directory(text, text, text, integer, jsonb, jsonb, text[], integer[]),
  public.directory_import_blockers(uuid), public.roll_back_directory_import(uuid), public.restore_directory_import(uuid) to authenticated;

-- One list of every import. Runs as the reader, so their own access applies. No names.
create view public.all_imports with (security_invoker = true) as
select b.batch_id as import_id, 'activities'::text as kind, b.file_name, b.row_count, b.created_at, b.created_by,
       b.archived, b.archived_at, b.archived_by, b.activity_type, b.activity_type_other, b.activity_date, b.event_id,
       (select count(*) from public.activities a where a.import_batch_id = b.batch_id and not a.archived) as live_activities,
       null::bigint as schools_created, null::bigint as contacts_created, null::bigint as contacts_updated
  from public.import_batches b
union all
select d.import_id, d.kind, d.file_name, d.row_count, d.created_at, d.created_by, d.archived, d.archived_at, d.archived_by,
       null, null, null, null, null,
       (select count(*) from public.directory_import_items i where i.import_id = d.import_id and i.outcome = 'created' and i.school_id is not null),
       (select count(*) from public.directory_import_items i where i.import_id = d.import_id and i.outcome = 'created' and i.staff_id is not null),
       (select count(*) from public.directory_import_items i where i.import_id = d.import_id and i.outcome = 'updated')
  from public.directory_imports d;
revoke all on public.all_imports from public, anon, authenticated;
grant select on public.all_imports to authenticated;

commit;

notify pgrst, 'reload schema';

-- AFTER APPLYING (read-only).
--   -- 1. Every object exists, RLS is on for both tables, signed-in users can read the
--   --    tables and view and run the four functions, and anon can do neither. Expect these
--   --    seven rows (rls_on is empty for the view and the functions):
--   --      all_imports                 view      true         true   false
--   --      directory_import_blockers   function  true         true   false
--   --      directory_import_items      table     true  true   true   false
--   --      directory_imports           table     true  true   true   false
--   --      import_directory            function  true         true   false
--   --      restore_directory_import    function  true         true   false
--   --      roll_back_directory_import  function  true         true   false
--   select o.name, o.kind, o.id is not null as found,
--          case when o.kind = 'table' then (select relrowsecurity from pg_class where oid = o.id) end as rls_on,
--          case when o.kind = 'function' then has_function_privilege('authenticated', o.id, 'execute')
--               else has_table_privilege('authenticated', o.id, 'select') end as signed_in,
--          case when o.kind = 'function' then has_function_privilege('anon', o.id, 'execute')
--               else has_table_privilege('anon', o.id, 'select') end as anon
--   from (values
--     ('directory_imports', 'table', to_regclass('public.directory_imports')::oid),
--     ('directory_import_items', 'table', to_regclass('public.directory_import_items')::oid),
--     ('all_imports', 'view', to_regclass('public.all_imports')::oid),
--     ('import_directory', 'function', to_regprocedure('public.import_directory(text, text, text, integer, jsonb, jsonb, text[], integer[])')::oid),
--     ('directory_import_blockers', 'function', to_regprocedure('public.directory_import_blockers(uuid)')::oid),
--     ('roll_back_directory_import', 'function', to_regprocedure('public.roll_back_directory_import(uuid)')::oid),
--     ('restore_directory_import', 'function', to_regprocedure('public.restore_directory_import(uuid)')::oid)
--   ) as o (name, kind, id)
--   order by o.name;


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes two test accounts, schools and
-- contacts, works through uploads, rollbacks and restores, and ends with an exception so
-- EVERYTHING it did is rolled back (the exception is expected). Its message gives the counts
-- and prints any line that isn't a PASS. Expect 40 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  e uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  editor_claims text; viewer_claims text;
  res text[] := '{}'; pass integer; fail integer;
  st text; k1 text; k2 text; c1 integer; c2 integer; c3 integer; n1 integer; s1 text; s2 text;
  up jsonb; imp uuid; imp2 uuid; got jsonb; was jsonb; t record;
  h text := md5('test042') || md5('test042');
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
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test042-editor@example.invalid')::text;
  viewer_claims := json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test042-viewer@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values
    (e, 'test042-editor@example.invalid', 'editor'), (v, 'test042-viewer@example.invalid', 'viewer');
  -- Reads a contact's values whoever is signed in (the helper itself can't be called directly).
  create function pg_temp.vals(p integer) returns jsonb language sql security definer as $x$ select public.directory_contact_values(p) $x$;
  select min(state_code) into st from public.state;
  k1 := 'TEST042-' || gen_random_uuid(); k2 := 'TEST042-' || gen_random_uuid();
  insert into public.schools (facility_key, name, city, state_code, address) values (k1, 'TEST 042 Old School', 'Testville', st, '1 Old Street'), (k2, 'TEST 042 Other School', 'Testville', st, null);
  insert into public.staff (name, email, phone, job_name, school_worked_at) values ('Test Alpha', 'TEST042-alpha@example.invalid', '618-555-0100', 'Counselor', k1) returning staff_id into c1;
  insert into public.staff (name, email, phone, school_worked_at, manual_fields) values ('Test Beta', 'test042-beta@example.invalid', '618-555-0101', k1, '{name}') returning staff_id into c2;
  insert into public.staff (name, phone, school_worked_at) values ('Test  Gamma', '618-555-0102', k1) returning staff_id into c3;
  insert into public.contacts (school_id, staff_id) values (k1, c1), (k1, c2), (k1, c3);
  was := public.directory_contact_values(c1);

  -- 1. One upload: two new schools of one name in two towns, a school that exists, and contacts.
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  up := public.import_directory('schools_and_contacts', 'TEST 042.xlsx', h, 12,
    jsonb_build_array(
      jsonb_build_object('key', 's1', 'name', 'TEST 042 Lincoln', 'city', 'Testville', 'state', st),
      jsonb_build_object('key', 's2', 'name', 'TEST 042 Lincoln', 'city', 'Othertown', 'state', st),
      jsonb_build_object('key', 's3', 'name', 'test 042 old school', 'city', 'TESTVILLE', 'state', st, 'address', 'CHANGED'),
      jsonb_build_object('key', 's4', 'name', 'TEST 042 Bad', 'city', 'X', 'state', st, 'county', 'No Such County')),
    jsonb_build_array(
      jsonb_build_object('key', 'c1', 'name', 'Test Alpha', 'email', 'test042-ALPHA@example.invalid', 'phone', '618-555-0199', 'title', '', 'school_key', 's1'),
      jsonb_build_object('key', 'c2', 'name', 'Test Beta', 'email', 'test042-beta@example.invalid', 'title', 'Principal', 'school_id', k1),
      jsonb_build_object('key', 'c3', 'name', 'test gamma', 'phone', '618-555-0198', 'school_key', 's3'),
      jsonb_build_object('key', 'n1', 'name', 'Test Delta', 'school_key', 's2'),
      jsonb_build_object('key', 'n2', 'name', 'Test Epsilon', 'email', 'test042-epsilon@example.invalid', 'school_key', 's1'),
      jsonb_build_object('key', 'x1', 'name', 'Test Nowhere'),
      jsonb_build_object('key', 'x2', 'name', 'Test Lost', 'email', 'test042-lost@example.invalid', 'school_key', 's4')));
  imp := (up ->> 'import_id')::uuid; s1 := up #>> '{schools,s1,id}'; s2 := up #>> '{schools,s2,id}'; n1 := (up #>> '{contacts,n1,id}')::integer;
  res := res || pg_temp.ok('1 A03: schools of one name in two towns are two schools', s1 <> s2 and up #>> '{schools,s1,outcome}' = 'created' and up #>> '{schools,s2,outcome}' = 'created');
  res := res || pg_temp.ok('1b A04: each contact is at the school of its own row', (select school_worked_at = s2 from public.staff where staff_id = n1)
    and (select school_worked_at = s1 from public.staff where staff_id = (up #>> '{contacts,n2,id}')::integer));
  res := res || pg_temp.ok('1c A02: a school that exists is used, not changed', up #>> '{schools,s3,id}' = k1 and up #>> '{schools,s3,outcome}' = 'existing' and (select address = '1 Old Street' from public.schools where facility_key = k1));
  res := res || pg_temp.ok('1d a bad school is reported and so is its contact; the rest is saved', up #>> '{schools,s4,outcome}' = 'failed' and up #>> '{contacts,x2,error}' = 'Its school couldn''t be saved');
  res := res || pg_temp.ok('1e a contact is matched by email in any letter case', (up #>> '{contacts,c1,id}')::integer = c1 and up #>> '{contacts,c1,outcome}' = 'updated');
  res := res || pg_temp.ok('1f a blank cell clears nothing', (select job_name = 'Counselor' and phone = '618-555-0199' from public.staff where staff_id = c1));
  res := res || pg_temp.ok('1g a contact with no email is matched by name and school', (up #>> '{contacts,c3,id}')::integer = c3 and (select phone = '618-555-0198' and name = 'Test  Gamma' from public.staff where staff_id = c3));
  res := res || pg_temp.ok('1h a new contact with no email is added', up #>> '{contacts,n1,outcome}' = 'created' and (select email is null from public.staff where staff_id = n1));
  res := res || pg_temp.ok('1i no email and no school is reported', up #>> '{contacts,x1,outcome}' = 'failed' and up #>> '{contacts,x1,error}' like '%no email and no school%');
  res := res || pg_temp.ok('1j A03: the moved contact has one live link, to the new school', (select count(*) = 1 and min(school_id) = s1 from public.contacts where staff_id = c1 and not archived));
  res := res || pg_temp.ok('1k the upload lists exactly what it did', (select count(*) filter (where outcome = 'created' and school_id is not null) = 2 and count(*) filter (where outcome = 'created' and staff_id is not null) = 2
    and count(*) filter (where outcome = 'updated') = 3 and count(*) = 7 from public.directory_import_items where import_id = imp));
  res := res || pg_temp.ok('1l and is in the one list of imports', (select schools_created = 2 and contacts_created = 2 and contacts_updated = 3 and not archived from public.all_imports where import_id = imp));
  got := public.import_directory('contacts', 'TEST 042 same.xlsx', h, 1, '[]', jsonb_build_array(jsonb_build_object('key', 'c', 'name', 'Test Gamma', 'phone', '618-555-0198', 'school_id', k1)));
  res := res || pg_temp.ok('1m the same row again changes nothing', got #>> '{contacts,c,outcome}' = 'existing');

  -- 2. Roll back. Beta was edited since the upload: left alone and listed. The rest goes back.
  update public.staff set phone = '618-555-0777' where staff_id = c2;
  select * into t from public.directory_import_blockers(imp);
  res := res || pg_temp.ok('2 before rolling back, the edited contact is listed and doesn''t block', t.id = c2::text and not t.blocks and t.reason = 'was edited afterwards by test042-editor@example.invalid');
  got := public.roll_back_directory_import(imp);
  res := res || pg_temp.ok('2b everything the upload created is archived', got ->> 'schools' = '2' and got ->> 'contacts' = '2' and (select bool_and(archived) from public.schools where facility_key in (s1, s2))
    and (select archived from public.staff where staff_id = n1) and not exists (select 1 from public.contacts where staff_id = n1 and not archived));
  res := res || pg_temp.ok('2c the updated contact has its old values, old school link and old locks back', pg_temp.vals(c1) = was);
  res := res || pg_temp.ok('2d only the old link is live; the upload''s link is archived, not deleted', (select count(*) = 1 and min(school_id) = k1 from public.contacts where staff_id = c1 and not archived) and (select archived from public.contacts where staff_id = c1 and school_id = s1));
  res := res || pg_temp.ok('2e the contact with no email has its old phone back', (select phone = '618-555-0102' from public.staff where staff_id = c3));
  res := res || pg_temp.ok('2f the contact edited since is as that person left it', (select phone = '618-555-0777' and job_name = 'Principal' from public.staff where staff_id = c2));
  res := res || pg_temp.ok('2g and is listed with the reason', got -> 'skipped' = jsonb_build_array(jsonb_build_object('id', c2, 'name', 'Test Beta', 'reason', 'was edited afterwards by test042-editor@example.invalid'))
    and got ->> 'put_back' = '2');
  res := res || pg_temp.no('2h it can''t be rolled back twice', format('select public.roll_back_directory_import(%L)', imp), 'already rolled back');

  -- 3. Restore re-applies the upload's values; a second rollback works too.
  got := public.restore_directory_import(imp);
  res := res || pg_temp.ok('3 restoring brings back what the upload created', (select bool_and(not archived) from public.schools where facility_key in (s1, s2)) and (select not archived from public.staff where staff_id = n1)
    and (select not archived from public.contacts where staff_id = n1 and school_id = s2));
  res := res || pg_temp.ok('3b and re-applies its values and its school link', (select phone = '618-555-0199' and school_worked_at = s1 from public.staff where staff_id = c1)
    and (select count(*) = 1 and min(school_id) = s1 from public.contacts where staff_id = c1 and not archived) and (select phone = '618-555-0198' from public.staff where staff_id = c3));
  res := res || pg_temp.ok('3c but not to the contact edited since', (select phone = '618-555-0777' from public.staff where staff_id = c2));
  perform public.roll_back_directory_import(imp);
  res := res || pg_temp.ok('3d a second rollback puts the old values back again', pg_temp.vals(c1) = was);
  update public.staff set phone = '618-555-0888' where staff_id = c1;
  got := public.restore_directory_import(imp);
  res := res || pg_temp.ok('3e a contact edited while it was rolled back is skipped by the restore, with the reason', (select phone = '618-555-0888' and school_worked_at = k1 from public.staff where staff_id = c1)
    and got -> 'skipped' @> jsonb_build_array(jsonb_build_object('id', c1, 'reason', 'was edited afterwards by test042-editor@example.invalid')));

  -- 4. What blocks a rollback: something the upload created is edited or in use.
  insert into public.activities (school_id, contact_id, activity_type, date) values (s2, n1::text, 'visit', '2026-12-01');
  res := res || pg_temp.no('4 a created school with an activity blocks it', format('select public.roll_back_directory_import(%L)', imp), 'TEST 042 Lincoln has activities: 1');
  res := res || pg_temp.ok('4b and so does a created contact named on one', exists (select 1 from public.directory_import_blockers(imp) b where b.id = n1::text and b.blocks and b.reason = 'is named on activities: 1'));
  update public.activities set archived = true where school_id = s2;
  update public.staff set notes = 'mine' where staff_id = n1;
  res := res || pg_temp.no('4c an edited one blocks it', format('select public.roll_back_directory_import(%L)', imp), 'Test Delta was edited by test042-editor@example.invalid');
  res := res || pg_temp.ok('4d a refused rollback changed nothing', (select not archived from public.directory_imports where import_id = imp) and (select bool_and(not archived) from public.schools where facility_key in (s1, s2)));

  -- 5. The scraper: a run that only touches its own bookkeeping isn't an edit; a new value is.
  got := public.import_directory('contacts', 'TEST 042 b.xlsx', h, 1, '[]', jsonb_build_array(jsonb_build_object('key', 'c', 'name', 'Test Alpha', 'email', 'test042-alpha@example.invalid', 'title', 'Dean', 'school_id', k2)));
  imp2 := (got ->> 'import_id')::uuid;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.staff set last_scraped_at = now(), missed_runs = 1 where staff_id = c1;
  res := res || pg_temp.ok('5 a scraper run that changes nothing isn''t an edit', (select public.directory_contact_problem(item_id, old_values) is null from public.directory_import_items where import_id = imp2));
  update public.staff set email = 'test042-new@example.invalid' where staff_id = c1;
  res := res || pg_temp.ok('5b a value the scraper changed is one', (select public.directory_contact_problem(item_id, old_values) like 'was edited afterwards%' from public.directory_import_items where import_id = imp2));

  -- 6. Two contacts of one name at one school: a row with no email is reported, not guessed.
  insert into public.staff (name, school_worked_at) values ('Test Gamma', k1);
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  got := public.import_directory('contacts', 'TEST 042 c.xlsx', h, 1, '[]', jsonb_build_array(jsonb_build_object('key', 'c', 'name', 'Test Gamma', 'phone', '1', 'school_id', k1)));
  res := res || pg_temp.ok('6 an ambiguous name is reported and changes nobody', got #>> '{contacts,c,error}' like '%2 contacts at that school have this name' and not exists (select 1 from public.staff where phone = '1' and school_worked_at = k1));

  got := public.import_directory('contacts', 'TEST 042 d.xlsx', h, 1, '[]', jsonb_build_array(jsonb_build_object('key', 'c', 'name', 'Test Beta', 'school_id', k2)));
  res := res || pg_temp.ok('6b the same name at another school is another person', got #>> '{contacts,c,outcome}' = 'created' and (got #>> '{contacts,c,id}')::integer <> c2);

  -- 7. A viewer sees the list and changes nothing; nobody writes the records directly.
  res := res || pg_temp.no('7 an editor can''t write the upload records directly', 'update public.directory_import_items set old_values = null', 'permission denied');
  res := res || pg_temp.no('7b or call the helper that writes contacts', format('select public.put_directory_contact(%s, %L)', c1, was), 'permission denied');
  perform set_config('request.jwt.claims', viewer_claims, true);
  res := res || pg_temp.ok('7c a viewer sees the upload', (select count(*) = 1 from public.all_imports where import_id = imp));
  res := res || pg_temp.no('7d a viewer can''t upload', format('select public.import_directory(''schools'', ''x'', %L, 0, ''[]'', ''[]'')', h), 'Only editors');
  res := res || pg_temp.no('7e a viewer can''t roll back', format('select public.roll_back_directory_import(%L)', imp), 'Only editors');
  res := res || pg_temp.no('7f a viewer can''t restore', format('select public.restore_directory_import(%L)', imp), 'Only editors');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) filter (where x like 'PASS%'), count(*) filter (where x is null or x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 042 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(coalesce(x, 'FAIL: a check gave no answer'), E'\n') from unnest(res) as x where x is null or x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE. Deploy the app from before Phase 4 first. It keeps the two tables and what's in
-- them, and every school and contact as they are.
-- ============================================================================
/*
begin;
drop view public.all_imports;
drop function public.import_directory(text, text, text, integer, jsonb, jsonb, text[], integer[]);
drop function public.roll_back_directory_import(uuid);
drop function public.restore_directory_import(uuid);
drop function public.directory_import_blockers(uuid);
drop function public.directory_skipped(uuid);
drop function public.directory_contact_problem(bigint, jsonb);
drop function public.put_directory_contact(integer, jsonb);
drop function public.directory_contact_values(integer);
drop function public.directory_fingerprint(text, integer);
commit;

notify pgrst, 'reload schema';
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: as first committed, its three columns were all named to_regclass and the editor kept
          only the last (Copy as JSON gave [{"to_regclass": null}]), so two values could not be
          seen; the apply stopped there. The owner authorised this one SQL change: each column
          named (now on line 35). Run that way: null, null, null          expected: three nulls
BEFORE 2: no rows          expected: any rows: record
BEFORE 3: 54          expected: any number: record
BEFORE 4: no_email 1896, ambiguous 40          expected: any numbers: record
Migration: no error. The editor warned "This query creates tables without enabling Row Level
          Security" (it does not see the format()-built "enable row level security" on line 92);
          the apply stopped, and the owner chose "Run without RLS", which runs the block unchanged.
          AFTER 1 shows rls_on true on both tables.
TEST: TEST 042 finished: 40 PASS, 0 FAIL. Everything above was rolled back.          expected: 40 PASS, 0 FAIL
AFTER 1: all_imports view true, rls_on empty, signed_in true, anon false;
          directory_import_blockers function true, empty, true, false;
          directory_import_items table true, true, true, false;
          directory_imports table true, true, true, false;
          import_directory function true, empty, true, false;
          restore_directory_import function true, empty, true, false;
          roll_back_directory_import function true, empty, true, false
          expected: exactly those seven rows

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 40 PASS, 0 FAIL; 9 rules broken on purpose, each caught.
*/
