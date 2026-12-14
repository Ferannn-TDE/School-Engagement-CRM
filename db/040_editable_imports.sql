-- 040 — Editable imports, event links, and rollback with the created event
--       (E1, L1, L2, A06, A12, C06; the clear message for A13)
--
-- Applied to production 2026-12-14. Needs 038. Apply before the Phase 4 app.
--
-- What it does:
--   * One function per thing an editor does to an import, each in one transaction, each
--     logged in import_changes: edit the whole import (date, type, description, event) with
--     all its live activities; undo such an edit, each activity's own value included;
--     change, remove or restore one row, which adjusts that row's activity; remove a
--     visitor's name; link to an event, or create one, or skip; replace an import with a
--     corrected file; archive and restore the whole import.
--   * An import that creates its event does it in the same transaction (A06). Archiving the
--     import archives that event too, unless another import or activity uses it, and
--     restoring brings it back.
--   * Attaching rows from an old file refuses a school the import doesn't have (A12).
--   * The same file can't be imported again while its import is live (A13): a clear message
--     here, and 041's unique index for two people at the same moment.
--   * Signed-in users lose direct INSERT and UPDATE on import_batches and import_rows
--     (C06): a row can't be moved to another import or edited around these functions. One
--     exception until 045: blanking a visitor's name, which the app on main does directly.
--   * One imported activity can't be restored while its import is archived: restore the
--     import. Its import and its school can't be changed directly either.
--   * Activity types: one rule on both tables, activities_activity_type_check and
--     import_batches_activity_type_check. A type is event_participation, visit, call, email
--     or other, the five the app offers; anything else, an empty string or a typo, is
--     refused on every write, by the app, a function or the SQL Editor. Production uses only
--     these five (check 6), so every existing row passes and none changes.
--
-- Every function here runs as its owner, so each one first checks can_edit() itself.
-- Activity types: the functions keep no list of their own. The tables' rule decides, so
-- the list lives in one place.
--
-- What it does NOT change: no existing row. The app on main keeps working: every function
-- it calls keeps its name, its arguments and what it returns.
--
-- BEFORE APPLYING (read-only). Paste the outputs into "Checked before applying".
--   -- 1. 038 is applied. Expect import_changes.
--   select to_regclass('public.import_changes');
--   -- 2. The five functions this file replaces are the ones REVERSE puts back. Expect exactly
--   --    these rows, prosecdef false. A row passes if md5 or md5_no_cr (\r taken out) matches;
--   --    STOP if neither does: the body on production is then not the one in REVERSE.
--   --      archive_import_batch(uuid)  72e8b903ecb7eb06a6fd195f18e4e5ed
--   --      attach_import_rows(uuid,text,jsonb)  a8b01f2a03fb8a4e754178395aa21440
--   --      create_import_batch(text,text,integer,text,date,text,integer,jsonb,jsonb,text)  da4e5b16934cba8b1fc82fc5917719d1
--   --      insert_import_rows(uuid,jsonb)  7446c13871aede12a1359b66fe065830
--   --      restore_import_batch(uuid)  3ef9e3def69feec09197e68717726f9b
--   select p.oid::regprocedure, p.prosecdef, md5(p.prosrc), md5(replace(p.prosrc, E'\r', '')) as md5_no_cr from pg_proc p where p.pronamespace = 'public'::regnamespace
--     and p.proname in ('create_import_batch','insert_import_rows','attach_import_rows','archive_import_batch','restore_import_batch') order by 1::text;
--   -- 3. The database's own rule for activity types, before this file adds one. Expect
--   --    exactly two rows, activities and import_batches, each activity_type | text | b with
--   --    an empty rule. STOP if either has a rule or a type other than text.
--   select c.relname, a.attname, format_type(a.atttypid, a.atttypmod) as type, t.typtype, pg_get_constraintdef(k.oid) as rule
--   from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_type t on t.oid = a.atttypid
--   left join pg_constraint k on k.conrelid = c.oid and k.contype in ('c', 'f') and a.attnum = any (k.conkey)
--   where c.oid in ('public.activities'::regclass, 'public.import_batches'::regclass) and a.attname = 'activity_type';
--   -- 4. Live activities under an archived import (the new rule stops more of these; it
--   --    changes none). Expect 0. If not, stop and look at them.
--   select a.activity_id, a.import_batch_id from public.activities a join public.import_batches b on b.batch_id = a.import_batch_id
--   where b.archived and not a.archived;
--   -- 5. Counts, to compare after: 038's check 6.
--   -- 6. The activity types in use, archived rows included (the new rule covers them too).
--   --    Expect exactly these eight rows. STOP if any other type appears: the rule would
--   --    refuse it and the migration would fail. STOP too if a count differs, so we know why.
--   --      activities      call                   3
--   --      activities      email                  1
--   --      activities      event_participation  420
--   --      activities      other                  2
--   --      activities      visit                680
--   --      import_batches  event_participation   16
--   --      import_batches  other                  1
--   --      import_batches  visit                 24
--   select 'activities' as source, activity_type, count(*) from public.activities group by 1, 2
--   union all
--   select 'import_batches', activity_type, count(*) from public.import_batches group by 1, 2
--   order by 1, 2;

begin;

-- ── Activity types ──────────────────────────────────────────────────────────
-- Checked against every existing row as it is added: one outside the list fails this file.

alter table public.activities add constraint activities_activity_type_check
  check (activity_type in ('event_participation', 'visit', 'call', 'email', 'other'));
alter table public.import_batches add constraint import_batches_activity_type_check
  check (activity_type in ('event_participation', 'visit', 'call', 'email', 'other'));

-- ── Helpers (no one can call these directly) ────────────────────────────────

create function public.require_import_editor()
returns void language plpgsql security definer set search_path = '' as $fn$
begin
  -- The SQL Editor has no signed-in account: it is the owner and may go on.
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' and not public.can_edit() then
    raise exception 'Only editors and admins can change imports' using errcode = '42501';
  end if;
end;
$fn$;

-- Locks the import until the transaction ends, and refuses an archived one.
create function public.lock_live_import(p_batch_id uuid)
returns public.import_batches language plpgsql security definer set search_path = '' as $fn$
declare
  v_batch public.import_batches;
begin
  select * into v_batch from public.import_batches where batch_id = p_batch_id for update;
  if not found then raise exception 'That import no longer exists'; end if;
  if v_batch.archived then raise exception 'That import is archived. Restore it first.'; end if;
  return v_batch;
end;
$fn$;

create function public.check_import_event(p_event_id integer)
returns void language plpgsql security definer set search_path = '' as $fn$
begin
  if p_event_id is null then return; end if;
  if not exists (select 1 from public.events where event_id = p_event_id and not archived) then
    raise exception 'That event is archived or no longer exists. Choose another one.';
  end if;
  if exists (select 1 from public.events where event_id = p_event_id and category = 'school_testing_date') then
    raise exception 'That is a testing date, not an outreach event. Choose another one.';
  end if;
end;
$fn$;

create function public.add_import_event(p_name text, p_day date)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare
  v_id integer;
begin
  if char_length(btrim(p_name)) not between 1 and 200 then
    raise exception 'The event needs a name of up to 200 characters';
  end if;
  insert into public.events (fair_name, date, "time", is_scraped, external_id)
  values (btrim(p_name), p_day, time '00:00', false, 'import:' || gen_random_uuid())
  returning event_id into v_id;
  return v_id;
end;
$fn$;

-- Archives the event an import created, unless another live import or activity uses it.
create function public.archive_created_event(p_batch_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare
  v_event integer := (select created_event_id from public.import_batches where batch_id = p_batch_id);
begin
  if v_event is null
     or exists (select 1 from public.import_batches where event_id = v_event and not archived and batch_id <> p_batch_id)
     or exists (select 1 from public.activities where event_id = v_event and not archived
                                                  and import_batch_id is distinct from p_batch_id) then
    return false;
  end if;
  update public.events set archived = true where event_id = v_event and not archived;
  return found;
end;
$fn$;

create function public.archive_import_parts(p_batch_id uuid)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare
  n integer;
begin
  update public.import_batches set archived = true where batch_id = p_batch_id;
  update public.activities set archived = true where import_batch_id = p_batch_id and not archived;
  get diagnostics n = row_count;
  update public.import_rows set archived = true where batch_id = p_batch_id and not archived;
  return n;
end;
$fn$;

create or replace function public.insert_import_rows(p_batch_id uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare
  v_count integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Import rows must be a JSON array';
  end if;
  if jsonb_array_length(p_rows) > 20000 then
    raise exception 'An import is limited to 20000 rows';
  end if;
  insert into public.import_rows
    (batch_id, row_number, school_as_typed, city_as_typed, state_as_typed, school_id,
     activity_id, visitors, visitor_name)
  select p_batch_id, r.row_number, coalesce(r.school_as_typed, ''), coalesce(r.city_as_typed, ''),
         coalesce(r.state_as_typed, ''), r.school_id,
         (select a.activity_id from public.activities a
           where a.import_batch_id = p_batch_id and a.school_id = r.school_id
           order by a.archived, a.activity_id limit 1),
         r.visitors, nullif(btrim(r.visitor_name), '')
  from jsonb_to_recordset(p_rows) as r(row_number integer, school_as_typed text, city_as_typed text,
                                       state_as_typed text, school_id text, visitors integer, visitor_name text);
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

-- ── Saving, replacing, archiving, restoring a whole import ──────────────────

drop function public.create_import_batch(text, text, integer, text, date, text, integer, jsonb, jsonb, text);
-- New, at the end and optional: p_new_event_name makes the event in the same transaction;
-- p_replaces archives the import this file corrects, so the two never count together.
create function public.create_import_batch(
  p_file_name text, p_file_hash text, p_row_count integer, p_activity_type text, p_activity_date date,
  p_description text, p_event_id integer, p_schools jsonb, p_rows jsonb default null,
  p_activity_type_other text default null, p_new_event_name text default null, p_replaces uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $fn$
declare
  v_batch uuid;
  v_old public.import_batches;
  v_twin public.import_batches;
  v_event integer := p_event_id;
  v_created integer;
  v_count integer;
  v_other text := case when p_activity_type = 'other' then nullif(btrim(p_activity_type_other), '') end;
begin
  perform public.require_import_editor();
  if jsonb_typeof(p_schools) is distinct from 'array' or jsonb_array_length(p_schools) = 0 then
    raise exception 'An import batch needs at least one school';
  end if;
  if jsonb_array_length(p_schools) > 2000 then
    raise exception 'An import batch is limited to 2000 schools';
  end if;

  if p_replaces is not null then
    v_old := public.lock_live_import(p_replaces);
    v_count := public.archive_import_parts(p_replaces);
  end if;
  select * into v_twin from public.import_batches where file_hash = p_file_hash and not archived limit 1;
  if found then
    raise exception 'This file is already imported ("%", dated %). Archive or replace that import first.',
      v_twin.file_name, v_twin.activity_date using errcode = '23505';
  end if;

  if p_new_event_name is not null then
    if p_event_id is not null then raise exception 'Choose an event or name a new one, not both'; end if;
    v_created := public.add_import_event(p_new_event_name, p_activity_date);
    v_event := v_created;
  end if;
  perform public.check_import_event(v_event);

  begin
    insert into public.import_batches
      (file_name, file_hash, row_count, activity_type, activity_type_other, activity_date, description,
       event_id, created_event_id, replaces)
    values
      (p_file_name, p_file_hash, p_row_count, p_activity_type, v_other, p_activity_date,
       coalesce(p_description, ''), v_event,
       -- A corrected file keeps the event its first version created.
       coalesce(v_created, case when v_old.created_event_id = v_event then v_event end), p_replaces)
    returning batch_id into v_batch;
  exception when unique_violation then
    raise exception 'This file is being imported by someone else right now. Reload to see their import.' using errcode = '23505';
  end;

  insert into public.activities
    (school_id, activity_type, activity_type_other, date, description, event_id, import_batch_id, attendee_count)
  select s.school_id, p_activity_type, v_other, p_activity_date, coalesce(p_description, ''),
         v_event, v_batch, s.attendee_count
  from jsonb_to_recordset(p_schools) as s(school_id text, attendee_count integer);
  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(p_schools) then
    raise exception 'Expected % activities, saved %', jsonb_array_length(p_schools), v_count;
  end if;
  if p_rows is not null then
    perform public.insert_import_rows(v_batch, p_rows);
  end if;

  insert into public.import_changes (batch_id, action, new_values, activities)
  values (v_batch, 'created', jsonb_build_object('file_name', p_file_name, 'activity_date', p_activity_date,
          'activity_type', p_activity_type, 'event_id', v_event, 'replaces', p_replaces), v_count);
  if p_replaces is not null then
    perform public.archive_created_event(p_replaces);
    insert into public.import_changes (batch_id, action, new_values)
    values (p_replaces, 'replaced', jsonb_build_object('replaced_by', v_batch, 'file_name', p_file_name));
  end if;
  return v_batch;
end;
$fn$;

create or replace function public.archive_import_batch(p_batch_id uuid)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  n integer;
  v_event boolean;
begin
  perform public.require_import_editor();
  perform public.lock_live_import(p_batch_id);
  n := public.archive_import_parts(p_batch_id);
  v_event := public.archive_created_event(p_batch_id);
  insert into public.import_changes (batch_id, action, new_values, activities)
  values (p_batch_id, 'archived', jsonb_build_object('event_archived', v_event), n);
end;
$fn$;

create or replace function public.restore_import_batch(p_batch_id uuid)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  v_batch public.import_batches;
  v_twin public.import_batches;
  n integer;
begin
  perform public.require_import_editor();
  select * into v_batch from public.import_batches where batch_id = p_batch_id and archived for update;
  if not found then raise exception 'Import batch % not found or not archived', p_batch_id; end if;
  select * into v_twin from public.import_batches
   where not archived and (replaces = p_batch_id or batch_id = v_batch.replaces or file_hash = v_batch.file_hash) limit 1;
  if found then
    raise exception 'Archive "%" (dated %) first: it is the same list, and both would count.', v_twin.file_name, v_twin.activity_date;
  end if;
  update public.import_batches set archived = false where batch_id = p_batch_id;
  update public.activities set archived = false
   where import_batch_id = p_batch_id and archived and archived_at = v_batch.archived_at;
  get diagnostics n = row_count;
  update public.import_rows set archived = false
   where batch_id = p_batch_id and archived and archived_at = v_batch.archived_at;
  update public.events set archived = false
   where event_id = v_batch.created_event_id and archived and archived_at = v_batch.archived_at;
  insert into public.import_changes (batch_id, action, activities) values (p_batch_id, 'restored', n);
end;
$fn$;

-- ── Editing a whole import ──────────────────────────────────────────────────

-- p_changes holds only what changes: activity_date, activity_type, activity_type_other,
-- description, event_id (null = no event), or new_event_name (makes the event and links it).
-- p_expected is updated_at as the person saw it (null = never edited). Returns the change's id.
create function public.change_import_batch(p_batch_id uuid, p_changes jsonb, p_expected timestamptz)
returns bigint language plpgsql security definer set search_path = '' as $fn$
declare
  b public.import_batches;
  a public.import_batches;
  v_old jsonb;
  v_new jsonb;
  v_overrides jsonb;
  v_id bigint;
  n integer;
  v_bad text;
begin
  perform public.require_import_editor();
  b := public.lock_live_import(p_batch_id);
  if b.updated_at is distinct from p_expected then
    raise exception 'Someone else changed this import since you opened it. Reload to see their change.';
  end if;
  select k into v_bad from jsonb_object_keys(p_changes) k
   where k not in ('activity_date', 'activity_type', 'activity_type_other', 'description', 'event_id', 'new_event_name') limit 1;
  if found then raise exception 'An import has no field called %', v_bad; end if;

  a := b;
  if p_changes ? 'activity_date' then a.activity_date := (p_changes ->> 'activity_date')::date; end if;
  if p_changes ? 'activity_type' then a.activity_type := p_changes ->> 'activity_type'; end if;
  if p_changes ? 'activity_type_other' then a.activity_type_other := nullif(btrim(p_changes ->> 'activity_type_other'), ''); end if;
  if p_changes ? 'description' then a.description := coalesce(p_changes ->> 'description', ''); end if;
  if p_changes ? 'event_id' then a.event_id := (p_changes ->> 'event_id')::integer; end if;
  if a.activity_type is distinct from 'other' then a.activity_type_other := null; end if;
  if a.activity_date is null or a.activity_date < date '2000-01-01'
     or a.activity_date > ((now() at time zone 'America/Chicago') + interval '2 years')::date then
    raise exception 'The date must be from 2000 to 2 years ahead' using errcode = 'check_violation';
  end if;
  if p_changes ? 'new_event_name' then
    if p_changes ? 'event_id' then raise exception 'Choose an event or name a new one, not both'; end if;
    if b.created_event_id is not null then
      raise exception 'This import already created an event. Link it, or rename it on the Events page.';
    end if;
    a.created_event_id := public.add_import_event(p_changes ->> 'new_event_name', a.activity_date);
    a.event_id := a.created_event_id;
  end if;
  if a.event_id is distinct from b.event_id then
    perform public.check_import_event(a.event_id);
    if a.event_id is not null then a.link_skipped_at := null; a.link_skipped_by := null; end if;
  end if;

  -- Only the fields that really change, old and new.
  select coalesce(jsonb_object_agg(o.key, o.value), '{}'), coalesce(jsonb_object_agg(o.key, w.value), '{}') into v_old, v_new
    from jsonb_each(to_jsonb(b)) o join jsonb_each(to_jsonb(a)) w using (key)
   where o.value is distinct from w.value
     and o.key in ('activity_date', 'activity_type', 'activity_type_other', 'description', 'event_id', 'created_event_id');
  if v_new = '{}' then raise exception 'Nothing was changed'; end if;

  -- Activities edited one by one since the import: what each one had.
  select coalesce(jsonb_object_agg(x.activity_id, x.had), '{}') into v_overrides from (
    select t.activity_id, (select jsonb_object_agg(k, v) from jsonb_each(jsonb_build_object('activity_date', t.date,
             'activity_type', t.activity_type, 'activity_type_other', t.activity_type_other,
             'description', t.description, 'event_id', t.event_id)) e(k, v)
            where v_new ? k and v is distinct from v_old -> k) as had
      from public.activities t where t.import_batch_id = p_batch_id and not t.archived) x
   where x.had is not null;

  update public.import_batches set activity_date = a.activity_date, activity_type = a.activity_type,
         activity_type_other = a.activity_type_other, description = a.description, event_id = a.event_id,
         created_event_id = a.created_event_id, link_skipped_at = a.link_skipped_at, link_skipped_by = a.link_skipped_by
   where batch_id = p_batch_id;
  update public.activities set
         date = case when v_new ? 'activity_date' then a.activity_date else date end,
         activity_type = case when v_new ? 'activity_type' then a.activity_type else activity_type end,
         activity_type_other = case when v_new ? 'activity_type' or v_new ? 'activity_type_other' then a.activity_type_other else activity_type_other end,
         description = case when v_new ? 'description' then a.description else description end,
         event_id = case when v_new ? 'event_id' then a.event_id else event_id end
   where import_batch_id = p_batch_id and not archived;
  get diagnostics n = row_count;
  insert into public.import_changes (batch_id, action, old_values, new_values, old_activities, activities)
  values (p_batch_id, 'changed', v_old, v_new, v_overrides, n) returning change_id into v_id;
  return v_id;
end;
$fn$;

-- Puts back what one change to a whole import replaced, each activity's own value included.
-- Refused when a later edit touched the same fields. An event the change created is archived.
create function public.undo_import_change(p_change_id bigint)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  c public.import_changes;
  b public.import_batches;
  k text;
  n integer;
begin
  perform public.require_import_editor();
  select * into c from public.import_changes where change_id = p_change_id and action = 'changed';
  if not found then raise exception 'That change can''t be undone'; end if;
  b := public.lock_live_import(c.batch_id);
  if exists (select 1 from public.import_changes where undoes = p_change_id) then
    raise exception 'That change was already undone';
  end if;
  for k in select jsonb_object_keys(c.new_values) loop
    if to_jsonb(b) -> k is distinct from c.new_values -> k then
      raise exception 'This import was changed again after that. Undo the later change first.';
    end if;
  end loop;
  if c.old_values ? 'event_id' then perform public.check_import_event((c.old_values ->> 'event_id')::integer); end if;

  -- Only activities that still hold the change's values: a later edit to one stays.
  update public.activities t set
         date = case when c.new_values ? 'activity_date' and t.date = (c.new_values ->> 'activity_date')::date
                     then coalesce(o ->> 'activity_date', c.old_values ->> 'activity_date')::date else t.date end,
         activity_type = case when c.new_values ? 'activity_type' and t.activity_type = c.new_values ->> 'activity_type'
                     then coalesce(o ->> 'activity_type', c.old_values ->> 'activity_type') else t.activity_type end,
         activity_type_other = case when c.new_values ? 'activity_type_other' and t.activity_type_other is not distinct from c.new_values ->> 'activity_type_other'
                     then case when o ? 'activity_type_other' then o ->> 'activity_type_other' else c.old_values ->> 'activity_type_other' end else t.activity_type_other end,
         description = case when c.new_values ? 'description' and t.description = c.new_values ->> 'description'
                     then coalesce(o ->> 'description', c.old_values ->> 'description') else t.description end,
         event_id = case when c.new_values ? 'event_id' and t.event_id is not distinct from (c.new_values ->> 'event_id')::integer
                     then (case when o ? 'event_id' then o ->> 'event_id' else c.old_values ->> 'event_id' end)::integer else t.event_id end
    from (select x.activity_id, coalesce(c.old_activities -> x.activity_id::text, '{}'::jsonb) as o
            from public.activities x where x.import_batch_id = c.batch_id and not x.archived) m
   where m.activity_id = t.activity_id;
  get diagnostics n = row_count;
  update public.import_batches set
         activity_date = case when c.old_values ? 'activity_date' then (c.old_values ->> 'activity_date')::date else activity_date end,
         activity_type = case when c.old_values ? 'activity_type' then c.old_values ->> 'activity_type' else activity_type end,
         activity_type_other = case when c.old_values ? 'activity_type_other' then c.old_values ->> 'activity_type_other' else activity_type_other end,
         description = case when c.old_values ? 'description' then c.old_values ->> 'description' else description end,
         event_id = case when c.old_values ? 'event_id' then (c.old_values ->> 'event_id')::integer else event_id end
   where batch_id = c.batch_id;
  if c.new_values ? 'created_event_id' then
    perform public.archive_created_event(c.batch_id);
    update public.import_batches set created_event_id = null where batch_id = c.batch_id;
  end if;
  insert into public.import_changes (batch_id, action, old_values, new_values, activities, undoes)
  values (c.batch_id, 'undone', c.new_values, c.old_values, n, p_change_id);
end;
$fn$;

-- ── Editing one row ─────────────────────────────────────────────────────────

-- Adds p_delta visitors to an activity, so a count someone corrected by hand isn't lost.
-- No live rows left: the activity is archived. Archived, with a live row: it comes back.
create function public.sync_import_activity(p_activity_id uuid, p_delta integer)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  v_rows integer;
  v_sum integer;
begin
  select count(*), coalesce(sum(coalesce(visitors, 1)), 0) into v_rows, v_sum
    from public.import_rows where activity_id = p_activity_id and not archived;
  if v_rows = 0 then
    update public.activities set archived = true where activity_id = p_activity_id and not archived;
  else
    update public.activities set archived = false,
           attendee_count = case when archived then v_sum else greatest(1, coalesce(attendee_count, v_sum - p_delta) + p_delta) end
     where activity_id = p_activity_id and (archived or p_delta <> 0);
  end if;
end;
$fn$;

create function public.change_import_row(p_row_id bigint, p_school_id text, p_visitors integer)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  r public.import_rows;
  b public.import_batches;
  v_to uuid;
  v_had integer;
  v_has integer := coalesce(p_visitors, 1);
begin
  perform public.require_import_editor();
  select * into r from public.import_rows where row_id = p_row_id;
  if not found then raise exception 'That row no longer exists'; end if;
  b := public.lock_live_import(r.batch_id);
  select * into r from public.import_rows where row_id = p_row_id;  -- again, now nobody else can change it
  if r.archived then raise exception 'That row was removed. Restore it first.'; end if;
  if v_has not between 1 and 100000 then raise exception 'Visitors must be a whole number from 1 to 100,000'; end if;
  if not exists (select 1 from public.schools where facility_key = p_school_id and not archived) then
    raise exception 'Choose a school from the list';
  end if;
  if r.school_id is not distinct from p_school_id and r.visitors is not distinct from p_visitors then
    raise exception 'Nothing was changed';
  end if;
  v_had := coalesce(r.visitors, 1);

  if r.school_id is not distinct from p_school_id and r.activity_id is not null then
    v_to := r.activity_id;
    update public.import_rows set visitors = p_visitors where row_id = p_row_id;
    perform public.sync_import_activity(v_to, v_has - v_had);
  else
    select activity_id into v_to from public.activities
     where import_batch_id = r.batch_id and school_id = p_school_id order by archived, activity_id limit 1;
    if v_to is null then
      insert into public.activities (school_id, activity_type, activity_type_other, date, description, event_id, import_batch_id, attendee_count)
      values (p_school_id, b.activity_type, b.activity_type_other, b.activity_date, b.description, b.event_id, b.batch_id, v_has)
      returning activity_id into v_to;
      update public.import_rows set school_id = p_school_id, visitors = p_visitors, activity_id = v_to where row_id = p_row_id;
    else
      update public.import_rows set school_id = p_school_id, visitors = p_visitors, activity_id = v_to where row_id = p_row_id;
      perform public.sync_import_activity(v_to, v_has);
    end if;
    if r.activity_id is not null then perform public.sync_import_activity(r.activity_id, -v_had); end if;
  end if;
  insert into public.import_changes (batch_id, row_id, activity_id, action, old_values, new_values)
  values (r.batch_id, p_row_id, v_to, 'row_changed',
          jsonb_build_object('school_id', r.school_id, 'visitors', r.visitors),
          jsonb_build_object('school_id', p_school_id, 'visitors', p_visitors));
end;
$fn$;

create function public.set_import_row_removed(p_row_id bigint, p_removed boolean)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  r public.import_rows;
begin
  perform public.require_import_editor();
  select * into r from public.import_rows where row_id = p_row_id;
  if not found or p_removed is null then raise exception 'That row no longer exists'; end if;
  perform public.lock_live_import(r.batch_id);
  update public.import_rows set archived = p_removed where row_id = p_row_id and archived <> p_removed;
  if not found then raise exception 'That row was already %', case when p_removed then 'removed' else 'restored' end; end if;
  if r.activity_id is not null then
    perform public.sync_import_activity(r.activity_id, case when p_removed then -1 else 1 end * coalesce(r.visitors, 1));
  end if;
  insert into public.import_changes (batch_id, row_id, activity_id, action, old_values)
  values (r.batch_id, p_row_id, r.activity_id, case when p_removed then 'row_removed' else 'row_restored' end,
          jsonb_build_object('school_id', r.school_id, 'visitors', r.visitors));
end;
$fn$;

-- The same for imports saved before rows were kept (029): their activities stand in for rows.
create function public.change_import_activity(p_activity_id uuid, p_school_id text, p_visitors integer)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  t public.activities;
begin
  perform public.require_import_editor();
  select * into t from public.activities where activity_id = p_activity_id and import_batch_id is not null;
  if not found then raise exception 'That isn''t an imported activity'; end if;
  perform public.lock_live_import(t.import_batch_id);
  select * into t from public.activities where activity_id = p_activity_id;
  if exists (select 1 from public.import_rows where activity_id = p_activity_id) then
    raise exception 'This import has its rows: change the row instead';
  end if;
  if t.archived then raise exception 'That activity was removed. Restore it first.'; end if;
  if p_visitors not between 1 and 100000 then raise exception 'Visitors must be a whole number from 1 to 100,000'; end if;
  if not exists (select 1 from public.schools where facility_key = p_school_id and not archived) then
    raise exception 'Choose a school from the list';
  end if;
  if exists (select 1 from public.activities where import_batch_id = t.import_batch_id and school_id = p_school_id
                                               and activity_id <> p_activity_id and not archived) then
    raise exception 'This import already has an activity at that school: change its visitor count instead';
  end if;
  if t.school_id is not distinct from p_school_id and t.attendee_count is not distinct from p_visitors then
    raise exception 'Nothing was changed';
  end if;
  update public.activities set school_id = p_school_id, attendee_count = p_visitors where activity_id = p_activity_id;
  insert into public.import_changes (batch_id, activity_id, action, old_values, new_values)
  values (t.import_batch_id, p_activity_id, 'activity_changed',
          jsonb_build_object('school_id', t.school_id, 'attendee_count', t.attendee_count),
          jsonb_build_object('school_id', p_school_id, 'attendee_count', p_visitors));
end;
$fn$;

create function public.remove_visitor_name(p_row_id bigint)
returns void language plpgsql security definer set search_path = '' as $fn$
begin
  perform public.require_import_editor();
  -- log_import_name_removal (below) writes the log entry, without the name.
  update public.import_rows set visitor_name = null where row_id = p_row_id and visitor_name is not null;
  if not found then raise exception 'That row has no name to remove'; end if;
end;
$fn$;

-- A12: the rows come back reviewed, so a row for a school outside the import is refused.
create or replace function public.attach_import_rows(p_batch_id uuid, p_file_hash text, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare
  b public.import_batches;
  v_bad text;
  n integer;
begin
  perform public.require_import_editor();
  b := public.lock_live_import(p_batch_id);
  if b.file_hash is distinct from p_file_hash then
    raise exception 'This file is not the one that batch was imported from (its SHA-256 differs)';
  end if;
  if exists (select 1 from public.import_rows where batch_id = p_batch_id) then
    raise exception 'That batch already has its rows';
  end if;
  select x.school_id into v_bad from jsonb_to_recordset(p_rows) as x(school_id text)
   where x.school_id is not null and not exists (select 1 from public.activities a
         where a.import_batch_id = p_batch_id and a.school_id = x.school_id) limit 1;
  if found then raise exception 'School % isn''t one of this import''s schools', v_bad; end if;
  n := public.insert_import_rows(p_batch_id, p_rows);
  insert into public.import_changes (batch_id, action, new_values) values (p_batch_id, 'rows_attached', jsonb_build_object('rows', n));
  return n;
end;
$fn$;

create function public.skip_import_link(p_batch_id uuid, p_skip boolean)
returns void language plpgsql security definer set search_path = '' as $fn$
declare
  b public.import_batches;
begin
  perform public.require_import_editor();
  b := public.lock_live_import(p_batch_id);
  if b.event_id is not null then raise exception 'That list is already linked to an event'; end if;
  update public.import_batches set link_skipped_at = case when p_skip then now() end,
         link_skipped_by = case when p_skip then coalesce(auth.jwt() ->> 'email', 'database') end
   where batch_id = p_batch_id;
  insert into public.import_changes (batch_id, action)
  values (p_batch_id, case when p_skip then 'link_skipped' else 'link_unskipped' end);
end;
$fn$;

-- ── Guards on what a signed-in user writes directly (the activity panel, Settings → Archived) ──
-- Inside the functions above current_user is the owner; in a direct request it's "authenticated".

create function public.guard_import_activity()
returns trigger language plpgsql set search_path = '' as $fn$
declare
  direct boolean := current_user in ('authenticated', 'anon');
  b record;
begin
  if tg_op = 'INSERT' then
    if direct and new.import_batch_id is not null then
      raise exception 'Imported activities are only added by importing a file';
    end if;
    return new;
  end if;
  if direct and (new.import_batch_id is distinct from old.import_batch_id
                 or (old.import_batch_id is not null and new.school_id is distinct from old.school_id)) then
    raise exception 'Change this activity''s school on its import''s page';
  end if;
  if old.archived and not new.archived and new.import_batch_id is not null then
    select * into b from public.import_batches where batch_id = new.import_batch_id;
    if b.archived then
      raise exception 'This activity is part of an archived import ("%"). Restore the import instead.', b.file_name;
    end if;
    -- The import was edited while this one was archived: it comes back with the import's values.
    if b.updated_at > old.archived_at then
      new.date := b.activity_date;
      new.activity_type := b.activity_type;
      new.activity_type_other := b.activity_type_other;
      new.description := b.description;
      new.event_id := b.event_id;
    end if;
  end if;
  return new;
end;
$fn$;
create trigger guard_import_activity before insert or update on public.activities
  for each row execute function public.guard_import_activity();

-- A direct edit to an imported activity is logged; archiving or restoring it takes its rows along.
create function public.follow_import_activity()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if new.archived and not old.archived then
    update public.import_rows set archived = true where activity_id = new.activity_id and not archived;
  elsif old.archived and not new.archived then
    update public.import_rows set archived = false where activity_id = new.activity_id and archived and archived_at = old.archived_at;
  end if;
  select jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, n.value) into v_old, v_new
    from jsonb_each(to_jsonb(old)) o join jsonb_each(to_jsonb(new)) n using (key)
   where o.value is distinct from n.value and o.key not in ('updated_at', 'updated_by', 'archived_at', 'archived_by');
  if v_new is not null then
    insert into public.import_changes (batch_id, activity_id, action, old_values, new_values)
    values (new.import_batch_id, new.activity_id, 'activity_changed', v_old, v_new);
  end if;
  return null;
end;
$fn$;
create trigger follow_import_activity after update on public.activities
  for each row when (new.import_batch_id is not null and current_user = 'authenticated')
  execute function public.follow_import_activity();

create function public.log_import_name_removal()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  insert into public.import_changes (batch_id, row_id, activity_id, action) values (new.batch_id, new.row_id, new.activity_id, 'name_removed');
  return null;
end;
$fn$;
create trigger log_import_name_removal after update on public.import_rows
  for each row when (old.visitor_name is not null and new.visitor_name is null)
  execute function public.log_import_name_removal();

-- ── Grants ──────────────────────────────────────────────────────────────────

revoke insert, update on public.import_batches, public.import_rows from authenticated;
grant update (visitor_name) on public.import_rows to authenticated;  -- until 045

do $grants$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'require_import_editor', 'lock_live_import', 'check_import_event', 'add_import_event', 'archive_created_event',
    'archive_import_parts', 'insert_import_rows', 'sync_import_activity', 'guard_import_activity',
    'follow_import_activity', 'log_import_name_removal', 'create_import_batch', 'archive_import_batch',
    'restore_import_batch', 'change_import_batch', 'undo_import_change', 'change_import_row',
    'set_import_row_removed', 'change_import_activity', 'remove_visitor_name', 'attach_import_rows', 'skip_import_link')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'create_import_batch', 'archive_import_batch', 'restore_import_batch', 'change_import_batch', 'undo_import_change',
    'change_import_row', 'set_import_row_removed', 'change_import_activity', 'remove_visitor_name',
    'attach_import_rows', 'skip_import_link')
  loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$grants$;

commit;
notify pgrst, 'reload schema';

-- AFTER APPLYING (read-only).
--   -- 1. Expect check 5's numbers, unchanged.
--   -- 2. Expect check 6's eight rows, unchanged.
--   -- 3. The two rules are in place and were checked against every row. Expect two rows,
--   --    both validated true:
--   --      activities      activities_activity_type_check      true  CHECK ((activity_type = ANY (ARRAY['event_participation'::text, 'visit'::text, 'call'::text, 'email'::text, 'other'::text])))
--   --      import_batches  import_batches_activity_type_check  true  CHECK ((activity_type = ANY (ARRAY['event_participation'::text, 'visit'::text, 'call'::text, 'email'::text, 'other'::text])))
--   select conrelid::regclass, conname, convalidated, pg_get_constraintdef(oid) from pg_constraint
--   where conname in ('activities_activity_type_check', 'import_batches_activity_type_check') order by 1::text;


-- ============================================================================
-- TEST (after applying). One block; run it whole. It makes two test accounts, schools,
-- events and imports, and ends with an exception so EVERYTHING it did is rolled back (the
-- exception is expected). Its message gives the counts and prints any line that isn't a
-- PASS. Expect 67 PASS, 0 FAIL.
-- ============================================================================
/*
do $test$
declare
  e uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  editor_claims text; viewer_claims text;
  res text[] := '{}'; pass integer; fail integer;
  st text; k1 text; k2 text; k3 text; ev integer; ev_test integer;
  b uuid; b2 uuid; b3 uuid; a1 uuid; a2 uuid; r1 bigint; r2 bigint; r3 bigint; c1 bigint; c2 bigint; c3 bigint;
  r record; n integer;
  h1 text := md5('test040-1') || md5('test040-1'); h2 text := md5('test040-2') || md5('test040-2');
  h3 text := md5('test040-3') || md5('test040-3'); h4 text := md5('test040-4') || md5('test040-4');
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
  editor_claims := json_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test040-editor@example.invalid')::text;
  viewer_claims := json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal1', 'email', 'test040-viewer@example.invalid')::text;
  insert into public.user_roles (user_id, email, role) values
    (e, 'test040-editor@example.invalid', 'editor'), (v, 'test040-viewer@example.invalid', 'viewer');
  select min(state_code) into st from public.state;
  k1 := 'TEST040-' || gen_random_uuid(); k2 := 'TEST040-' || gen_random_uuid(); k3 := 'TEST040-' || gen_random_uuid();
  insert into public.schools (facility_key, name, state_code) values (k1, 'TEST 040 one', st), (k2, 'TEST 040 two', st), (k3, 'TEST 040 three', st);
  insert into public.events (fair_name, date, is_scraped) values ('TEST 040 event', '2026-10-01', false) returning event_id into ev;
  insert into public.events (fair_name, date, is_scraped, category) values ('TEST 040 exam', '2026-10-01', false, 'school_testing_date') returning event_id into ev_test;

  -- 1. Saving, with the arguments the app on main sends.
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  b := public.create_import_batch(p_file_name => 'TEST 040 a.xlsx', p_file_hash => h1, p_row_count => 3, p_activity_type => 'event_participation',
    p_activity_date => '2026-10-01', p_description => 'd', p_event_id => null,
    p_schools => jsonb_build_array(jsonb_build_object('school_id', k1, 'attendee_count', 3), jsonb_build_object('school_id', k2, 'attendee_count', 1)),
    p_rows => jsonb_build_array(
      jsonb_build_object('row_number', 1, 'school_as_typed', 'one', 'school_id', k1, 'visitors', 2, 'visitor_name', 'Jane Testperson'),
      jsonb_build_object('row_number', 2, 'school_as_typed', 'one', 'school_id', k1, 'visitors', null),
      jsonb_build_object('row_number', 3, 'school_as_typed', 'two', 'school_id', k2, 'visitors', 1)), p_activity_type_other => null);
  select activity_id into a1 from public.activities where import_batch_id = b and school_id = k1;
  select activity_id into a2 from public.activities where import_batch_id = b and school_id = k2;
  select row_id into r1 from public.import_rows where batch_id = b and row_number = 1;
  select row_id into r2 from public.import_rows where batch_id = b and row_number = 2;
  select row_id into r3 from public.import_rows where batch_id = b and row_number = 3;
  res := res || pg_temp.ok('1 the current app''s call saves the import, two activities and three rows, stamped', a1 is not null and a2 is not null and r3 is not null
    and (select created_by = 'test040-editor@example.invalid' from public.import_batches where batch_id = b));
  res := res || pg_temp.no('1b A13: the same file again is refused, clearly', format('select public.create_import_batch(%L, %L, 1, %L, %L, %L, null, %L)',
    'copy.xlsx', h1, 'visit', '2026-10-02', '', jsonb_build_array(jsonb_build_object('school_id', k1, 'attendee_count', 1))), 'already imported ("TEST 040 a.xlsx"');

  -- 2. C06: nothing around the functions.
  res := res || pg_temp.no('2 a row can''t be moved to another import', format('update public.import_rows set batch_id = gen_random_uuid() where row_id = %s', r1), 'permission denied');
  res := res || pg_temp.no('2b a row can''t be edited directly', format('update public.import_rows set visitors = 9 where row_id = %s', r1), 'permission denied');
  res := res || pg_temp.no('2c a row can''t be added directly', format('insert into public.import_rows (batch_id, row_number) values (%L, 9)', b), 'permission denied');
  res := res || pg_temp.no('2d an import can''t be edited directly', format('update public.import_batches set activity_date = ''2026-01-01'' where batch_id = %L', b), 'permission denied');
  res := res || pg_temp.no('2e an activity can''t be added to an import directly', format('insert into public.activities (school_id, activity_type, date, import_batch_id) values (%L, %L, %L, %L)', k3, 'visit', '2026-10-01', b), 'only added by importing');
  res := res || pg_temp.no('2f an imported activity can''t leave its import', format('update public.activities set import_batch_id = null where activity_id = %L', a1), 'its import');
  res := res || pg_temp.no('2g the helpers can''t be called', format('select public.archive_import_parts(%L)', b), 'permission denied');

  -- 3. E1: the whole import, one activity having its own description.
  update public.activities set description = 'mine' where activity_id = a2;
  res := res || pg_temp.ok('3 an edit in the activity panel is logged', (select count(*) = 1 from public.import_changes where activity_id = a2 and action = 'activity_changed' and new_values ->> 'description' = 'mine'));
  c1 := public.change_import_batch(b, '{"activity_date": "2026-01-20", "description": "all"}', null);
  res := res || pg_temp.ok('3b the import and both activities change together', (select activity_date = '2026-01-20' and description = 'all' from public.import_batches where batch_id = b)
    and (select count(*) = 2 and bool_and(date = '2026-01-20' and description = 'all' and updated_by = 'test040-editor@example.invalid') from public.activities where import_batch_id = b));
  res := res || pg_temp.ok('3c logged with who, old and new', (select old_values ->> 'activity_date' = '2026-10-01' and new_values ->> 'activity_date' = '2026-01-20' and activities = 2
    and changed_by = 'test040-editor@example.invalid' from public.import_changes where change_id = c1));
  res := res || pg_temp.no('3d an edit from an out-of-date page is refused', format('select public.change_import_batch(%L, %L, null)', b, '{"description": "z"}'), 'Someone else changed');
  perform public.undo_import_change(c1);
  res := res || pg_temp.ok('3e undo gives each activity its own old value back', (select date = '2026-10-01' and description = 'd' from public.activities where activity_id = a1)
    and (select date = '2026-10-01' and description = 'mine' from public.activities where activity_id = a2));
  res := res || pg_temp.no('3f the same change can''t be undone twice', format('select public.undo_import_change(%s)', c1), 'already undone');
  select updated_at into r from public.import_batches where batch_id = b;
  res := res || pg_temp.no('3g a date before 2000 is refused', format('select public.change_import_batch(%L, %L, %L)', b, '{"activity_date": "0022-10-01"}', r.updated_at), 'must be from 2000');
  res := res || pg_temp.no('3h a field that isn''t editable is refused', format('select public.change_import_batch(%L, %L, %L)', b, '{"file_hash": "x"}', r.updated_at), 'no field called');
  res := res || pg_temp.no('3i "Other" needs its text', format('select public.change_import_batch(%L, %L, %L)', b, '{"activity_type": "other"}', r.updated_at), 'activity_type');
  c1 := public.change_import_batch(b, '{"activity_type": "other", "activity_type_other": "Panel"}', r.updated_at);
  res := res || pg_temp.ok('3j "Other" with its text reaches the activities', (select bool_and(activity_type = 'other' and activity_type_other = 'Panel') from public.activities where import_batch_id = b));
  perform public.undo_import_change(c1);
  -- The types come from the tables' own rule, on every way in.
  res := res || pg_temp.no('3k an unknown type is refused when an import is changed', format('select public.change_import_batch(%L, %L, %L)', b, '{"activity_type": "party"}', r.updated_at), 'import_batches_activity_type_check');
  res := res || pg_temp.no('3l and when importing', format('select public.create_import_batch(%L, %L, 1, %L, %L, %L, null, %L)',
    'TEST 040 party.xlsx', md5('test040-party') || md5('test040-party'), 'vist', '2026-10-01', '', jsonb_build_array(jsonb_build_object('school_id', k3, 'attendee_count', 1))), 'activity_type_check');
  res := res || pg_temp.no('3m and on a logged contact', format('insert into public.activities (school_id, activity_type, date) values (%L, %L, %L)', k3, '', '2026-10-01'), 'activities_activity_type_check');
  reset role;
  res := res || pg_temp.no('3n the SQL Editor can''t write one either', format('insert into public.activities (school_id, activity_type, date) values (%L, %L, %L)', k3, 'Visit', '2026-10-01'), 'activities_activity_type_check');
  res := res || pg_temp.no('3o nor into an import', format('update public.import_batches set activity_type = %L where batch_id = %L', 'meeting', b), 'import_batches_activity_type_check');
  set local role authenticated;
  begin
    with t (x) as (values ('event_participation'), ('visit'), ('call'), ('email'), ('other'))
    insert into public.activities (school_id, activity_type, activity_type_other, date)
    select k3, x, case when x = 'other' then 'TEST 040' end, '2026-10-01' from t;
  exception when check_violation then null;  -- 3p then fails
  end;
  res := res || pg_temp.ok('3p each of the five types is accepted', (select count(distinct activity_type) = 5 from public.activities where school_id = k3 and import_batch_id is null));
  reset role;

  -- 4. A correction by the database owner (039) can't be undone.
  insert into public.import_changes (batch_id, action, old_values, new_values) values (b, 'corrected', '{"activity_date": "0022-10-01"}', '{"activity_date": "2026-10-01"}') returning change_id into c2;
  set local role authenticated;
  res := res || pg_temp.no('4 a correction can''t be undone', format('select public.undo_import_change(%s)', c2), 'can''t be undone');

  -- 5. L1 and L2: link, skip, create.
  c2 := public.change_import_batch(b, jsonb_build_object('event_id', ev), r.updated_at);
  res := res || pg_temp.ok('5 linking sets the import and its activities together', (select event_id = ev from public.import_batches where batch_id = b) and (select bool_and(event_id = ev) from public.activities where import_batch_id = b));
  perform public.undo_import_change(c2);
  res := res || pg_temp.ok('5b undone on both', (select event_id is null from public.import_batches where batch_id = b) and (select bool_and(event_id is null) from public.activities where import_batch_id = b));
  res := res || pg_temp.no('5c a testing date can''t be linked', format('select public.change_import_batch(%L, %L, %L)', b, jsonb_build_object('event_id', ev_test), r.updated_at), 'testing date');
  perform public.skip_import_link(b, true);
  res := res || pg_temp.ok('5d a skip is remembered, with who', (select link_skipped_at is not null and link_skipped_by = 'test040-editor@example.invalid' from public.import_batches where batch_id = b));
  perform public.skip_import_link(b, false);
  res := res || pg_temp.ok('5e and taken back', (select link_skipped_at is null from public.import_batches where batch_id = b));
  perform public.skip_import_link(b, true);
  c3 := public.change_import_batch(b, '{"new_event_name": "TEST 040 new fair"}', r.updated_at);
  res := res || pg_temp.ok('5f creating an event dates it like the import, links it and ends the skip', (select count(*) = 1 from public.events x join public.import_batches i on i.event_id = x.event_id and i.created_event_id = x.event_id
    where i.batch_id = b and i.link_skipped_at is null and x.fair_name = 'TEST 040 new fair' and x.date = '2026-10-01') and (select bool_and(event_id is not null) from public.activities where import_batch_id = b));
  perform public.undo_import_change(c3);
  res := res || pg_temp.ok('5g undoing it archives the event it created', (select archived from public.events where fair_name = 'TEST 040 new fair') and (select event_id is null and created_event_id is null from public.import_batches where batch_id = b));

  -- 6. One row. Rows 1 and 2 feed the same activity (2 + blank = 3 visitors).
  perform public.change_import_row(r1, k1, 5);
  res := res || pg_temp.ok('6 2 to 5 visitors on one row makes 3 into 6', (select attendee_count = 6 from public.activities where activity_id = a1));
  perform public.change_import_row(r1, k3, 5);
  res := res || pg_temp.ok('6b a row moved to another school takes its visitors along', (select attendee_count = 1 from public.activities where activity_id = a1)
    and (select attendee_count = 5 and date = '2026-10-01' and not archived from public.activities where import_batch_id = b and school_id = k3));
  perform public.set_import_row_removed(r1, true);
  res := res || pg_temp.ok('6c removing an activity''s only row archives the activity', (select archived from public.activities where import_batch_id = b and school_id = k3));
  perform public.set_import_row_removed(r2, true);
  perform public.set_import_row_removed(r2, false);
  perform public.set_import_row_removed(r1, false);
  res := res || pg_temp.ok('6d restoring the rows brings both back as they were', (select not archived and attendee_count = 1 from public.activities where activity_id = a1)
    and (select not archived and attendee_count = 5 from public.activities where import_batch_id = b and school_id = k3));
  res := res || pg_temp.no('6e a visitor count of 0 is refused', format('select public.change_import_row(%s, %L, 0)', r1, k3), 'whole number');
  update public.activities set archived = true where activity_id = a2;
  res := res || pg_temp.ok('6f archiving an activity from its school page removes its row', (select archived from public.import_rows where row_id = r3));
  update public.activities set archived = false where activity_id = a2;
  res := res || pg_temp.ok('6g and restoring it brings the row back', (select not archived from public.import_rows where row_id = r3));
  perform public.remove_visitor_name(r1);
  res := res || pg_temp.ok('6h a removed name is gone, and logged without it', (select visitor_name is null from public.import_rows where row_id = r1)
    and (select count(*) = 1 from public.import_changes where row_id = r1 and action = 'name_removed')
    and not exists (select 1 from public.import_changes c where c.batch_id = b and c::text ilike '%Testperson%'));

  -- 7. The whole import, with the event it created (A06).
  b2 := public.create_import_batch(p_file_name => 'TEST 040 b.xlsx', p_file_hash => h2, p_row_count => 1, p_activity_type => 'event_participation', p_activity_date => '2026-11-01', p_description => '',
    p_event_id => null, p_schools => jsonb_build_array(jsonb_build_object('school_id', k1, 'attendee_count', 1), jsonb_build_object('school_id', k2, 'attendee_count', 1)),
    p_rows => jsonb_build_array(jsonb_build_object('row_number', 1, 'school_id', k1)), p_new_event_name => 'TEST 040 upload event');
  select event_id into ev from public.events where fair_name = 'TEST 040 upload event';
  update public.activities set archived = true where import_batch_id = b2 and school_id = k2;
  reset role;  -- that one was archived earlier, on its own
  perform set_config('request.jwt.claims', '', true);
  update public.activities set archived_at = '2026-01-01' where import_batch_id = b2 and school_id = k2;
  perform set_config('request.jwt.claims', editor_claims, true);
  set local role authenticated;
  perform public.archive_import_batch(b2);
  res := res || pg_temp.ok('7 archiving an import archives its activities, rows and the event it created', (select bool_and(archived) from public.activities where import_batch_id = b2)
    and (select bool_and(archived) from public.import_rows where batch_id = b2) and (select archived from public.events where event_id = ev));
  res := res || pg_temp.no('7b one activity can''t come back alone', format('update public.activities set archived = false where import_batch_id = %L and school_id = %L', b2, k1), 'Restore the import instead');
  res := res || pg_temp.no('7c an archived import can''t be edited', format('select public.change_import_batch(%L, %L, null)', b2, '{"description": "z"}'), 'is archived');
  perform public.restore_import_batch(b2);
  res := res || pg_temp.ok('7d restoring brings back the event, the row and what was archived with it, not the one archived before', (select not archived from public.events where event_id = ev)
    and (select bool_and(not archived) from public.import_rows where batch_id = b2) and (select count(*) filter (where archived) = 1 and count(*) = 2 from public.activities where import_batch_id = b2));
  insert into public.activities (school_id, activity_type, date, event_id) values (k3, 'visit', '2026-11-01', ev) returning activity_id into a1;
  perform public.archive_import_batch(b2);
  res := res || pg_temp.ok('7e the event stays when another activity uses it', (select not archived from public.events where event_id = ev));
  perform public.restore_import_batch(b2);
  update public.activities set archived = true where activity_id = a1;

  -- 8. Replace with a corrected file: one step, never counted twice.
  b3 := public.create_import_batch(p_file_name => 'TEST 040 b fixed.xlsx', p_file_hash => h3, p_row_count => 1, p_activity_type => 'event_participation', p_activity_date => '2026-11-01', p_description => '',
    p_event_id => ev, p_schools => jsonb_build_array(jsonb_build_object('school_id', k2, 'attendee_count', 4)), p_rows => '[]', p_replaces => b2);
  res := res || pg_temp.ok('8 replacing archives the old import, keeps the shared event, and counts once', (select archived from public.import_batches where batch_id = b2)
    and (select not archived and created_event_id = ev from public.import_batches where batch_id = b3) and (select not archived from public.events where event_id = ev)
    and (select count(*) = 1 from public.activities where import_batch_id in (b2, b3) and not archived));
  res := res || pg_temp.no('8b the replaced one can''t come back beside it', format('select public.restore_import_batch(%L)', b2), 'both would count');
  res := res || pg_temp.no('8c a failed replacement changes nothing', format('select public.create_import_batch(p_file_name => %L, p_file_hash => %L, p_row_count => 1, p_activity_type => %L, p_activity_date => %L, p_description => %L, p_event_id => null, p_schools => %L, p_replaces => %L)',
    'x', h4, 'visit', '2026-11-01', '', '[{"school_id": "no such school", "attendee_count": 1}]', b3), 'foreign key');
  res := res || pg_temp.ok('8d the import it would have replaced is still live', (select not archived from public.import_batches where batch_id = b3));

  -- 9. Rows for an import saved without them, and that import's activities (A12).
  b2 := public.create_import_batch('TEST 040 c.xlsx', h4, 1, 'visit', '2026-11-02', '', null, jsonb_build_array(jsonb_build_object('school_id', k1, 'attendee_count', 2)));
  select activity_id into a1 from public.activities where import_batch_id = b2;
  perform public.change_import_activity(a1, k2, 7);
  res := res || pg_temp.ok('9 an activity with no rows is changed directly, and logged', (select school_id = k2 and attendee_count = 7 from public.activities where activity_id = a1)
    and (select count(*) = 1 from public.import_changes where activity_id = a1 and action = 'activity_changed'));
  res := res || pg_temp.no('9b another file is refused', format('select public.attach_import_rows(%L, %L, %L)', b2, h1, '[]'), 'not the one');
  res := res || pg_temp.no('9c a school the import doesn''t have is refused', format('select public.attach_import_rows(%L, %L, %L)', b2, h4, jsonb_build_array(jsonb_build_object('row_number', 1, 'school_id', k3))), 'isn''t one of this import''s schools');
  n := public.attach_import_rows(b2, h4, jsonb_build_array(jsonb_build_object('row_number', 1, 'school_id', k2, 'visitors', 7), jsonb_build_object('row_number', 2, 'school_id', null)));
  res := res || pg_temp.ok('9d reviewed rows are attached', n = 2 and (select activity_id = a1 from public.import_rows where batch_id = b2 and row_number = 1));

  -- 10. A viewer reads the import and its log, and changes nothing.
  perform set_config('request.jwt.claims', viewer_claims, true);
  for r in select * from (values
      ('save', format('select public.create_import_batch(%L, %L, 1, %L, %L, %L, null, %L)', 'v', md5('v') || md5('v'), 'visit', '2026-10-01', '', jsonb_build_array(jsonb_build_object('school_id', k1, 'attendee_count', 1)))),
      ('edit', format('select public.change_import_batch(%L, %L, null)', b2, '{"description": "z"}')),
      ('undo', format('select public.undo_import_change(%s)', c2)),
      ('change a row', format('select public.change_import_row(%s, %L, 1)', r2, k1)),
      ('remove a row', format('select public.set_import_row_removed(%s, true)', r2)),
      ('change an activity', format('select public.change_import_activity(%L, %L, 1)', a1, k1)),
      ('remove a name', format('select public.remove_visitor_name(%s)', r2)),
      ('attach rows', format('select public.attach_import_rows(%L, %L, %L)', b2, h4, '[]')),
      ('skip', format('select public.skip_import_link(%L, true)', b2)),
      ('archive', format('select public.archive_import_batch(%L)', b2)),
      ('restore', format('select public.restore_import_batch(%L)', b2))) as x(what, q) loop
    res := res || pg_temp.no('10 a viewer can''t ' || r.what, r.q, 'Only editors');
  end loop;
  res := res || pg_temp.ok('10b a viewer sees imports and the log, never rows', (select count(*) > 0 from public.import_batches where batch_id = b)
    and (select count(*) > 0 from public.import_changes where batch_id = b) and (select count(*) = 0 from public.import_rows));
  reset role;
  res := res || pg_temp.ok('11 signed-out visitors can call none of this', (select count(*) = 22 and bool_and(not has_function_privilege('anon', p.oid, 'execute')) from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('require_import_editor', 'lock_live_import', 'check_import_event', 'add_import_event', 'archive_created_event', 'archive_import_parts', 'insert_import_rows', 'sync_import_activity',
      'guard_import_activity', 'follow_import_activity', 'log_import_name_removal', 'create_import_batch', 'archive_import_batch', 'restore_import_batch', 'change_import_batch', 'undo_import_change',
      'change_import_row', 'set_import_row_removed', 'change_import_activity', 'remove_visitor_name', 'attach_import_rows', 'skip_import_link')));
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select count(*) filter (where x like 'PASS%'), count(*) filter (where x is null or x not like 'PASS%') into pass, fail from unnest(res) as x;
  raise exception 'TEST 040 finished: % PASS, % FAIL. Everything above was rolled back.%', pass, fail,
    coalesce(E'\n' || (select string_agg(coalesce(x, 'FAIL: a check gave no answer'), E'\n') from unnest(res) as x where x is null or x not like 'PASS%'), '');
end
$test$;
*/


-- ============================================================================
-- REVERSE. Deploy the app from before Phase 4 first; if 045 is applied, run its REVERSE too.
-- It keeps every import, row and log entry, lifts the activity-type rule, and puts back the
-- five functions exactly as 029 and 030 made them, with their grants, so it runs on its own.
-- ============================================================================
/*
begin;
alter table public.activities drop constraint activities_activity_type_check;
alter table public.import_batches drop constraint import_batches_activity_type_check;
drop trigger guard_import_activity on public.activities;
drop trigger follow_import_activity on public.activities;
drop trigger log_import_name_removal on public.import_rows;
drop function public.guard_import_activity();
drop function public.follow_import_activity();
drop function public.log_import_name_removal();
drop function public.create_import_batch(text, text, integer, text, date, text, integer, jsonb, jsonb, text, text, uuid);
drop function public.change_import_batch(uuid, jsonb, timestamptz);
drop function public.undo_import_change(bigint);
drop function public.change_import_row(bigint, text, integer);
drop function public.set_import_row_removed(bigint, boolean);
drop function public.change_import_activity(uuid, text, integer);
drop function public.remove_visitor_name(bigint);
drop function public.skip_import_link(uuid, boolean);
drop function public.sync_import_activity(uuid, integer);
drop function public.archive_created_event(uuid);
drop function public.archive_import_parts(uuid);
drop function public.add_import_event(text, date);
drop function public.check_import_event(integer);
drop function public.lock_live_import(uuid);
drop function public.require_import_editor();
grant insert, update on public.import_batches, public.import_rows to authenticated;

create or replace function public.insert_import_rows(p_batch_id uuid, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_count integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Import rows must be a JSON array';
  end if;
  if jsonb_array_length(p_rows) > 20000 then
    raise exception 'An import is limited to 20000 rows';
  end if;
  insert into public.import_rows
    (batch_id, row_number, school_as_typed, city_as_typed, state_as_typed, school_id,
     activity_id, visitors, visitor_name)
  select p_batch_id, r.row_number, coalesce(r.school_as_typed, ''), coalesce(r.city_as_typed, ''),
         coalesce(r.state_as_typed, ''), r.school_id,
         (select a.activity_id from public.activities a
           where a.import_batch_id = p_batch_id and a.school_id = r.school_id
           order by a.activity_id limit 1),
         r.visitors, nullif(btrim(r.visitor_name), '')
  from jsonb_to_recordset(p_rows) as r(row_number integer, school_as_typed text, city_as_typed text,
                                       state_as_typed text, school_id text, visitors integer, visitor_name text);
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

create or replace function public.attach_import_rows(p_batch_id uuid, p_file_hash text, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_hash text;
begin
  select file_hash into v_hash from public.import_batches where batch_id = p_batch_id and not archived;
  if not found then
    raise exception 'Import batch % not found or archived', p_batch_id;
  end if;
  if v_hash is distinct from p_file_hash then
    raise exception 'This file is not the one that batch was imported from (its SHA-256 differs)';
  end if;
  -- Only editors can see rows, so this check sees them all.
  if exists (select 1 from public.import_rows where batch_id = p_batch_id) then
    raise exception 'That batch already has its rows';
  end if;
  return public.insert_import_rows(p_batch_id, p_rows);
end;
$fn$;

create or replace function public.archive_import_batch(p_batch_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  ts timestamptz := now();
  who text := coalesce(auth.jwt() ->> 'email', 'database');
begin
  update public.import_batches
     set archived = true, archived_at = ts, archived_by = who
   where batch_id = p_batch_id and not archived;
  if not found then
    raise exception 'Import batch % not found or already archived', p_batch_id;
  end if;
  update public.activities
     set archived = true, archived_at = ts, archived_by = who
   where import_batch_id = p_batch_id and not archived;
  update public.import_rows
     set archived = true, archived_at = ts, archived_by = who
   where batch_id = p_batch_id and not archived;
end;
$fn$;

create or replace function public.restore_import_batch(p_batch_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  ts timestamptz;
begin
  select archived_at into ts from public.import_batches
   where batch_id = p_batch_id and archived;
  if not found then
    raise exception 'Import batch % not found or not archived', p_batch_id;
  end if;
  update public.activities
     set archived = false
   where import_batch_id = p_batch_id and archived and archived_at = ts;
  update public.import_rows
     set archived = false
   where batch_id = p_batch_id and archived and archived_at = ts;
  update public.import_batches set archived = false where batch_id = p_batch_id;
end;
$fn$;

create function public.create_import_batch(
  p_file_name text,
  p_file_hash text,
  p_row_count integer,
  p_activity_type text,
  p_activity_date date,
  p_description text,
  p_event_id integer,
  p_schools jsonb,
  p_rows jsonb default null,
  p_activity_type_other text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_batch uuid;
  v_count integer;
  -- Kept only for "other"; require_other_text refuses "other" without it.
  v_other text := case when p_activity_type = 'other' then nullif(btrim(p_activity_type_other), '') end;
begin
  -- As 022: the same checks, in the same order, with the same messages.
  if jsonb_typeof(p_schools) is distinct from 'array' or jsonb_array_length(p_schools) = 0 then
    raise exception 'An import batch needs at least one school';
  end if;
  if jsonb_array_length(p_schools) > 2000 then
    raise exception 'An import batch is limited to 2000 schools';
  end if;

  insert into public.import_batches
    (file_name, file_hash, row_count, activity_type, activity_type_other, activity_date, description, event_id)
  values
    (p_file_name, p_file_hash, p_row_count, p_activity_type, v_other, p_activity_date,
     coalesce(p_description, ''), p_event_id)
  returning batch_id into v_batch;

  insert into public.activities
    (school_id, activity_type, activity_type_other, date, description, event_id, import_batch_id, attendee_count)
  select s.school_id, p_activity_type, v_other, p_activity_date, coalesce(p_description, ''),
         p_event_id, v_batch, s.attendee_count
  from jsonb_to_recordset(p_schools) as s(school_id text, attendee_count integer);

  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(p_schools) then
    raise exception 'Expected % activities, saved %', jsonb_array_length(p_schools), v_count;
  end if;

  -- As 029: the file's rows, when given.
  if p_rows is not null then
    perform public.insert_import_rows(v_batch, p_rows);
  end if;
  return v_batch;
end;
$fn$;

revoke all on function public.insert_import_rows(uuid, jsonb), public.attach_import_rows(uuid, text, jsonb),
  public.archive_import_batch(uuid), public.restore_import_batch(uuid),
  public.create_import_batch(text, text, integer, text, date, text, integer, jsonb, jsonb, text) from public, anon;
grant execute on function public.insert_import_rows(uuid, jsonb), public.attach_import_rows(uuid, text, jsonb),
  public.archive_import_batch(uuid), public.restore_import_batch(uuid),
  public.create_import_batch(text, text, integer, text, date, text, integer, jsonb, jsonb, text) to authenticated;
commit;

notify pgrst, 'reload schema';
*/


-- ============================================================================
-- Checked before applying (paste the BEFORE APPLYING outputs here, inside a comment)
-- ============================================================================
/*
Applied to production on Dec 14, 2026 (SQL Editor, by Ferannn-TDE).
BEFORE 1: import_changes          expected: import_changes
BEFORE 2: five rows, all prosecdef false, md5 and md5_no_cr both equal to the fingerprint:
          archive_import_batch(uuid) 72e8b903ecb7eb06a6fd195f18e4e5ed;
          attach_import_rows(uuid,text,jsonb) a8b01f2a03fb8a4e754178395aa21440;
          create_import_batch(text,text,integer,text,date,text,integer,jsonb,jsonb,text) da4e5b16934cba8b1fc82fc5917719d1;
          insert_import_rows(uuid,jsonb) 7446c13871aede12a1359b66fe065830;
          restore_import_batch(uuid) 3ef9e3def69feec09197e68717726f9b
          expected: those five, prosecdef false, md5 or md5_no_cr matching
BEFORE 3: activities activity_type text b, no rule; import_batches activity_type text b, no rule
          expected: exactly those two rows, empty rule
BEFORE 4: no rows          expected: no rows
BEFORE 5: activities 1106, batches 41, import_rows 1571, newest_edit 2026-12-14 20:05:05.210125+00
          expected: 1106, 41, import_rows as after 038 (1571); newest_edit: record
BEFORE 6: activities call 3, email 1, event_participation 420, other 2, visit 680;
          import_batches event_participation 16, other 1, visit 24          expected: exactly those eight
Migration: no error. (Generic "destructive operations" warning naming nothing; confirmed after the
          editor's full text matched the file, its single drop being the 10-argument create_import_batch.)
TEST: TEST 040 finished: 67 PASS, 0 FAIL. Everything above was rolled back.          expected: 67 PASS, 0 FAIL
AFTER 1: 1106, 41, 1571, 2026-12-14 20:05:05.210125+00          expected: the same as BEFORE 5
AFTER 2: the same eight rows as BEFORE 6          expected: the same eight rows
AFTER 3: activities activities_activity_type_check true; import_batches import_batches_activity_type_check true;
          each CHECK ((activity_type = ANY (ARRAY['event_participation'::text, 'visit'::text, 'call'::text, 'email'::text, 'other'::text])))
          expected: exactly those two rows, convalidated true, that definition

Tested locally on Dec 14, 2026, on a Postgres with production's columns, NOT NULLs, foreign
keys and trigger bodies: TEST 67 PASS, 0 FAIL; 15 rules broken on purpose, each caught;
REVERSE gives back the five functions with the fingerprints in check 2, and this file can
be applied again after it.
*/
