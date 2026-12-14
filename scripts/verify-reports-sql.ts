/**
 * Proves db/checks/reports_checks.sql and the app define every Reports figure, and the
 * Dashboard, Priorities, Counties and Generate Lists ones, the same way (the rules are in
 * docs/numbers.md): loads each fixture (scripts/fixtures/reports) into a
 * throwaway Postgres, runs the SQL for several ranges, states and "today"s, and
 * compares each figure with the app's on the same rows. Any difference fails. Then, on
 * the SQL's own figures, the checks that must always hold (IL + MO = All, and so on).
 * CI runs it against a Postgres service, so a rule changed on one side can't merge.
 *
 * Elsewhere it is opt-in, like the scraper's database tests: set REPORTS_TEST_DATABASE_URL to a
 * disposable database (needs psql on the PATH), e.g.
 *   REPORTS_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55433/postgres npm run verify:reports-sql
 * Without it, this skips. A Supabase URL is refused, so the live database is never
 * touched; everything happens in a private schema that is dropped afterwards.
 */
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { countySummaryFromData, engagementRateFromData } from '../src/services/analyticsService';
import { dashboardFigures } from '../src/utils/dashboard';
import { buildEmailList } from '../src/utils/emailList';
import { schoolsWithAttendance } from '../src/utils/events';
import { buildContactList } from '../src/utils/generateList';
import { priorityLists } from '../src/utils/priorities';
import { addMonths, NO_COUNTY, reportSnapshot, type DayRange } from '../src/utils/reports';
import { scopeToRegion, type Region, type RegionData } from '../src/utils/region';
import { latestStudentTerm, siueStudentSnapshot } from '../src/utils/siueStudents';
import { loadFixtureRows, toAppData, toStudentData, type FixtureRows } from './reportsFixture';

const url = process.env.REPORTS_TEST_DATABASE_URL;
if (!url) {
  if (process.env.CI) {
    console.error('verify:reports-sql needs REPORTS_TEST_DATABASE_URL in CI.');
    process.exit(1);
  }
  console.log('verify:reports-sql skipped: set REPORTS_TEST_DATABASE_URL to a throwaway Postgres to run it.');
  process.exit(0);
}
if (/supabase\.(co|com|net)/i.test(url)) {
  console.error('verify:reports-sql refuses a Supabase URL: use a throwaway database.');
  process.exit(1);
}

const SCHEMA = 'reports_test';
const psql = (sql: string) =>
  execFileSync('psql', [url, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' } });

const lit = (v: unknown): string =>
  v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;

function insert(table: string, rows: object[], columns: string[]): string {
  if (!rows.length) return '';
  const values = rows.map((r) => `(${columns.map((c) => lit((r as Record<string, unknown>)[c])).join(', ')})`).join(',\n  ');
  return `insert into ${table} (${columns.join(', ')}) values\n  ${values};\n`;
}

// The SIUE students views exactly as db/033 defines them (current upload per term), so
// the check reads the real definitions, not a copy.
const MIGRATION_SIUE = readFileSync(join(process.cwd(), 'db', '033_siue_student_counts.sql'), 'utf8');
const SIUE_VIEWS = (MIGRATION_SIUE.match(/create view public\.siue_student_current[\s\S]*?;/g) ?? []).map((v) => v.replace(/public\./g, ''));
assert.equal(SIUE_VIEWS.length, 3, 'db/033 defines the three siue_student_current views');

function setup(rows: FixtureRows): string {
  // The live tables' columns that the check reads, with their types.
  return `
drop schema if exists ${SCHEMA} cascade;
create schema ${SCHEMA};
set search_path to ${SCHEMA};
create table schools (facility_key text primary key, name text, state_code text, county_name text,
  archived boolean not null default false, source_status text);
create table activities (activity_id text primary key, event_id integer, school_id text, activity_type text not null, date date not null,
  archived boolean not null default false, import_batch_id text, attendee_count integer);
create table events (event_id integer primary key, fair_name text, date date, time time, schools_involved text,
  location text, category text, archived boolean not null default false);
create table event_schools (event_id integer, school_id text, archived boolean not null default false);
create table staff (staff_id integer primary key, school_worked_at text, is_active boolean,
  archived boolean not null default false, last_verified_at timestamptz, updated_at timestamptz, last_scraped_at timestamptz, email text);
create table contacts (school_id text, staff_id integer, archived boolean not null default false);
create table siue_student_batches (batch_id uuid primary key, term text not null, file_name text, row_count integer,
  created_at timestamptz not null, created_by text, archived boolean not null default false);
create table siue_student_counts (batch_id uuid, school_id text, student_type text, student_count integer,
  archived boolean not null default false);
create table siue_student_other_sources (batch_id uuid, name_as_typed text, city_as_typed text, state_as_typed text,
  kind text, student_type text, student_count integer, archived boolean not null default false);
${SIUE_VIEWS.join('\n')}
${insert('schools', rows.schools, ['facility_key', 'name', 'state_code', 'county_name', 'archived', 'source_status'])}
${insert('activities', rows.activities, ['activity_id', 'event_id', 'school_id', 'activity_type', 'date', 'archived', 'import_batch_id', 'attendee_count'])}
${insert('events', rows.events, ['event_id', 'fair_name', 'date', 'time', 'schools_involved', 'location', 'category', 'archived'])}
${insert('event_schools', rows.event_schools ?? [], ['event_id', 'school_id', 'archived'])}
${insert('staff', rows.staff, ['staff_id', 'school_worked_at', 'is_active', 'archived', 'last_verified_at', 'updated_at', 'last_scraped_at', 'email'])}
${insert('contacts', rows.contacts, ['school_id', 'staff_id', 'archived'])}
${insert('siue_student_batches', rows.siue_student_batches, ['batch_id', 'term', 'created_at', 'archived'])}
${insert('siue_student_counts', rows.siue_student_counts, ['batch_id', 'school_id', 'student_type', 'student_count', 'archived'])}
${insert('siue_student_other_sources', rows.siue_student_other_sources, ['batch_id', 'name_as_typed', 'city_as_typed', 'state_as_typed', 'kind', 'student_type', 'student_count', 'archived'])}
`;
}

const CHECK_SQL = readFileSync(join(process.cwd(), 'db', 'checks', 'reports_checks.sql'), 'utf8');

function runCheck(range: DayRange, today: string, region: Region): Record<string, number> {
  const lines = CHECK_SQL.split('\n');
  const marked = lines.map((l, i) => (l.includes('-- PARAMS') ? i : -1)).filter((i) => i >= 0);
  assert.equal(marked.length, 2, 'the params lines in reports_checks.sql are marked "-- PARAMS"');
  lines[marked[0]] = `  select date '${range.start}' as range_start, date '${range.end}' as range_end,`;
  lines[marked[1]] = `         date '${today}' as today, '${region}'::text as region,`;
  const out = psql(`set search_path to ${SCHEMA};\nset timezone to 'America/Chicago';\n${lines.join('\n')}`);
  return JSON.parse(out);
}

const CASES: { name: string; range: DayRange; today: string; region: Region }[] = [
  { name: 'Fall 2026 so far, All', range: { start: '2026-08-24', end: '2026-10-27' }, today: '2026-10-27', region: '' },
  { name: 'Fall 2026 so far, IL', range: { start: '2026-08-24', end: '2026-10-27' }, today: '2026-10-27', region: 'IL' },
  { name: 'Fall 2026 so far, MO', range: { start: '2026-08-24', end: '2026-10-27' }, today: '2026-10-27', region: 'MO' },
  { name: 'School year so far, All', range: { start: '2026-08-01', end: '2026-10-27' }, today: '2026-10-27', region: '' },
  { name: 'October 2026, All', range: { start: '2026-10-01', end: '2026-10-27' }, today: '2026-10-27', region: '' },
  { name: 'Fall 2026 whole, seen from Dec 25 (windows closed)', range: { start: '2026-08-24', end: '2026-12-18' }, today: '2026-12-25', region: '' },
  { name: 'Custom: spring 2026, MO', range: { start: '2026-03-01', end: '2026-04-30' }, today: '2026-10-27', region: 'MO' },
  { name: 'Custom: two years, All', range: { start: '2025-01-01', end: '2026-12-31' }, today: '2026-10-27', region: '' },
];

/** The figures outside Reports, from the same functions their pages call. */
function appFigures(d: RegionData, today: string): Record<string, number> {
  const dash = dashboardFigures(d, today);
  const p = priorityLists(d.schools, d.contacts, d.activities, d.events, today);
  const out: Record<string, number> = {
    'dashboard.events_total': dash.totalEvents,
    'dashboard.activities_12': dash.activities12,
    'dashboard.activities_all': dash.activitiesAllTime,
    'dashboard.active_6': dash.withRecentActivity,
    'priorities.recent': p.recent.length,
    'priorities.never_reached': p.neverReached.length,
    'priorities.no_contact': p.noContact.length,
    'priorities.older': p.older.length,
  };
  const key = (c: { state_code: string | null; county_name: string | null }) => `county.${c.state_code ?? ''}|${c.county_name ?? NO_COUNTY}`;
  for (const c of countySummaryFromData(d.schools, d.contacts, d.events, d.activities, d.programs, today)) out[`${key(c)}.events`] = c.total_events;
  for (const c of engagementRateFromData(d.schools, d.events, schoolsWithAttendance(d.activities, today, d.events))) out[`${key(c)}.at_events`] = c.engaged_schools;
  const list = buildContactList({ ...d, activitiesFailed: false }, {
    county: '', role: '', schoolType: '', eventId: '', activeOnly: true, includeUnverified: true, limitIds: null }, today).contacts;
  const mail = buildEmailList(list);
  return { ...out, 'lists.contacts': list.length, 'lists.addresses': mail.addresses.length, 'lists.no_email': mail.noEmail,
    'lists.duplicates': mail.duplicates, 'lists.invalid': mail.invalid.length };
}

const total = (f: Record<string, number>, ...keys: string[]) => keys.reduce((n, k) => n + (f[k] ?? 0), 0);

/** What must hold on any data, checked on the SQL's figures for All, IL and MO. */
function standingChecks(f: Record<Region, Record<string, number>>): string[] {
  const problems: string[] = [];
  const same = (what: string, a: number, b: number) => { if (a !== b) problems.push(`${what}: ${a}, expected ${b}`); };
  // An event can be in both states or neither, months and terms aren't split by state,
  // and one address can be on people in both states.
  const perEvent = /^events\.|^impact\.events$|^dashboard\.events_total$/;
  const notSplit = /^activity\.months_with_data$|^students\.(terms|trend|other|total|type)|^lists\.(addresses|duplicates|invalid)$/;
  for (const k of new Set(Object.values(f).flatMap(Object.keys))) {
    if (!perEvent.test(k) && !notSplit.test(k)) same(`IL + MO = All, ${k}`, total(f.IL, k) + total(f.MO, k), total(f[''], k));
  }
  for (const r of ['', 'IL', 'MO'] as Region[]) {
    const x = f[r], at = r || 'All';
    same(`${at}: the four Priorities groups = schools`, total(x, 'priorities.recent', 'priorities.never_reached', 'priorities.no_contact', 'priorities.older'), x['schools.total']);
    same(`${at}: Generate Lists adds up`, total(x, 'lists.addresses', 'lists.no_email', 'lists.duplicates', 'lists.invalid'), x['lists.contacts']);
    same(`${at}: Dashboard active in 6 months = schools - never - quiet`, x['dashboard.active_6'], x['schools.total'] - x['gaps.never'] - x['gaps.quiet']);
    same(`${at}: first-time schools by month = the range's`, total(x, ...Object.keys(x).filter((k) => /^month\..*\.new_schools$/.test(k))), x['reach.first_time']);
  }
  return problems;
}

/** IL + MO - in both + no state = All, for outreach events. */
function eventStatesCheck(rows: FixtureRows, today: string): string[] {
  const ids = (r: Region) => new Set(scopeToRegion(toAppData(rows), r, today).events.filter((e) => e.category !== 'school_testing_date').map((e) => e.id));
  const [all, il, mo] = [ids(''), ids('IL'), ids('MO')];
  const both = [...il].filter((x) => mo.has(x)).length;
  const none = [...all].filter((x) => !il.has(x) && !mo.has(x)).length;
  return il.size + mo.size - both + none === all.size ? [] : [`events: ${il.size} + ${mo.size} - ${both} + ${none} is not ${all.size}`];
}

const CONTRACT: typeof CASES = (['', 'IL', 'MO'] as Region[]).flatMap((region) => {
  const today = '2026-12-13', at = region || 'All';
  return [
    { name: `Contract rows, Fall 2026 so far, ${at}`, range: { start: '2026-08-24', end: today }, today, region },
    { name: `Contract rows, last 12 months, ${at}`, range: { start: addMonths(today, -12), end: today }, today, region },
  ];
});

let passed = 0, failed = 0;
function result(name: string, problems: string[], ok = '') {
  if (problems.length) { failed++; console.log(`  FAIL ${name}\n       ${problems.join('\n       ')}`); }
  else { passed++; console.log(`  ok   ${name}${ok}`); }
}
try {
  for (const [file, cases] of [['data.json', CASES], ['contract.json', CONTRACT]] as const) {
    const rows = loadFixtureRows(file);
    const students = toStudentData(rows);
    const term = latestStudentTerm(students);
    psql(setup(rows));
    for (const c of cases) {
      const scoped = scopeToRegion(toAppData(rows), c.region, c.today);
      const ts = {
        ...reportSnapshot(scoped, c.range, c.today),
        ...appFigures(scoped, c.today),
        ...siueStudentSnapshot({ schools: scoped.schools, activities: scoped.activities, students }, term, c.today, c.region === ''),
      };
      const sql = runCheck(c.range, c.today, c.region);
      const keys = [...new Set([...Object.keys(ts), ...Object.keys(sql)])].sort();
      result(c.name, keys.filter((k) => ts[k] !== sql[k]).map((k) => `${k}: app ${ts[k] ?? '(missing)'}, SQL ${sql[k] ?? '(missing)'}`), ` (${keys.length} figures agree)`);
    }
    const { range, today } = cases[0];
    const f = { '': runCheck(range, today, ''), IL: runCheck(range, today, 'IL'), MO: runCheck(range, today, 'MO') };
    result(`${file}: the checks that must always hold`, [...standingChecks(f), ...eventStatesCheck(rows, today)]);
  }
} finally {
  psql(`drop schema if exists ${SCHEMA} cascade;`);
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
