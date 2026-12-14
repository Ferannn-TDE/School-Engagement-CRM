/**
 * docs/numbers.md, the numbers contract: every rule (R1 to R16) and the checks that must
 * hold, on made-up rows (scripts/fixtures/reports/contract.json) with the expected values
 * worked out by hand. Each test's name starts with the rule and finding it covers; the
 * last test fails when a rule in the document has none.
 * The same rows go through db/checks/reports_checks.sql in verify-reports-sql.ts.
 */
import { strict as assert } from 'node:assert';
import { eventSchema } from '../src/utils/eventFields';
import { readFileSync } from 'node:fs';

import { countySummaryFromData, engagementRateFromData } from '../src/services/analyticsService';
import { activityDateError, happenedActivities, latestActivityDay, todayDay } from '../src/utils/activityDates';
import { mergeCountyRows } from '../src/utils/counties';
import { dashboardFigures } from '../src/utils/dashboard';
import { buildEmailList } from '../src/utils/emailList';
import { computeEngagementScore } from '../src/utils/engagementScore';
import { attendanceByEvent, eventSchoolIds, eventTiming, outreachEvents, schoolsAtEvent, schoolsWithAttendance } from '../src/utils/events';
import { storedEventTime } from '../src/utils/eventTime';
import { contactFreshness } from '../src/utils/freshness';
import { buildContactList } from '../src/utils/generateList';
import { meetingSummary } from '../src/utils/meetingSummary';
import { priorityLists } from '../src/utils/priorities';
import { programCoverage } from '../src/utils/programCoverage';
import { eventStates, scopeToRegion, type Region } from '../src/utils/region';
import { addMonths, eventImpact, monthly, noImpactText, reach, reportSnapshot } from '../src/utils/reports';
import { setupStatus } from '../src/utils/setupStatus';
import { studentCountText } from '../src/utils/siueStudents';
import { readStudentParts } from '../src/utils/studentRead';
import type { ProgramCategory } from '../src/types';
import { loadFixtureRows, toAppData } from './reportsFixture';

// ── A fixed clock: 4 pm in Chicago on Dec 13, 2026 ────────────────────────────────
process.env.TZ = 'America/Chicago';
const RealDate = Date;
let clock = '2026-12-13T16:00:00-06:00';
globalThis.Date = class extends RealDate {
  constructor(...args: unknown[]) {
    super(...((args.length ? args : [RealDate.parse(clock)]) as [string]));
  }
  static now() { return RealDate.parse(clock); }
} as DateConstructor;
function at<T>(iso: string, zone: string, fn: () => T): T {
  const [c, z] = [clock, process.env.TZ];
  clock = iso; process.env.TZ = zone;
  try { return fn(); } finally { clock = c; process.env.TZ = z; }
}

const names: string[] = [];
let failed = 0;
const pending: Promise<void>[] = [];
function report(name: string, err?: unknown) {
  if (!err) { console.log(`  ok   ${name}`); return; }
  failed++;
  console.log(`  FAIL ${name}\n       ${String((err as Error).message ?? err).split('\n').filter(Boolean).slice(0, 14).join('\n       ')}`);
}
function check(name: string, fn: () => void | Promise<void>) {
  names.push(name);
  try {
    const r = fn();
    if (r) pending.push(r.then(() => report(name), (e) => report(name, e)));
    else report(name);
  } catch (e) { report(name, e); }
}
const source = (path: string) => readFileSync(path, 'utf8');

const TODAY = '2026-12-13';
const TERM = { start: '2026-08-24', end: TODAY };
const rows = loadFixtureRows('contract.json');
const all = toAppData(rows);
const REGIONS: Region[] = ['', 'IL', 'MO'];
const data = Object.fromEntries(REGIONS.map((r) => [r, scopeToRegion(all, r)])) as Record<Region, ReturnType<typeof scopeToRegion>>;
const snap = Object.fromEntries(REGIONS.map((r) => [r, reportSnapshot(data[r], TERM, TODAY)])) as Record<Region, Record<string, number>>;
const dash = Object.fromEntries(REGIONS.map((r) => [r, dashboardFigures(data[r], TODAY)])) as Record<Region, ReturnType<typeof dashboardFigures>>;
const by = <T>(fn: (r: Region) => T) => ({ All: fn(''), IL: fn('IL'), MO: fn('MO') });

// ── The rules ─────────────────────────────────────────────────────────────────────

check('R1 B01: today is the Chicago day, in any browser time zone and across clock changes', () => {
  const got = (iso: string) => ['America/Chicago', 'UTC', 'Asia/Tokyo'].map((z) => at(iso, z, () => todayDay()));
  assert.deepEqual(got('2026-12-14T02:00:00Z'), ['2026-12-13', '2026-12-13', '2026-12-13']);
  assert.deepEqual(got('2026-03-09T04:30:00Z'), ['2026-03-08', '2026-03-08', '2026-03-08'], 'the night clocks go forward');
  assert.deepEqual(got('2026-11-02T05:30:00Z'), ['2026-11-01', '2026-11-01', '2026-11-01'], 'the night clocks go back');
  assert.equal(at('2026-12-14T02:00:00Z', 'Asia/Tokyo', () => latestActivityDay()), '2028-12-13');
  assert.equal(at('2026-12-14T02:00:00Z', 'UTC', () => activityDateError('2028-12-14')) === '', false);
});

check('R1 B01: pages and forms take today from one place, and keep it current', () => {
  for (const f of ['pages/ReportsPage', 'pages/MeetingSummaryPage', 'pages/DashboardPage', 'pages/PrioritiesPage', 'pages/EventsPage', 'pages/CountiesPage',
    'pages/CountyDetailPage', 'pages/SchoolDetailPage', 'pages/SchoolsPage', 'pages/GenerateListsPage', 'components/layout/RegionScope', 'context/AppContext']) {
    assert.match(source(`src/${f}.tsx`), /useToday\(\)/, `${f} uses useToday()`);
  }
  for (const f of ['pages/ReportsPage', 'pages/MeetingSummaryPage', 'pages/DashboardPage', 'pages/EventsPage', 'pages/SchoolDetailPage', 'components/activities/LogContactForm',
    'components/events/EventPicker', 'components/imports/ActivityImport', 'components/imports/SiueStudentImport', 'utils/engagementScore', 'utils/events', 'utils/dashboard']) {
    const path = ['tsx', 'ts'].map((x) => `src/${f}.${x}`).find((p) => { try { source(p); return true; } catch { return false; } })!;
    assert.doesNotMatch(source(path), /new Date\(\)/, `${f} reads the browser's clock`);
  }
});

check('R2: archived schools are in no count; IL + MO = All', () => {
  assert.deepEqual(by((r) => snap[r]['schools.total']), { All: 9, IL: 5, MO: 4 });
  assert.deepEqual(by((r) => dash[r].totalSchools), { All: 9, IL: 5, MO: 4 });
});

check('R3 B03: activities at archived schools, and future ones, count nowhere', () => {
  assert.deepEqual(by((r) => dash[r].activitiesAllTime), { All: 11, IL: 6, MO: 5 });
  const s = setupStatus(all, TODAY);
  assert.deepEqual([s.logged, s.since], [11, '2025-12-13']);
});

check('R3 B03: the app drops them once, where its data is shared with every page', () => {
  const app = source('src/context/AppContext.tsx');
  assert.match(app, /listedActivities\(/);
  assert.match(app, /listedEvents\(/);
});

check('R4: a person belongs to their linked school first, and not at an archived school', () => {
  assert.deepEqual(by((r) => snap[r]['contacts.total']), { All: 9, IL: 5, MO: 4 });
  assert.deepEqual(by((r) => snap[r]['contacts.active']), { All: 8, IL: 4, MO: 4 });
});

check('R5: a school has a contact when an active person is on file', () => {
  assert.deepEqual(by((r) => snap[r]['coverage.with']), { All: 7, IL: 3, MO: 4 });
});

check('R6: testing dates and archived events are not outreach events', () => {
  assert.deepEqual(outreachEvents(all.events).map((e) => e.id), ['e_11', 'e_12', 'e_15', 'e_16', 'e_17', 'e_18']);
});

check('R7 B02: an event today is upcoming all day, on every page', () => {
  const today = all.events.find((e) => e.id === 'e_15')!;
  assert.equal(eventTiming(today, TODAY), 'upcoming');
  assert.equal(eventTiming(today, '2026-12-14'), 'past');
  assert.deepEqual([dash[''].upcomingEvents, snap['']['events.upcoming']], [3, 3], 'Dashboard, Reports');
  assert.deepEqual(dash[''].nextEvents.map((e) => e.id), ['e_15', 'e_18', 'e_17']);
});

check('R8 B02: an event with no date is never today, neither upcoming nor past, and reads "No date"', () => {
  assert.deepEqual(storedEventTime({ date: null, time: null }), { date: null, hasTime: false });
  const undated = all.events.find((e) => e.id === 'e_16')!;
  assert.equal(eventTiming(undated, TODAY), 'undated');
  assert.equal(snap['']['events.upcoming.2026-12'], 2, 'today and Dec 20, not the undated one');
  assert.equal(dash[''].totalEvents, 6, 'still in the total');
  for (const f of ['pages/EventsPage', 'components/events/EventDetails', 'pages/CountyDetailPage', 'components/events/EventPicker']) {
    assert.match(source(`src/${f}.tsx`), /eventDateText\(/, f);
  }
});

check('R8 B02: sorting the Events list by date keeps events with no date last, either way', () => {
  const column = source('src/pages/EventsPage.tsx').match(/id: 'date',[\s\S]*?cell:/)?.[0] ?? '';
  assert.match(column, /accessorFn: \(e\) => e\.date \?\? undefined/);
  assert.match(column, /sortUndefined: 'last'/);
});

check('R9 A16: an archived school is on no event', () => {
  const ids = Object.fromEntries(all.events.map((e) => [e.id, eventSchoolIds(e)]));
  assert.deepEqual(ids['e_17'], []);
  assert.deepEqual(ids['e_18'], ['c4', 'c1']);
  assert.equal(snap['']['events.upcoming_with_schools'], 2);
});

check('R10 B08: attendance is the type, imported or logged by hand', () => {
  const [x] = eventImpact(all.events, happenedActivities(all.activities, TODAY), all.schools, TERM, TODAY);
  assert.deepEqual([x.eventId, x.schoolIds.sort(), x.visitors], ['e_11', ['c1', 'c4', 'c5'], 16]);
});

check('R11: the schools at an event are those listed plus those that attended', () => {
  const att = attendanceByEvent(all.activities, TODAY);
  assert.deepEqual(schoolsAtEvent(all.events.find((e) => e.id === 'e_11')!, att).sort(), ['c1', 'c4', 'c5']);
});

check('R12 B07: an event is in every state with a school listed or attending', () => {
  const e = (r: Region) => outreachEvents(data[r].events).map((x) => x.id);
  assert.deepEqual(e('IL'), ['e_11', 'e_12', 'e_15', 'e_18']);
  assert.deepEqual(e('MO'), ['e_11', 'e_16', 'e_18']);
  assert.deepEqual(by((r) => snap[r]['impact.schools']), { All: 3, IL: 1, MO: 2 });
  assert.deepEqual(by((r) => snap[r]['impact.visitors']), { All: 16, IL: 8, MO: 8 });
});

check('R12: with no school listed, the state in the location stays', () => {
  const states = eventStates({ participatingSchools: [], location: 'Kirkwood, MO 63122' }, new Map([['c1', 'IL']]), ['c1']);
  assert.deepEqual([...states].sort(), ['IL', 'MO']);
});

check('R13 B04: the last 6 and 12 months include the first day, at any hour', () => {
  for (const hour of ['09:00', '16:00', '23:30']) {
    const d = at(`2026-12-13T${hour}:00-06:00`, 'America/Chicago', () => by((r) => dashboardFigures(data[r], TODAY)));
    assert.deepEqual([d.All.activities12, d.IL.activities12, d.MO.activities12], [11, 6, 5], `12 months at ${hour}`);
    assert.deepEqual([d.All.withRecentActivity, d.IL.withRecentActivity, d.MO.withRecentActivity], [6, 4, 2], `6 months at ${hour}`);
  }
  assert.equal(addMonths('2026-08-31', -6), '2026-02-28');
});

check('R13 B04: the engagement score uses the same 6 months', () => {
  const acts = all.activities.filter((a) => a.schoolId === 'c3');
  assert.equal(computeEngagementScore([], acts, [], []).score, 10);
});

check('R13 B04: "updated in the last 12 months" is one line, by Chicago day, in Reports and the amber flag', () => {
  assert.deepEqual([snap['']['health.updated_recent'], snap['']['health.updated_older'], snap['']['health.not_dated']], [7, 1, 1]);
  const flagged = all.contacts.filter((c) => contactFreshness(c).length).map((c) => c.id);
  assert.deepEqual(flagged, ['1'], 'only the person Reports calls older');
});

check('R14 B09: the two state-run labels are one group, and an event at both counts once', () => {
  const sum = mergeCountyRows(countySummaryFromData(all.schools, all.contacts, all.events, all.activities, [], TODAY));
  const events = Object.fromEntries(sum.map((c) => [`${c.county_name}, ${c.state_code}`, c.total_events]));
  assert.deepEqual(events, { 'Madison, IL': 3, 'State-run schools, IL': 1, 'St Louis, MO': 2, 'Greene, MO': 2, 'Cook, IL': 0 });
  const reports = Object.keys(snap['']).filter((k) => k.startsWith('gaps.county.'));
  assert.deepEqual(reports.length, 5, 'Reports groups them too');
});

check('R10 B09: attendance at an archived event or a testing date puts no school "at events"', () => {
  const schools = [{ id: 'c2', county: 'A', state: 'IL' }, { id: 'c5', county: 'B', state: 'MO' }];
  const none = all.events.filter((e) => e.id === 'e_14');
  const rate = engagementRateFromData(schools, none, schoolsWithAttendance(all.activities.filter((a) => ['n12', 'n13'].includes(a.id)), TODAY, none));
  assert.deepEqual(rate.map((r) => r.engaged_schools), [0, 0]);
});

check('R15 display: a blank count is a dash, and a counted number is itself', () => {
  const page = source('src/pages/EventsPage.tsx');
  assert.doesNotMatch(page, /count \?\? 0/, 'the Attendees column shows 0 for a blank');
  assert.match(page, /countText\(/);
  const form = (attendeeCountStr: string) => eventSchema.safeParse({ name: 'A', type: 'workshop', date: '2026-11-12T09:00', participatingSchools: [], attendeeCountStr }).success;
  assert.deepEqual(['', '1', '100000', '0', '100001'].map(form), [true, true, true, false, false], 'the form keeps its minimum of 1');
});

check('R16: a student count under 5, zero included, reads "fewer than 5"', () => {
  assert.deepEqual([0, 4, 5].map(studentCountText), ['fewer than 5', 'fewer than 5', '5']);
});

// ── Other findings ────────────────────────────────────────────────────────────────

const groups = (r: Region) => priorityLists(data[r].schools, data[r].contacts, data[r].activities, data[r].events, TODAY);

check('B05: the four Priorities groups hold every listed school once, in each region', () => {
  for (const r of REGIONS) {
    const g = groups(r);
    const ids = [g.recent, g.neverReached, g.noContact, g.older ?? []].flat().map((x) => x.schoolId);
    assert.deepEqual(ids.sort(), data[r].schools.map((s) => s.id).sort(), r || 'All');
  }
  assert.deepEqual(groups('').older.map((x) => x.schoolId), ['c8', 'c1', 'c6'], 'longest wait first, then by name');
});

check('B06: first-time schools by month add up to the term figure', () => {
  const months = monthly(all.activities, all.schools, TERM).months;
  assert.deepEqual(months.map((m) => m.newSchoolIds.length), [0, 0, 3, 1, 0]);
  assert.equal(reach(all.schools, all.activities, TERM).firstTimeIds.length, 4);
});

check('Follow-ups: a call, email, visit or other counts, and the label says so', () => {
  assert.deepEqual(by((r) => snap[r]['impact.followed']), { All: 1, IL: 0, MO: 1 });
  for (const f of ['components/reports/ReportSections.tsx', 'pages/MeetingSummaryPage.tsx', 'constants/columnHelp.ts']) {
    assert.doesNotMatch(source(`src/${f}`), /call, email or visit/, f);
    assert.match(source(`src/${f}`), /call, email, visit or other/, f);
  }
});

check('Event impact: with nothing linked, a plain sentence instead of zeros', () => {
  const unlinked = all.activities.map((a) => ({ ...a, eventId: undefined }));
  const none = 'No attendance lists are linked to events yet';
  assert.deepEqual(eventImpact(all.events, unlinked, all.schools, TERM, TODAY), []);
  assert.equal(noImpactText(unlinked, 'Fall 2026'), none);
  assert.equal(noImpactText(all.activities.filter((a) => a.id === 'n9'), 'Fall 2026'), none, 'a linked visit is not attendance');
  assert.equal(noImpactText(all.activities, 'Spring 2026'), 'No event in Spring 2026 has attendance linked to it');
  for (const f of ['components/reports/ReportSections', 'pages/MeetingSummaryPage']) assert.match(source(`src/${f}.tsx`), /noImpact/, f);
});

check('B10: the setup box counts imported activities and lists that count, and says what they are', () => {
  const s = setupStatus(all, TODAY);
  assert.deepEqual([s.importedActivities, s.importedLists], [5, 3]);
  const page = source('src/pages/ReportsPage.tsx');
  assert.doesNotMatch(page, /imported rows so far|scraper has run by hand/);
  assert.match(page, /not typed in by hand/);
});

check('B12: SIUE totals never mix two uploads', async () => {
  const row = (batch_id: string) => [{ term: 'Fall 2026', batch_id }];
  // Upload A is replaced by B after the first request has answered.
  let n = 0;
  const replaced = () => Promise.resolve(row(n++ < 1 ? 'A' : 'B'));
  const got = await readStudentParts({ uploads: replaced, counts: replaced, other: replaced });
  assert.deepEqual([got.uploads, got.counts, got.other].flat().map((x) => x.batch_id), ['B', 'B', 'B']);
  // Never settles: an error, not a mixed total.
  let m = 0;
  const changing = () => Promise.resolve(row(String(m++)));
  await assert.rejects(readStudentParts({ uploads: changing, counts: changing, other: changing }), /being replaced/);
});

check('B15: program coverage counts schools with an active program, not programs', () => {
  const p = (schoolId: string, isActive = true) => ({ schoolId, isActive, category: 'robotics' as ProgramCategory });
  assert.deepEqual([...programCoverage([p('c1'), p('c1'), p('c6', false), p('c9')], new Set(['c1', 'c6']))], [['robotics', 1]]);
  assert.match(source('src/hooks/useCountyAnalytics.ts'), /programCoverage\(/, 'the Counties chart uses the same rule');
});

check('R3 backup: Export database keeps the rows the counts leave out', () => {
  const page = source('src/pages/SettingsPage.tsx');
  const body = page.slice(page.indexOf('exportDatabase({'), page.indexOf('})', page.indexOf('exportDatabase({')));
  assert.match(body, /events: stored\.events/);
  assert.match(body, /activities: stored\.activities/);
});

// ── Checks that must hold ─────────────────────────────────────────────────────────

check('IL + MO = All for every Reports count of schools, people, activities and visitors', () => {
  const perEvent = /^events\.|^impact\.events$/;
  const notAdditive = /^activity\.months_with_data$|^reach\.state\.|^coverage\.state\./;
  const keys = new Set(REGIONS.flatMap((r) => Object.keys(snap[r])));
  let compared = 0;
  for (const k of keys) {
    if (perEvent.test(k) || notAdditive.test(k)) continue;
    compared++;
    assert.equal((snap.IL[k] ?? 0) + (snap.MO[k] ?? 0), snap[''][k] ?? 0, k);
  }
  assert.ok(compared > 60, `${compared} figures compared`);
});

check('Events: IL + MO - in both + no state = All', () => {
  const ids = (r: Region) => new Set(outreachEvents(data[r].events).map((e) => e.id));
  const [a, il, mo] = [ids(''), ids('IL'), ids('MO')];
  const both = [...il].filter((x) => mo.has(x)).length, none = [...a].filter((x) => !il.has(x) && !mo.has(x)).length;
  assert.deepEqual([il.size, mo.size, both, none], [4, 3, 2, 1]);
  assert.equal(il.size + mo.size - both + none, a.size);
});

check('Generate Lists: addresses + without email + duplicates + invalid = contacts', () => {
  for (const r of REGIONS) {
    const list = buildContactList({ ...data[r], activitiesFailed: false }, {
      county: '', role: '', schoolType: '', eventId: '', activeOnly: true, includeUnverified: true, limitIds: null }, TODAY).contacts;
    const e = buildEmailList(list);
    assert.equal(e.addresses.length + e.noEmail + e.duplicates + e.invalid.length, list.length, r || 'All');
    if (!r) assert.deepEqual([list.length, e.addresses.length, e.noEmail, e.duplicates, e.invalid.length], [8, 3, 2, 2, 1]);
  }
});

check('The Dashboard, Reports and Meeting summary show the same figure for the same definition', () => {
  const year = { start: addMonths(TODAY, -12), end: TODAY };
  for (const r of REGIONS) {
    const s = snap[r], d = dash[r], label = r || 'All', g = groups(r);
    assert.equal(d.upcomingEvents, s['events.upcoming'], `${label}: upcoming events`);
    assert.equal(d.withContacts, s['coverage.with'], `${label}: schools with a contact`);
    assert.equal(d.withRecentActivity, s['schools.total'] - s['gaps.never'] - s['gaps.quiet'], `${label}: active in 6 months`);
    assert.equal(d.activities12, reportSnapshot(data[r], year, TODAY)['activity.total'], `${label}: activities in 12 months`);
    const m = meetingSummary(data[r], TERM, TODAY);
    assert.equal(m.events.upcoming, d.upcomingEvents, `${label}: Meeting summary upcoming`);
    const p = m.priorities;
    assert.equal(p.recentlyInTouch + p.neverReached + p.noContactPerson + p.contactedBefore, s['schools.total'], `${label}: Meeting summary groups`);
    assert.equal(p.contactedBefore, g.older.length);
  }
});

await_all();
async function await_all() {
  await Promise.all(pending);
  const rules = [...source('docs/numbers.md').matchAll(/^\| (R\d+) /gm)].map((m) => m[1]);
  check('Every rule in docs/numbers.md has a test', () => {
    assert.ok(rules.length >= 16, `${rules.length} rules found`);
    assert.deepEqual(rules.filter((r) => !names.some((n) => n.split(/[ :]/).includes(r))), []);
  });
  console.log(`verify:numbers  ${names.length - failed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
