-- Reports page: every figure, worked out in SQL. Read-only: one SELECT.
--
-- Use: set the four values in params (the date range, today, and '' for All or
-- 'IL' / 'MO'), run in the SQL Editor, and compare each figure with the Reports page
-- for the same range and state. Keys match reportSnapshot() in src/utils/reports.ts;
-- scripts/verify-reports-sql.ts runs this on a throwaway Postgres against the same
-- fixture as the TypeScript and fails if any figure differs.
--
-- The rules are the ones in docs/numbers.md (R1 to R16). Beyond Reports, the keys
-- dashboard.*, priorities.*, county.* and lists.* give the Dashboard, Priorities, Counties
-- and Generate Lists figures (verify-reports-sql.ts appFigures() is the app's side).
--
-- It follows the app's loading rules, not just the tables: archived rows left out;
-- a contact belongs to its junction row's school, else staff.school_worked_at, and is
-- dropped when that school is archived; activities count only on listed schools and
-- only once their day has come (a future-dated activity is upcoming);
-- testing dates are never outreach; an event's schools are its host and event_schools,
-- listed schools only; an event with no date is neither upcoming nor past; attendance is
-- the activity type, imported or logged by hand; an event is in the states of its schools,
-- listed or attending, and with none listed in the state its location names (as
-- utils/region.ts does); the two state-run labels are one county group. The thresholds are the ones in
-- src/constants/reportSettings.ts: keep the two in step.
--
-- SIUE students (db/033; keys match siueStudentSnapshot() in src/utils/siueStudents.ts):
-- read from the current-upload views, for the newest term with an upload (the page's
-- default). Counts count only for listed schools; colleges and schools not on our list
-- only under All. Visited = any activity on the school up to today, ever. These are raw
-- numbers for checking: the app shows any count under 5 as "fewer than 5".
with
params as (
  select date '2026-08-24' as range_start, date '2026-10-27' as range_end,  -- PARAMS
         date '2026-10-27' as today, ''::text as region,                     -- PARAMS
         60 as follow_up_days, 60 as recent_days, interval '6 months' as quiet, interval '12 months' as updated_recent,
         'school_testing_date'::text as testing, 'event_participation'::text as attendance
),
all_sch as (
  select facility_key as id, coalesce(state_code, '') as state,
         case when lower(btrim(county_name)) in ('dept of corrections', 'state of illinois') then 'State-run schools'
              else coalesce(nullif(btrim(county_name), ''), '(no county)') end as county, source_status
  from schools where not archived
),
sch as (select s.* from all_sch s, params p where p.region = '' or s.state = p.region),
act as (
  select a.activity_id as id, a.event_id, a.school_id, a.activity_type as type, a.date::date as day,
         a.import_batch_id, a.attendee_count
  from activities a join sch on sch.id = a.school_id, params p
  where not a.archived
    and a.date::date <= p.today  -- future-dated (upcoming) activities count nowhere until their day
),
act_in as (select act.* from act, params p where act.day between p.range_start and p.range_end),
junction as (select staff_id, max(school_id) as school_id from contacts where not archived group by staff_id),
con as (
  select s.staff_id as id, coalesce(j.school_id, s.school_worked_at, '') as school_id,
         coalesce(s.is_active, true) as active,
         (s.updated_at at time zone 'America/Chicago')::date as updated_day,
         s.last_scraped_at is not null as scraped, btrim(coalesce(s.email, '')) as email
  from staff s left join junction j on j.staff_id = s.staff_id
  where not s.archived
),
con_l as (select con.* from con join sch on sch.id = con.school_id),
per_school as (
  select sch.id, sch.state, sch.county, count(con_l.id) filter (where con_l.active) as active_contacts
  from sch left join con_l on con_l.school_id = sch.id
  group by sch.id, sch.state, sch.county
),
attended as (  -- attendance whose day has come, at any listed school
  select a.event_id, a.school_id, s.state, s.county, coalesce(a.import_batch_id::text, a.activity_id::text) as list_id
  from activities a join all_sch s on s.id = a.school_id, params p
  where not a.archived and a.activity_type = p.attendance and a.date::date <= p.today
),
ev_all as (
  select e.event_id as id, e.date as day, coalesce(e.category, '') as category,
         array(select s.id from all_sch s
               where s.id in (select btrim(x) from unnest(string_to_array(coalesce(e.schools_involved, ''), ',')) x)
                  or s.id in (select es.school_id from event_schools es where es.event_id = e.event_id and not es.archived)) as schools,
         case
           when ' ' || coalesce(e.location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)'
            and not ' ' || coalesce(e.location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)' then 'IL'
           when ' ' || coalesce(e.location, '') || ' ' ~* '(,\s*MO\y|\yMissouri\y|\yMO\s+6[3-5]\d{3}\y)'
            and not ' ' || coalesce(e.location, '') || ' ' ~* '(,\s*IL\y|\yIllinois\y|\yIL\s+6[0-2]\d{3}\y)' then 'MO'
         end as location_state
  from events e
  where not e.archived
),
ev as (
  select ev_all.* from ev_all, params p
  where ev_all.category <> p.testing
    and (p.region = ''
      or case when exists (select 1 from all_sch s where s.id = any(ev_all.schools) and s.state <> '')
              then exists (select 1 from all_sch s where s.id = any(ev_all.schools) and s.state = p.region)
              else ev_all.location_state is not distinct from p.region end
      or exists (select 1 from attended a where a.event_id = ev_all.id and a.state = p.region))
),
first_day as (select school_id, min(day) as day from act group by school_id),
last_day as (select act.school_id, max(act.day) as day from act, params p where act.day <= p.range_end group by act.school_id),
-- Event impact: past events in the range with attendance linked to them.
att as (
  select ev.id as event_id, ev.day, a.school_id, a.attendee_count
  from ev join act a on a.event_id = ev.id, params p
  where a.type = p.attendance and ev.day between p.range_start and p.range_end and ev.day < p.today
),
fu as (
  select x.event_id, x.day, x.school_id,
         exists (select 1 from act a, params p where a.school_id = x.school_id and a.type <> p.attendance
                 and a.event_id is distinct from x.event_id
                 and a.day > x.day and a.day <= x.day + p.follow_up_days) as followed,
         x.day + p.follow_up_days >= p.today as window_open
  from (select distinct event_id, day, school_id from att) x, params p
),
siue_term as (
  select term, substring(term from '[0-9]{4}')::int * 10
               + case split_part(term, ' ', 1) when 'Spring' then 1 when 'Summer' then 2 else 3 end as ord
  from siue_student_current_batches
),
siue_now as (select term from siue_term order by ord desc limit 1),
stu_all as (select c.term, c.school_id, c.student_type, c.student_count from siue_student_current c join sch on sch.id = c.school_id),
stu as (select stu_all.* from stu_all join siue_now using (term)),
stu_school as (select school_id, sum(student_count) as n from stu group by school_id),
stu_fresh as (select school_id from stu where student_type = 'freshman' group by school_id),
oth_all as (select o.term, o.student_type, o.student_count from siue_student_current_other o, params p where p.region = ''),
oth as (select oth_all.* from oth_all join siue_now using (term)),
visited as (select distinct school_id from act),
-- Priorities: every listed school in exactly one group, as of today.
prio as (
  select ps.id, case when l.day >= p.today - p.recent_days then 'recent'
                     when ps.active_contacts = 0 then 'no_contact'
                     when l.day is null then 'never_reached'
                     else 'older' end as grp
  from per_school ps left join (select school_id, max(day) as day from act group by school_id) l on l.school_id = ps.id, params p
),
-- Counties: the outreach events each school was at, and unlinked attendance, one per list.
school_ev as (
  select sch.id as school_id, sch.state, sch.county, 'e:' || ev_all.id as key
  from ev_all, sch, params p where ev_all.category <> p.testing and sch.id = any(ev_all.schools)
  union
  select sch.id, sch.state, sch.county, case when a.event_id is null then 'list:' || a.list_id else 'e:' || a.event_id end
  from attended a join sch on sch.id = a.school_id, params p
  where a.event_id is null or a.event_id in (select id from ev_all where category <> p.testing)
),
-- Generate Lists: every active person, and what happens to each one's address.
mail as (
  select id, email,
         case when email = '' then 'no_email'
              when row_number() over (partition by lower(email) order by id) > 1 then 'duplicates'
              when email ~ '^[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$' then 'addresses'
              else 'invalid' end as result
  from con_l where active
),
groups as (
  select sch.id, sch.id in (select school_id from visited) as visited,
         sch.id in (select school_id from stu_school) as sends,
         sch.id in (select school_id from stu_fresh) as sends_fresh
  from sch
),
figures(k, v) as (
            select 'schools.total', count(*) from sch
  union all select 'reach.engaged', count(distinct school_id) from act_in
  union all select 'reach.first_time', count(*) from first_day, params p
            where first_day.day between p.range_start and p.range_end
  union all select 'reach.state.' || coalesce(nullif(sch.state, ''), '(none)') || '.total', count(*) from sch group by sch.state
  union all select 'reach.state.' || coalesce(nullif(sch.state, ''), '(none)') || '.engaged',
                   count(*) filter (where sch.id in (select school_id from act_in)) from sch group by sch.state
  union all select 'activity.total', count(*) from act_in
  union all select 'activity.visitors', coalesce(sum(attendee_count), 0) from act_in
            where attendee_count is not null
  union all select 'activity.visitor_rows', count(*) from act_in
            where attendee_count is not null
  union all select 'activity.months_with_data', count(distinct to_char(day, 'YYYY-MM')) from act_in
  union all select 'activity.type.' || type, count(*) from act_in group by type
  union all select 'month.' || to_char(day, 'YYYY-MM') || '.activities', count(*) from act_in group by 1
  union all select 'month.' || to_char(day, 'YYYY-MM') || '.schools', count(distinct school_id) from act_in group by 1
  union all select 'month.' || to_char(a.day, 'YYYY-MM') || '.new_schools',
                   count(distinct a.school_id) filter (where to_char(f.day, 'YYYY-MM') = to_char(a.day, 'YYYY-MM')
                                                        and f.day between p.range_start and p.range_end)
            from act_in a join first_day f on f.school_id = a.school_id, params p group by 1
  union all select 'month.' || to_char(day, 'YYYY-MM') || '.visitors',
                   coalesce(sum(attendee_count), 0) from act_in group by 1
  union all select 'contacts.total', count(*) from con_l
  union all select 'contacts.active', count(*) from con_l where active
  union all select 'coverage.with', count(*) from per_school where active_contacts > 0
  union all select 'coverage.without', count(*) from per_school where active_contacts = 0
  union all select 'coverage.state.' || coalesce(nullif(state, ''), '(none)') || '.without',
                   count(*) filter (where active_contacts = 0) from per_school group by state
  union all select 'coverage.bucket.' || b.label, count(ps.id)
            from (values ('0', 0, 0), ('1', 1, 1), ('2-5', 2, 5), ('6-15', 6, 15), ('16+', 16, 1000000)) b(label, lo, hi)
            left join per_school ps on ps.active_contacts between b.lo and b.hi group by b.label
  union all select 'coverage.county.' || state || '|' || county || '.total', count(*) from per_school group by state, county
  union all select 'coverage.county.' || state || '|' || county || '.without',
                   count(*) filter (where active_contacts = 0) from per_school group by state, county
  union all select 'events.past', count(*) from ev, params p where ev.day between p.range_start and p.range_end and ev.day < p.today
  union all select 'events.upcoming', count(*) from ev, params p where ev.day >= p.today
  union all select 'events.upcoming_with_schools', count(*) from ev, params p where ev.day >= p.today and cardinality(ev.schools) > 0
  union all select 'events.upcoming.' || to_char(ev.day, 'YYYY-MM'), count(*) from ev, params p where ev.day >= p.today group by 1
  union all select 'impact.events', count(distinct event_id) from att
  union all select 'impact.schools', count(*) from fu
  union all select 'impact.visitors', coalesce(sum(attendee_count), 0) from att
  union all select 'impact.followed', count(*) from fu where followed
  union all select 'impact.closed_schools', count(*) from fu where not window_open
  union all select 'impact.closed_followed', count(*) from fu where followed and not window_open
  union all select 'gaps.never', count(*) from sch where id not in (select school_id from last_day)
  union all select 'gaps.quiet', count(*) from last_day, params p where last_day.day < (p.range_end - p.quiet)::date
  union all select 'gaps.untouched_counties', count(*) from (
              select state, county from sch group by state, county
              having count(*) filter (where id in (select school_id from last_day)) = 0) c
  union all select 'gaps.county.' || state || '|' || county || '.contacted',
                   count(*) filter (where id in (select school_id from last_day)) from sch group by state, county
  union all select 'health.updated_recent', count(*) from con_l, params p
            where updated_day >= (p.range_end - p.updated_recent)::date
  union all select 'health.updated_older', count(*) from con_l, params p
            where updated_day < (p.range_end - p.updated_recent)::date
  union all select 'health.not_dated', count(*) from con_l where updated_day is null
  union all select 'health.scraped_contacts', count(*) from con_l where scraped
  union all select 'health.no_county', count(*) from sch where county = '(no county)'
  union all select 'health.site.' || st.status, count(sch.id)
            from (values ('working'), ('broken'), ('not_found'), ('unchecked')) st(status)
            left join sch on coalesce(sch.source_status, 'unchecked') = st.status group by st.status
  union all select 'students.terms', count(*) from siue_term
  union all select 'students.trend.' || t.term,
                   coalesce((select sum(student_count) from stu_all where term = t.term), 0)
                   + coalesce((select sum(student_count) from oth_all where term = t.term), 0)
            from siue_term t
  union all select 'students.in_list', coalesce(sum(student_count), 0) from stu having exists (select 1 from siue_now)
  union all select 'students.other', coalesce(sum(student_count), 0) from oth having exists (select 1 from siue_now)
  union all select 'students.total', coalesce((select sum(student_count) from stu), 0)
                   + coalesce((select sum(student_count) from oth), 0) from siue_now
  union all select 'students.schools', count(*) from stu_school having exists (select 1 from siue_now)
  union all select 'students.type.' || student_type, sum(student_count)
            from (select student_type, student_count from stu union all select student_type, student_count from oth) x
            group by student_type
  union all select 'students.county.' || sch.state || '|' || sch.county, sum(ss.n)
            from stu_school ss join sch on sch.id = ss.school_id group by sch.state, sch.county
  union all select 'outreach.visited_sends', count(*) filter (where visited and sends) from groups having exists (select 1 from siue_now)
  union all select 'outreach.visited_none', count(*) filter (where visited and not sends) from groups having exists (select 1 from siue_now)
  union all select 'outreach.never_sends', count(*) filter (where not visited and sends) from groups having exists (select 1 from siue_now)
  union all select 'outreach.neither', count(*) filter (where not visited and not sends) from groups having exists (select 1 from siue_now)
  union all select 'outreach.freshmen.visited_sends', count(*) filter (where visited and sends_fresh) from groups having exists (select 1 from siue_now)
  union all select 'outreach.freshmen.visited_none', count(*) filter (where visited and not sends_fresh) from groups having exists (select 1 from siue_now)
  union all select 'outreach.freshmen.never_sends', count(*) filter (where not visited and sends_fresh) from groups having exists (select 1 from siue_now)
  union all select 'outreach.freshmen.neither', count(*) filter (where not visited and not sends_fresh) from groups having exists (select 1 from siue_now)
  union all select 'priorities.sends_never_reached', count(*) filter (where not visited and sends) from groups having exists (select 1 from siue_now)
  union all select 'dashboard.events_total', count(*) from ev
  union all select 'dashboard.activities_12', count(*) from act, params p where day >= (p.today - p.updated_recent)::date
  union all select 'dashboard.activities_all', count(*) from act
  union all select 'dashboard.active_6', count(distinct school_id) from act, params p where day >= (p.today - p.quiet)::date
  union all select 'priorities.' || g.grp, count(prio.id)
            from (values ('recent'), ('never_reached'), ('no_contact'), ('older')) g(grp) left join prio using (grp) group by g.grp
  union all select 'county.' || sch.state || '|' || sch.county || '.events', count(distinct e.key)
            from sch left join school_ev e on e.school_id = sch.id group by sch.state, sch.county
  union all select 'county.' || sch.state || '|' || sch.county || '.at_events', count(distinct e.school_id)
            from sch left join school_ev e on e.school_id = sch.id group by sch.state, sch.county
  union all select 'lists.contacts', count(*) from mail
  union all select 'lists.' || r.result, count(mail.id)
            from (values ('addresses'), ('no_email'), ('duplicates'), ('invalid')) r(result) left join mail using (result) group by r.result
)
select jsonb_pretty(jsonb_object_agg(k, v)) as report_figures from figures;
