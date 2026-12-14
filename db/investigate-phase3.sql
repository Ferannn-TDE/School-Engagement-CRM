-- Phase 3, the numbers contract: each number that changes, worked out both ways.
--
-- READ-ONLY. Every statement is one SELECT; nothing is written, locked or created.
-- Use: SQL Editor, production. Select ONE block (from its "with" to its ";") and run it,
-- then send back the result with its P-number. The editor shows only the last result when
-- the whole file is run at once.
--
-- current = the rule before Phase 3. proposed = the rule in docs/numbers.md, built in Phase 3.
-- Run on production 2026-12-13, 23:42 Central (docs/numbers.md, section 12): only P03 and P08
-- change anything that day. The "Expect" lines say which way a figure can move; everywhere
-- else the two columns were equal.
-- Run the blocks on the same day, outside an import or a scraper run. The results hold
-- counts, dates and county names only: no people, no emails, no student counts.
--
-- It follows the app's loading rules: archived rows are left out; a person belongs to their
-- contacts row's school, else staff.school_worked_at; "listed" = a school that isn't archived.
-- Checked on a throwaway Postgres with made-up rows before being sent.

-- ============================================================================
-- P00 | Ground facts the other blocks rest on
-- No rule changes here. Expect: listed_schools = flagged_active (then "active schools" has
-- one meaning), other_state = 0 and people_no_listed_school = 0 (else IL + MO can't equal All).
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
links as (select staff_id, max(school_id) as sid from public.contacts where not archived group by staff_id),
ppl as (
  select coalesce(l.sid, s.school_worked_at) as sid, coalesce(s.is_active, true) as active, s.updated_at,
         regexp_replace(coalesce(s.email, ''), '^\s+|\s+$', '', 'g') as email
  from public.staff s left join links l using (staff_id) where not s.archived
)
select t.today as chicago_day, (now() at time zone 'UTC')::date as utc_day, t.clock::time(0) as chicago_time,
  (select count(*) from sch) as listed_schools,
  (select count(*) from public.schools where not archived and coalesce(is_active, true)) as flagged_active,
  (select count(*) from public.schools where archived) as archived_schools,
  (select count(*) from sch where st not in ('IL', 'MO')) as other_state,
  (select count(*) from sch where county = '') as no_county,
  (select count(*) from ppl where not exists (select 1 from sch where sch.id = ppl.sid)
     and not exists (select 1 from public.schools s where s.facility_key = ppl.sid and s.archived)) as people_no_listed_school,
  (select count(*) from public.activities where not archived and date::date > t.today) as future_activities,
  (select min(date) from public.activities where not archived) as first_activity_day
from t;

-- ============================================================================
-- P01 | Today (B01)
-- current = a browser whose clock is on UTC; proposed = the Chicago day. The two only differ
-- from 6 or 7 pm to midnight Chicago time, so run this in the evening to see an effect.
-- Expect: equal during the day. A browser already on Central time changes nothing.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
)
select 'activities that have happened' as figure,
  count(*) filter (where a.date::date <= (now() at time zone 'UTC')::date) as current_utc_browser,
  count(*) filter (where a.date::date <= t.today) as proposed
from public.activities a, t where not a.archived
union all
select 'events from today on',
  count(*) filter (where e.date >= (now() at time zone 'UTC')::date), count(*) filter (where e.date >= t.today)
from public.events e, t where not e.archived and e.category is distinct from 'school_testing_date';

-- ============================================================================
-- P02 | Upcoming events (B02)
-- dashboard_current drops an event once its start time passes (an all-day event at midnight).
-- reports_current counts today's events and also undated ones, which load as "now".
-- proposed = dated today or later, undated left out, on every page.
-- Expect: proposed = dashboard_current + today_already_started; = reports_current - undated.
-- IL and MO here still place events by the old rule (listed schools or location), to show B02
-- alone. P10 "2 upcoming" has both changes: it is the IL and MO figure the app shows.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
ev as (
  select event_id, date as day, date + coalesce(time, time '00:00') as starts, location,
         nullif(btrim(schools_involved), '') as host
  from public.events where not archived and category is distinct from 'school_testing_date'
),
listed as (  -- host school plus the live event_schools rows
  select event_id, host as school_id from ev where host is not null
  union select es.event_id, es.school_id from public.event_schools es join ev using (event_id) where not es.archived
),
attended as (
  select distinct a.event_id, a.school_id from public.activities a join ev using (event_id) join sch on sch.id = a.school_id, t
  where not a.archived and a.activity_type = 'event_participation' and a.date::date <= t.today
),
ev_st as (
  select ev.*,
    array(select distinct s.st from sch s where s.id = ev.host and s.st <> '') as host_st,
    array(select distinct s.st from listed l join sch s on s.id = l.school_id where l.event_id = ev.event_id and s.st <> '') as listed_st,
    array(select distinct s.st from attended x join sch s on s.id = x.school_id where x.event_id = ev.event_id and s.st <> '') as attended_st,
    case when ' ' || coalesce(location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)'
          and not ' ' || coalesce(location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)' then array['IL']
         when ' ' || coalesce(location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)'
          and not ' ' || coalesce(location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)' then array['MO']
         else '{}'::text[] end as loc_st
  from ev
),
evs as (
  select ev_st.*,
    case when cardinality(host_st) > 0 then host_st else loc_st end as st_host_only,
    case when cardinality(listed_st) > 0 then listed_st else loc_st end as st_current,
    case when cardinality(listed_st) > 0 then listed_st else loc_st end || attended_st as st_proposed
  from ev_st
),
reg(region) as (values ('All'), ('IL'), ('MO'))
select reg.region,
  count(*) filter (where starts > clock) as dashboard_current,
  count(*) filter (where coalesce(day, today) >= today) as reports_current,
  count(*) filter (where day >= today) as proposed,
  count(*) filter (where day = today and starts <= clock) as today_already_started,
  count(*) filter (where day is null) as undated
from evs cross join t cross join reg
where reg.region = 'All' or reg.region = any(st_current)
group by reg.region order by reg.region;

-- ============================================================================
-- P03 | Events list: Past badge, no date, blank attendees (B02, display)
-- Testing dates are included: the list can show them.
-- Expect: past_proposed lower by today's started events and by undated ones.
-- blank_attendees is the number of rows that show 0 now and will show a dash.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
)
select case when category = 'school_testing_date' then 'testing dates' else 'outreach events' end as list,
  count(*) as events,
  count(*) filter (where date is null or date + coalesce(time, time '00:00') <= clock) as past_current,
  count(*) filter (where date < today) as past_proposed,
  count(*) filter (where date is null) as shown_as_no_date,
  count(*) filter (where attendance is null) as blank_attendees,
  count(*) filter (where attendance = 0) as real_zero_attendees
from public.events, t where not archived group by 1 order by 1;

-- ============================================================================
-- P04 | Dashboard activities: 12 months and all time (B03, B04)
-- current: All includes activities at archived schools; IL and MO don't. The 12-month line is
-- an instant (noon on the activity's day against the clock 12 months ago), so the boundary
-- day counts in the morning and drops out after noon.
-- proposed: listed schools only; the boundary day always counts.
-- Expect: All falls by at_archived_schools; months_12 can rise by on_boundary_day.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
reg(region) as (values ('All'), ('IL'), ('MO')),
act as (
  select a.date::date as day, sch.st, sch.id is not null as listed
  from public.activities a left join sch on sch.id = a.school_id, t
  where not a.archived and a.date::date <= t.today
)
select reg.region,
  count(*) filter (where (listed or reg.region = 'All') and day + time '12:00' > clock - interval '12 months') as months_12_current,
  count(*) filter (where listed and day >= (today - interval '12 months')::date) as months_12_proposed,
  count(*) filter (where listed or reg.region = 'All') as all_time_current,
  count(*) filter (where listed) as all_time_proposed,
  count(*) filter (where not listed) as at_archived_schools,
  count(*) filter (where listed and day = (today - interval '12 months')::date) as on_boundary_day
from act cross join t cross join reg
where reg.region = 'All' or act.st = reg.region
group by reg.region order by reg.region;

-- ============================================================================
-- P05 | Schools with activity in the last 6 months (B04)
-- dashboard_current uses the instant rule of P04; reports_current is the Reports page's
-- schools - never contacted - went quiet, as of today; proposed = last activity on or after
-- the day 6 months ago. Expect: proposed = reports_current; Dashboard can rise slightly.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
reg(region) as (values ('All'), ('IL'), ('MO')),
last as (
  select a.school_id, max(a.date::date) as day from public.activities a, t
  where not a.archived and a.date::date <= t.today group by a.school_id
)
select reg.region,
  count(*) filter (where last.day + time '12:00' > clock - interval '6 months') as dashboard_current,
  count(*) - count(*) filter (where last.day is null)
           - count(*) filter (where last.day < (today - interval '6 months')::date) as reports_current,
  count(*) filter (where last.day >= (today - interval '6 months')::date) as proposed,
  count(*) filter (where last.day = (today - interval '6 months')::date) as on_boundary_day
from sch left join last on last.school_id = sch.id cross join t cross join reg
where reg.region = 'All' or sch.st = reg.region
group by reg.region order by reg.region;

-- ============================================================================
-- P06 | Engagement score tiers (B04)
-- Only the activity part of the score (0 to 30 points) uses the 6-month line.
-- Expect: no change, or a school or two moving up a tier on the boundary day.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
links as (select staff_id, max(school_id) as sid from public.contacts where not archived group by staff_id),
ppl as (
  select coalesce(l.sid, s.school_worked_at) as sid, coalesce(s.is_active, true) as active, s.updated_at,
         regexp_replace(coalesce(s.email, ''), '^\s+|\s+$', '', 'g') as email
  from public.staff s left join links l using (staff_id) where not s.archived
),
ev as (
  select event_id, nullif(btrim(schools_involved), '') as host from public.events
  where not archived and category is distinct from 'school_testing_date'
),
act as (
  select a.* from public.activities a, t where not a.archived and a.date::date <= t.today
),
at_event as (
  select host as sid, event_id from ev where host is not null
  union select es.school_id, es.event_id from public.event_schools es join ev using (event_id) where not es.archived
  union select act.school_id, act.event_id from act join ev using (event_id) where act.activity_type = 'event_participation'
),
pts as (
  select sch.id,
    least((select count(*) from ppl where ppl.sid = sch.id and active), 3) * 10
    + least((select count(*) from at_event x where x.sid = sch.id)
          + (select count(*) from act where act.school_id = sch.id and act.activity_type = 'event_participation' and act.event_id is null), 2) * 10
    + least((select count(*) from public.programs p where p.school_id = sch.id and not p.archived and coalesce(p.is_active, true)), 2) * 10 as other,
    least((select count(*) from act where act.school_id = sch.id and act.date::date + time '12:00' > t.clock - interval '6 months'), 3) * 10 as act_current,
    least((select count(*) from act where act.school_id = sch.id and act.date::date >= (t.today - interval '6 months')::date), 3) * 10 as act_proposed
  from sch, t
)
select count(*) filter (where other + act_current >= 60) as high_current,
  count(*) filter (where other + act_proposed >= 60) as high_proposed,
  count(*) filter (where other + act_current between 30 and 59) as medium_current,
  count(*) filter (where other + act_proposed between 30 and 59) as medium_proposed,
  count(*) filter (where other + act_current < 30) as low_current,
  count(*) filter (where other + act_proposed < 30) as low_proposed,
  count(*) filter (where act_current <> act_proposed) as schools_whose_score_changes
from pts;

-- ============================================================================
-- P07 | Records updated in the last 12 months (B04)
-- reports_current cuts the saved time at its UTC day; flag_current (the amber "Not updated in
-- over 12 months" flag) compares instants; proposed = the update's Chicago day is on or after
-- the day 12 months ago, for both. Expect: equal, or a handful moved at the boundary.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
links as (select staff_id, max(school_id) as sid from public.contacts where not archived group by staff_id),
ppl as (
  select coalesce(l.sid, s.school_worked_at) as sid, coalesce(s.is_active, true) as active, s.updated_at,
         regexp_replace(coalesce(s.email, ''), '^\s+|\s+$', '', 'g') as email
  from public.staff s left join links l using (staff_id) where not s.archived
),
rec as (
  select 'contacts' as kind, ppl.updated_at from ppl join sch on sch.id = ppl.sid
  union all select 'schools', updated_at from public.schools where not archived
)
select kind, count(*) as records, count(*) filter (where updated_at is null) as no_update_date,
  case when kind = 'contacts' then count(*) filter (where (updated_at at time zone 'UTC')::date >= (today - interval '12 months')::date) end as reports_current,
  count(*) filter (where updated_at at time zone 'America/Chicago' >= clock - interval '12 months') as flag_current,
  count(*) filter (where (updated_at at time zone 'America/Chicago')::date >= (today - interval '12 months')::date) as proposed
from rec, t group by kind order by kind;

-- ============================================================================
-- P08 | Priorities groups (B05)
-- The first three groups don't change. current_total is what the page accounts for now;
-- older_with_person is the new fourth group. Expect: proposed_total = schools in every
-- region, and the IL and MO rows add up to All (286 in the fourth group on Dec 13).
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
links as (select staff_id, max(school_id) as sid from public.contacts where not archived group by staff_id),
ppl as (
  select coalesce(l.sid, s.school_worked_at) as sid, coalesce(s.is_active, true) as active, s.updated_at,
         regexp_replace(coalesce(s.email, ''), '^\s+|\s+$', '', 'g') as email
  from public.staff s left join links l using (staff_id) where not s.archived
),
reg(region) as (values ('All'), ('IL'), ('MO')),
per as (
  select sch.st,
    (select max(a.date::date) from public.activities a where a.school_id = sch.id and not a.archived and a.date::date <= t.today) as last_day,
    exists (select 1 from ppl where ppl.sid = sch.id and active) as person, t.today
  from sch, t
),
g as (
  select st, case when last_day >= today - 60 then 'recent' when last_day is null and person then 'never'
                  when not person then 'no_person' else 'older' end as grp from per
)
select reg.region, count(*) as schools,
  count(*) filter (where grp = 'recent') as recent,
  count(*) filter (where grp = 'never') as never_reached,
  count(*) filter (where grp = 'no_person') as no_person,
  count(*) filter (where grp <> 'older') as current_total,
  count(*) filter (where grp = 'older') as older_with_person_new,
  count(*) as proposed_total
from g cross join reg where reg.region = 'All' or g.st = reg.region
group by reg.region order by reg.region;

-- ============================================================================
-- P09 | First-time schools by month, Fall 2026 (B06)
-- current credits a school to a month when its first-ever activity was anywhere in that
-- calendar month, even before the term began; proposed needs the first-ever day to be inside
-- the range. Expect: only August can fall; the proposed column adds up to semester_figure.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
act as (
  select a.school_id, a.date::date as day, min(a.date::date) over (partition by a.school_id) as first_day
  from public.activities a join sch on sch.id = a.school_id, t where not a.archived and a.date::date <= t.today
),
in_term as (select act.* from act, t where day between term_start and least(term_end, today))
select coalesce(to_char(day, 'YYYY-MM'), 'TOTAL') as month,
  count(distinct school_id) filter (where to_char(first_day, 'YYYY-MM') = to_char(day, 'YYYY-MM')) as current,
  count(distinct school_id) filter (where first_day = day) as proposed,
  case when grouping(to_char(day, 'YYYY-MM')) = 1 then (select count(*) from (select distinct a.school_id from act a, t
     where a.first_day between t.term_start and least(t.term_end, t.today)) f) end as semester_figure
from in_term group by rollup (to_char(day, 'YYYY-MM')) order by 1;

-- ============================================================================
-- P10 | Outreach events by region (B07, A16)
-- host_only is what db/checks/reports_checks.sql does today; current is the app, which already
-- reads event_schools; proposed also places an event in a state when a school from that state
-- attended it. Expect: All unchanged, except that undated events leave "upcoming" and an event
-- whose only schools are archived leaves "listing a school"; IL and MO otherwise the same or
-- higher. An event can be in both states, so All = IL + MO - in both + no state:
-- the last two rows of each group are there to check that.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
ev as (
  select event_id, date as day, date + coalesce(time, time '00:00') as starts, location,
         nullif(btrim(schools_involved), '') as host
  from public.events where not archived and category is distinct from 'school_testing_date'
),
listed as (  -- host school plus the live event_schools rows
  select event_id, host as school_id from ev where host is not null
  union select es.event_id, es.school_id from public.event_schools es join ev using (event_id) where not es.archived
),
attended as (
  select distinct a.event_id, a.school_id from public.activities a join ev using (event_id) join sch on sch.id = a.school_id, t
  where not a.archived and a.activity_type = 'event_participation' and a.date::date <= t.today
),
ev_st as (
  select ev.*,
    array(select distinct s.st from sch s where s.id = ev.host and s.st <> '') as host_st,
    array(select distinct s.st from listed l join sch s on s.id = l.school_id where l.event_id = ev.event_id and s.st <> '') as listed_st,
    array(select distinct s.st from attended x join sch s on s.id = x.school_id where x.event_id = ev.event_id and s.st <> '') as attended_st,
    case when ' ' || coalesce(location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)'
          and not ' ' || coalesce(location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)' then array['IL']
         when ' ' || coalesce(location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)'
          and not ' ' || coalesce(location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)' then array['MO']
         else '{}'::text[] end as loc_st
  from ev
),
evs as (
  select ev_st.*,
    case when cardinality(host_st) > 0 then host_st else loc_st end as st_host_only,
    case when cardinality(listed_st) > 0 then listed_st else loc_st end as st_current,
    case when cardinality(listed_st) > 0 then listed_st else loc_st end || attended_st as st_proposed
  from ev_st
),
fig as (
  select f.figure, evs.*, f.cur, f.new from evs cross join t cross join lateral (values
    ('1 all outreach events', true, true),
    ('2 upcoming', coalesce(day, today) >= today, day >= today),
    ('3 upcoming, listing a school', coalesce(day, today) >= today and exists (select 1 from listed l where l.event_id = evs.event_id),
       day >= today and exists (select 1 from listed l join sch on sch.id = l.school_id where l.event_id = evs.event_id)),
    ('4 past, Fall 2026', day between term_start and least(term_end, today) and day < today,
       day between term_start and least(term_end, today) and day < today)
  ) f(figure, cur, new)
),
r(region) as (values ('All'), ('IL'), ('MO'), ('in both'), ('no state')),
m as (
  select figure, region, coalesce(cur, false) as cur, coalesce(new, false) as new, hit.* from fig cross join r cross join lateral (select
    case region when 'All' then true when 'in both' then st_host_only @> array['IL', 'MO'] when 'no state' then not st_host_only && array['IL', 'MO'] else region = any(st_host_only) end as h,
    case region when 'All' then true when 'in both' then st_current @> array['IL', 'MO'] when 'no state' then not st_current && array['IL', 'MO'] else region = any(st_current) end as c,
    case region when 'All' then true when 'in both' then st_proposed @> array['IL', 'MO'] when 'no state' then not st_proposed && array['IL', 'MO'] else region = any(st_proposed) end as p) hit
)
select figure, region, count(*) filter (where h and cur) as host_only,
  count(*) filter (where c and cur) as current, count(*) filter (where p and new) as proposed
from m group by figure, region order by figure, region;

-- ============================================================================
-- P11 | Event impact: attendance, visitors, follow-ups (B07, B08)
-- current: any imported activity linked to the event counts as attendance, whatever its type;
-- attendance logged by hand doesn't; under IL or MO the event must also be in that state.
-- proposed: type "Event attendance" linked to the event, imported or by hand, placed by the
-- attending school. Expect: All changes by the two *_rows columns; IL + MO = All for schools
-- and visitors (not for events: one event can have schools from both).
-- followed_strict counts only a call, email or visit. It was here for decision 4: "Other"
-- keeps counting, so followed_proposed is the figure the app shows.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
ev as (
  select event_id, date as day, date + coalesce(time, time '00:00') as starts, location,
         nullif(btrim(schools_involved), '') as host
  from public.events where not archived and category is distinct from 'school_testing_date'
),
listed as (  -- host school plus the live event_schools rows
  select event_id, host as school_id from ev where host is not null
  union select es.event_id, es.school_id from public.event_schools es join ev using (event_id) where not es.archived
),
attended as (
  select distinct a.event_id, a.school_id from public.activities a join ev using (event_id) join sch on sch.id = a.school_id, t
  where not a.archived and a.activity_type = 'event_participation' and a.date::date <= t.today
),
ev_st as (
  select ev.*,
    array(select distinct s.st from sch s where s.id = ev.host and s.st <> '') as host_st,
    array(select distinct s.st from listed l join sch s on s.id = l.school_id where l.event_id = ev.event_id and s.st <> '') as listed_st,
    array(select distinct s.st from attended x join sch s on s.id = x.school_id where x.event_id = ev.event_id and s.st <> '') as attended_st,
    case when ' ' || coalesce(location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)'
          and not ' ' || coalesce(location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)' then array['IL']
         when ' ' || coalesce(location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)'
          and not ' ' || coalesce(location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)' then array['MO']
         else '{}'::text[] end as loc_st
  from ev
),
evs as (
  select ev_st.*,
    case when cardinality(host_st) > 0 then host_st else loc_st end as st_host_only,
    case when cardinality(listed_st) > 0 then listed_st else loc_st end as st_current,
    case when cardinality(listed_st) > 0 then listed_st else loc_st end || attended_st as st_proposed
  from ev_st
),
reg(region) as (values ('All'), ('IL'), ('MO')),
scope(scope) as (values ('Fall 2026'), ('all time')),
act as (
  select a.activity_id, a.school_id, a.event_id, a.date::date as day, a.activity_type as type, a.import_batch_id, a.attendee_count as n, sch.st
  from public.activities a join sch on sch.id = a.school_id, t where not a.archived and a.date::date <= t.today
),
hit as (
  select scope.scope, reg.region, evs.event_id, evs.day, act.school_id, act.n,
    act.import_batch_id is not null and (reg.region = 'All' or reg.region = any(evs.st_current)) as cur,
    act.type = 'event_participation' as new,
    act.import_batch_id is null and act.type = 'event_participation' as by_hand,
    act.import_batch_id is not null and act.type <> 'event_participation' as other_type
  from evs join act using (event_id) cross join t cross join reg cross join scope
  where evs.day < t.today and (reg.region = 'All' or act.st = reg.region)
    and (scope.scope = 'all time' or evs.day between t.term_start and t.term_end)
),
pair as (
  select scope, region, event_id, school_id, day, bool_or(cur) as cur, bool_or(new) as new,
    sum(n) filter (where cur) as n_cur, sum(n) filter (where new) as n_new,
    count(*) filter (where by_hand) as hand_rows, count(*) filter (where other_type) as other_rows,
    exists (select 1 from act x where x.school_id = hit.school_id and x.type <> 'event_participation'
      and x.event_id is distinct from hit.event_id and x.day > hit.day and x.day <= hit.day + 60) as followed,
    exists (select 1 from act x where x.school_id = hit.school_id and x.type in ('call', 'email', 'visit')
      and x.event_id is distinct from hit.event_id and x.day > hit.day and x.day <= hit.day + 60) as followed_strict
  from hit group by scope, region, event_id, school_id, day
)
select scope.scope, reg.region,
  count(distinct event_id) filter (where cur) as events_current, count(distinct event_id) filter (where new) as events_proposed,
  count(*) filter (where cur) as schools_current, count(*) filter (where new) as schools_proposed,
  coalesce(sum(n_cur), 0) as visitors_current, coalesce(sum(n_new), 0) as visitors_proposed,
  count(*) filter (where cur and followed) as followed_current, count(*) filter (where new and followed) as followed_proposed,
  count(*) filter (where new and followed_strict) as followed_strict,
  coalesce(sum(hand_rows), 0) as logged_by_hand_rows, coalesce(sum(other_rows), 0) as imported_other_type_rows
from scope cross join reg left join pair on pair.scope = scope.scope and pair.region = reg.region
group by scope.scope, reg.region order by 1, 2;

-- ============================================================================
-- P12 | County events and engaged schools (B09)
-- One row per county that changes, and a TOTAL row (a sum over counties, not distinct events).
-- current already reads event_schools, but also counts attendance linked to an archived event
-- or a testing date, and counts an event twice when it has schools under both Illinois
-- state-run labels. proposed counts each live outreach event once, plus attendance with no
-- event linked (one per import). host_only shows what leaving event_schools out would give.
-- Expect: the same or lower. Engaged % falls only where that attendance was the only reason.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
ev as (
  select event_id, nullif(btrim(schools_involved), '') as host from public.events
  where not archived and category is distinct from 'school_testing_date'
),
k as (
  select host as sid, 'e' || event_id as key, true as host_only, true as new from ev where host is not null
  union all select es.school_id, 'e' || es.event_id, false, true from public.event_schools es join ev using (event_id) where not es.archived
  union all select a.school_id, coalesce('e' || a.event_id, 'i' || a.import_batch_id, 'a' || a.activity_id), false,
    a.event_id is null or ev.event_id is not null
  from public.activities a left join ev using (event_id), t
  where not a.archived and a.activity_type = 'event_participation' and a.date::date <= t.today
),
raw as (  -- the Counties page counts each stored county label, then adds the two state-run labels
  select sch.st, sch.county, count(distinct key) as n from sch join public.schools s on s.facility_key = sch.id join k on k.sid = sch.id
  group by sch.st, sch.county, s.county_name
),
c as (
  select st, county, count(distinct key) filter (where host_only) as host_only,
    coalesce((select sum(n) from raw where raw.st = sch.st and raw.county = sch.county), 0) as events_current,
    count(distinct key) filter (where new) as events_proposed,
    count(distinct id) filter (where key is not null) as engaged_current, count(distinct id) filter (where new) as engaged_proposed
  from sch left join k on k.sid = sch.id where county <> '' group by st, county
)
select 'TOTAL' as county, '' as state, sum(host_only) as host_only, sum(events_current) as events_current, sum(events_proposed) as events_proposed,
  sum(engaged_current) as engaged_current, sum(engaged_proposed) as engaged_proposed from c
union all
select county, st, host_only, events_current, events_proposed, engaged_current, engaged_proposed
from c where events_current <> events_proposed or engaged_current <> engaged_proposed
order by 2, 1;

-- ============================================================================
-- P13 | Archived schools still on events (A16)
-- The "Schools" column on the Events list and an event's own list of schools.
-- Expect: lower by the archived links; 0 affected means no visible change today.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
ev as (select event_id, nullif(btrim(schools_involved), '') as host from public.events where not archived),
l as (
  select event_id, host as school_id, true as is_host from ev where host is not null
  union select es.event_id, es.school_id, false from public.event_schools es join ev using (event_id)
    where not es.archived and es.school_id is distinct from ev.host
),
per as (
  select event_id, count(*) as cur, count(sch.id) as new, count(*) filter (where sch.id is null and is_host) as hidden_hosts
  from l left join sch on sch.id = l.school_id group by event_id
)
select count(*) as events_listing_a_school, sum(cur) as school_listings_current, sum(new) as school_listings_proposed,
  count(*) filter (where cur <> new) as events_affected, count(*) filter (where new = 0) as events_left_with_none,
  sum(hidden_hosts) as archived_host_schools from per;

-- ============================================================================
-- P14 | Reports setup box (B03, B10)
-- "Imported rows" really counts activities, at any school and on any date.
-- The "scraper has run by hand" date is the newest contact or event not marked manual.
-- Expect: the same or lower counts; newest_added is the date shown now, and the label will say
-- what it is. last_scraped is the real last scraper visit, for comparison.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
act as (
  select a.import_batch_id as batch, a.date::date <= t.today and sch.id is not null as ok, a.date::date <= t.today as happened, a.date::date as day
  from public.activities a left join sch on sch.id = a.school_id, t where not a.archived
)
select count(*) filter (where batch is not null) as imported_current,
  count(*) filter (where batch is not null and ok) as imported_proposed,
  count(distinct batch) filter (where ok) as imported_lists,
  count(*) filter (where happened) as logged_current, count(*) filter (where ok) as logged_proposed,
  min(day) filter (where happened) as since_current, min(day) filter (where ok) as since_proposed,
  (select (max(created_at) at time zone 'America/Chicago')::date from (
     select created_at from public.staff where not archived and data_source is distinct from 'manual'
     union all select created_at from public.events where not archived and external_id ~ '^(schoolreach|iacac|import):') n) as newest_added,
  (select (max(last_scraped_at) at time zone 'America/Chicago')::date from public.staff where not archived) as last_scraped
from act;

-- ============================================================================
-- P15 | SIUE totals come from one upload (B12)
-- No student counts are returned, only whether the pieces belong together.
-- Expect: same_upload true in every row, or no rows when no term has been uploaded. The change
-- only matters if someone reads the page while an upload is being replaced.
-- ============================================================================
with
b as (select term, batch_id from public.siue_student_current_batches),
r as (
  select term, batch_id from public.siue_student_current union all select term, batch_id from public.siue_student_current_other
)
select b.term, count(r.batch_id) as rows_read, count(r.batch_id) filter (where r.batch_id <> b.batch_id) as rows_from_another_upload,
  coalesce(bool_and(r.batch_id = b.batch_id), true) as same_upload
from b left join r using (term) group by b.term order by b.term;

-- ============================================================================
-- P16 | Program coverage (B15)
-- One row per county and program type where the numbers differ, and a TOTAL row.
-- county_page_current counts active programs but says "schools"; counties_chart_current counts
-- every program on file; proposed counts schools with an active program of that type.
-- Expect: the same or lower.
-- ============================================================================
with
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
p as (
  select sch.st, sch.county, pr.category, pr.school_id, coalesce(pr.is_active, true) as active
  from public.programs pr join sch on sch.id = pr.school_id where not pr.archived and sch.county <> ''
),
c as (
  select st, county, category::text as category, count(*) filter (where active) as page_cur, count(*) as chart_cur,
    count(distinct school_id) filter (where active) as new from p group by 1, 2, 3
)
select 'TOTAL' as county, '' as state, '' as program_type, sum(page_cur) as county_page_current, sum(chart_cur) as counties_chart_current, sum(new) as proposed from c
union all select county, st, category, page_cur, chart_cur, new from c where page_cur <> new or chart_cur <> new
order by 2, 1, 3;

-- ============================================================================
-- P17 | Generate Lists adds up (standing check)
-- The page as it opens: active contacts, verified or not, no other filter.
-- Expect: without_invalid is short of contacts by the invalid addresses; with_invalid = contacts.
-- No number on the page changes.
-- ============================================================================
with
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
links as (select staff_id, max(school_id) as sid from public.contacts where not archived group by staff_id),
ppl as (
  select coalesce(l.sid, s.school_worked_at) as sid, coalesce(s.is_active, true) as active, s.updated_at,
         regexp_replace(coalesce(s.email, ''), '^\s+|\s+$', '', 'g') as email
  from public.staff s left join links l using (staff_id) where not s.archived
),
reg(region) as (values ('All'), ('IL'), ('MO')),
sel as (
  select ppl.email, sch.st from ppl left join sch on sch.id = ppl.sid
  where active and not exists (select 1 from public.schools s where s.facility_key = ppl.sid and s.archived)
),
n as (
  select reg.region, count(*) as contacts, count(*) filter (where email = '') as no_email,
    count(*) filter (where email <> '') - count(distinct lower(email)) filter (where email <> '') as duplicates,
    count(distinct lower(email)) filter (where email ~ '^[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$') as addresses,
    count(distinct lower(email)) filter (where email <> '') as distinct_emails
  from sel cross join reg where reg.region = 'All' or sel.st = reg.region group by reg.region
)
select region, contacts, addresses, no_email, duplicates, distinct_emails - addresses as invalid,
  addresses + no_email + duplicates as without_invalid, distinct_emails + no_email + duplicates as with_invalid
from n order by region;

-- ============================================================================
-- P18 | Counties in Reports: the state-run label (for a decision)
-- Reports counts the two Illinois state-run labels as two counties; the Counties page shows
-- them as one group. proposed_if_agreed uses the Counties page's grouping in Reports too.
-- Expect: at most one fewer county.
-- ============================================================================
with
t as (
  select (now() at time zone 'America/Chicago')::date as today, now() at time zone 'America/Chicago' as clock,
         date '2026-08-24' as term_start, date '2026-12-18' as term_end
),
sch as (
  select facility_key as id, coalesce(state_code, '') as st,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(btrim(county_name), '') end as county
  from public.schools where not archived
),
c as (
  select sch.st, sch.county, coalesce(nullif(btrim(s.county_name), ''), '(no county)') as raw,
    exists (select 1 from public.activities a where a.school_id = sch.id and not a.archived and a.date::date <= t.today) as reached
  from sch join public.schools s on s.facility_key = sch.id, t
)
select 'counties' as figure, (select count(distinct (st, raw)) from c) as current, (select count(distinct (st, county)) from c) as proposed_if_agreed
union all
select 'counties with no contact',
  (select count(*) from (select 1 from c group by st, raw having not bool_or(reached)) x),
  (select count(*) from (select 1 from c group by st, county having not bool_or(reached)) x);
