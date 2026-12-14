/**
 * The Reports page's figures, as plain functions of the loaded data, so each can be
 * tested and checked against the database (db/checks/reports_checks.sql gives the
 * same figures from SQL; scripts/verify-reports-sql.ts compares the two).
 *
 * Every figure comes with the ids behind it, so the number on the page and the list
 * it opens are the same thing and can't disagree.
 *
 * Dates are compared as "YYYY-MM-DD" day strings, never as Date objects, so a
 * date-only value can't shift a day across time zones. The functions take data
 * already limited to the IL/MO choice (scopeToRegion) and read no clock: "today" is
 * always passed in.
 */
import type { ActivityRecord, Contact, Event, School } from '../types';
import { countyGroupName } from './counties';
import { eventSchoolIds, eventTiming, isAttendance, isTestingDate } from './events';
import { chicagoParts } from './eventTime';
import {
  FOLLOW_UP_DAYS,
  IN_APP_LOGGING_START,
  QUIET_MONTHS,
  SCHOOL_YEAR_START,
  SIUE_TERMS,
  UPDATED_RECENT_MONTHS,
  type Term,
} from '../constants/reportSettings';

/** A calendar day, "YYYY-MM-DD". */
export type Day = string;

export interface DayRange {
  start: Day;
  end: Day;
}

// ── Days ────────────────────────────────────────────────────────────────────────

/** The day part of a stored date or timestamp ("2026-09-28T12:00:00" → "2026-09-28"). */
export function dayOf(value: string): Day {
  return value.slice(0, 10);
}

function parts(day: Day): [number, number, number] {
  return [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))];
}

function fromUTC(ms: number): Day {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: Day, n: number): Day {
  const [y, m, d] = parts(day);
  return fromUTC(Date.UTC(y, m - 1, d + n));
}

/** Months later or earlier, clamped to the month's last day (Mar 31 − 1 month = Feb 28). */
export function addMonths(day: Day, n: number): Day {
  const [y, m, d] = parts(day);
  const lastDay = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return fromUTC(Date.UTC(y, m - 1 + n, Math.min(d, lastDay)));
}

/** The first day of "the last n months" up to a day, itself included (docs/numbers.md R13). */
export function monthsBack(asOf: Day, n: number): Day {
  return addMonths(asOf, -n);
}

export function daysBetween(from: Day, to: Day): number {
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function inRange(day: Day, range: DayRange): boolean {
  return day >= range.start && day <= range.end;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

/** "Sep 28, 2026". */
export function formatDay(day: Day): string {
  const [y, m, d] = parts(day);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
}

/** "Aug 24 – Oct 27, 2026", or with both years when they differ. */
export function formatRange(range: DayRange): string {
  const [y1, m1, d1] = parts(range.start);
  const y2 = parts(range.end)[0];
  const left = y1 === y2 ? `${MONTHS[m1 - 1].slice(0, 3)} ${d1}` : formatDay(range.start);
  return `${left} – ${formatDay(range.end)}`;
}

/** "2026-09" for a day. */
export function monthOf(day: Day): string {
  return day.slice(0, 7);
}

/** "September 2026" for "2026-09". */
export function formatMonth(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

// ── Date ranges ─────────────────────────────────────────────────────────────────

export type RangePreset = 'month' | 'semester' | 'year' | 'custom';

export interface ReportRange extends DayRange {
  preset: RangePreset;
  /** What the range is called on the page: "Fall 2026", "October 2026". */
  label: string;
  /** The period's own last day. `end` stops at today when the period isn't over. */
  periodEnd: Day;
}

/**
 * The days a preset covers, up to today. "This semester" is the SIUE term holding
 * today, or the last one to end when today falls between terms (labelled with its end); "This year" is the
 * school year (Aug 1 – Jul 31). A custom range is used as given (start ≤ end).
 */
export function resolveRange(
  preset: RangePreset,
  today: Day,
  custom?: DayRange,
  terms: Term[] = SIUE_TERMS,
): ReportRange {
  const upToToday = (periodEnd: Day) => (periodEnd < today ? periodEnd : today);

  if (preset === 'custom' && custom && custom.start <= custom.end) {
    return { preset, start: custom.start, end: custom.end, periodEnd: custom.end, label: 'Custom range' };
  }
  if (preset === 'semester') {
    const current = terms.find((t) => inRange(today, t));
    const term = current ?? [...terms].filter((t) => t.end < today).sort((a, b) => (a.end < b.end ? 1 : -1))[0];
    if (term) {
      // Between terms: the one that just ended, labelled with its end, "Fall 2026 (ended Dec 18)".
      const label = current ? term.name : `${term.name} (ended ${formatDay(term.end).replace(/, \d{4}$/, '')})`;
      return { preset, start: term.start, end: upToToday(term.end), periodEnd: term.end, label };
    }
  }
  if (preset === 'year') {
    const [y, m, d] = parts(today);
    const startYear = m > SCHOOL_YEAR_START.month || (m === SCHOOL_YEAR_START.month && d >= SCHOOL_YEAR_START.day) ? y : y - 1;
    const start = `${startYear}-${String(SCHOOL_YEAR_START.month).padStart(2, '0')}-${String(SCHOOL_YEAR_START.day).padStart(2, '0')}`;
    const periodEnd = addDays(addMonths(start, 12), -1);
    return { preset, start, end: upToToday(periodEnd), periodEnd, label: `School year ${startYear}–${String(startYear + 1).slice(2)}` };
  }
  // 'month', and the fallback when no term is on the calendar yet.
  const start = `${today.slice(0, 8)}01`;
  const periodEnd = addDays(addMonths(start, 1), -1);
  return { preset: 'month', start, end: today, periodEnd, label: formatMonth(monthOf(today)) };
}

export interface Comparison {
  kind: 'last-year' | 'previous' | 'none';
  range: DayRange | null;
  /** Always shown next to a comparison: what it is compared with, or why there's none. */
  label: string;
  /** Set when the compared period starts before in-app logging: it holds imported lists only. */
  note?: string;
}

/**
 * What a range is compared with: the same dates last year when logging covered all
 * of them, otherwise the same number of days just before, otherwise nothing. A
 * period from before logging started would read as a false zero, so it's never used.
 */
export function comparisonFor(range: DayRange, loggingStart: Day | null, inAppStart: Day = IN_APP_LOGGING_START): Comparison {
  const covered = (r: DayRange) => loggingStart !== null && loggingStart <= r.start;
  const note = (r: DayRange) => (r.start < inAppStart
    ? { note: `In-app logging started ${formatDay(inAppStart)}; earlier years include imported lists only.` }
    : {});
  const lastYear = { start: addMonths(range.start, -12), end: addMonths(range.end, -12) };
  if (covered(lastYear)) {
    return { kind: 'last-year', range: lastYear, label: `the same dates last year (${formatRange(lastYear)})`, ...note(lastYear) };
  }
  const length = daysBetween(range.start, range.end) + 1;
  const previous = { start: addDays(range.start, -length), end: addDays(range.start, -1) };
  if (covered(previous)) {
    return { kind: 'previous', range: previous, label: `the ${length} days before (${formatRange(previous)})`, ...note(previous) };
  }
  return {
    kind: 'none',
    range: null,
    label: loggingStart
      ? `No comparison yet: outreach logging started ${formatDay(loggingStart)}`
      : 'No comparison yet: no outreach has been logged',
  };
}

// ── Outreach logging ────────────────────────────────────────────────────────────

export interface LoggingStatus {
  /** The first logged activity's day, or null when nothing is logged. */
  start: Day | null;
  total: number;
}

/** When logging started and how much there is. Pass every activity, not one state's. */
export function loggingStatus(activities: ActivityRecord[]): LoggingStatus {
  let start: Day | null = null;
  for (const a of activities) {
    const d = dayOf(a.date);
    if (start === null || d < start) start = d;
  }
  return { start, total: activities.length };
}

// ── Reach ───────────────────────────────────────────────────────────────────────

/**
 * Activities dated on or before today. A future-dated activity (up to 2 years ahead) is
 * planned, not done: it counts in no figure until its day. The page applies this to
 * everything it passes in; the SQL check does the same (act: day <= today).
 */
export function activitiesUpTo(activities: ActivityRecord[], today: Day): ActivityRecord[] {
  return activities.filter((a) => dayOf(a.date) <= today);
}

/** Activities whose school is on the list (an archived school's activities aren't). */
function onListedSchools(activities: ActivityRecord[], schools: School[]): ActivityRecord[] {
  const ids = new Set(schools.map((s) => s.id));
  return activities.filter((a) => ids.has(a.schoolId));
}

/** The activities every count starts from: at a listed school, dated today or earlier
 *  (docs/numbers.md R3). */
export function countedActivities(activities: ActivityRecord[], schools: School[], today: Day): ActivityRecord[] {
  return onListedSchools(activitiesUpTo(activities, today), schools);
}

/** Each school's first logged activity day. */
export function firstActivityDays(activities: ActivityRecord[]): Map<string, Day> {
  const first = new Map<string, Day>();
  for (const a of activities) {
    const d = dayOf(a.date);
    const seen = first.get(a.schoolId);
    if (!seen || d < seen) first.set(a.schoolId, d);
  }
  return first;
}

export interface StateCount {
  total: number;
  ids: string[];
}

export interface Reach {
  totalSchools: number;
  /** Schools with at least one logged activity in the range (any type). */
  engagedIds: string[];
  /** Engaged schools whose first-ever activity is in the range. */
  firstTimeIds: string[];
  /** Per state: its schools, and the engaged ones. */
  byState: Record<string, StateCount>;
}

/**
 * Engaged = at least one logged activity in the range, attendance
 * included. Being listed on an event doesn't count.
 */
export function reach(schools: School[], activities: ActivityRecord[], range: DayRange): Reach {
  const listed = onListedSchools(activities, schools);
  const engaged = new Set(listed.filter((a) => inRange(dayOf(a.date), range)).map((a) => a.schoolId));
  const first = firstActivityDays(listed);
  const byState: Record<string, StateCount> = {};
  for (const s of schools) {
    const entry = (byState[s.state || '(none)'] ??= { total: 0, ids: [] });
    entry.total++;
    if (engaged.has(s.id)) entry.ids.push(s.id);
  }
  const engagedIds = schools.filter((s) => engaged.has(s.id)).map((s) => s.id);
  return {
    totalSchools: schools.length,
    engagedIds,
    firstTimeIds: engagedIds.filter((id) => inRange(first.get(id)!, range)),
    byState,
  };
}

// ── Activity ────────────────────────────────────────────────────────────────────

export interface ActivitySummary {
  /** Activity ids in the range, on listed schools. */
  ids: string[];
  /** Activity ids by activity_type. */
  byType: Record<string, string[]>;
  /** Visitors: the sum of every visitor count, from logged visits and attendance. */
  visitors: number;
  /** The activities those visitors come from (the ones with a count). */
  visitorRowIds: string[];
}

export function activitySummary(activities: ActivityRecord[], schools: School[], range: DayRange): ActivitySummary {
  const rows = onListedSchools(activities, schools).filter((a) => inRange(dayOf(a.date), range));
  const byType: Record<string, string[]> = {};
  for (const a of rows) (byType[a.activityType] ??= []).push(a.id);
  const visitorRows = rows.filter((a) => a.attendeeCount);
  return {
    ids: rows.map((a) => a.id),
    byType,
    visitors: visitorRows.reduce((sum, a) => sum + (a.attendeeCount ?? 0), 0),
    visitorRowIds: visitorRows.map((a) => a.id),
  };
}

export interface MonthRow {
  month: string;
  activityIds: string[];
  byType: Record<string, number>;
  /** Schools with activity that month, and those reached for the first time in it: their
   *  first-ever activity is that month and inside the range, so the months add up to reach. */
  schoolIds: string[];
  newSchoolIds: string[];
  visitors: number;
}

export interface Monthly {
  months: MonthRow[];
  /** Months in the range with at least one activity: the trend chart needs MIN_MONTHS_FOR_TREND. */
  monthsWithData: number;
}

/** One row per calendar month the range touches, oldest first. */
export function monthly(activities: ActivityRecord[], schools: School[], range: DayRange): Monthly {
  const listed = onListedSchools(activities, schools);
  const first = firstActivityDays(listed);
  const months: MonthRow[] = [];
  for (let m = monthOf(range.start); m <= monthOf(range.end); m = monthOf(addMonths(`${m}-01`, 1))) {
    months.push({ month: m, activityIds: [], byType: {}, schoolIds: [], newSchoolIds: [], visitors: 0 });
  }
  const index = new Map(months.map((row) => [row.month, row]));
  for (const a of listed) {
    const d = dayOf(a.date);
    if (!inRange(d, range)) continue;
    const row = index.get(monthOf(d))!;
    row.activityIds.push(a.id);
    row.byType[a.activityType] = (row.byType[a.activityType] ?? 0) + 1;
    if (!row.schoolIds.includes(a.schoolId)) {
      row.schoolIds.push(a.schoolId);
      const firstDay = first.get(a.schoolId)!;
      if (inRange(firstDay, range) && monthOf(firstDay) === row.month) row.newSchoolIds.push(a.schoolId);
    }
    if (a.attendeeCount) row.visitors += a.attendeeCount;
  }
  return { months, monthsWithData: months.filter((row) => row.activityIds.length > 0).length };
}

// ── Contact coverage ────────────────────────────────────────────────────────────

export interface CountyCoverage {
  state: string;
  county: string;
  schoolIds: string[];
  /** Schools here with no active contact. */
  withoutIds: string[];
}

export interface ContactCoverage {
  /** Contacts on listed schools, and the active ones. */
  contactIds: string[];
  activeContactIds: string[];
  /** Schools with at least one active contact, and those with none. */
  withIds: string[];
  withoutIds: string[];
  byState: Record<string, { total: number; withoutIds: string[] }>;
  /** Lowest share covered first, then the most schools. */
  byCounty: CountyCoverage[];
  /** Schools by how many active contacts they have: "0", "1", "2-5", "6-15", "16+". */
  buckets: Record<string, string[]>;
}

export const NO_COUNTY = '(no county)';

/** The county a school is counted under: the state-run labels are one group, as on the
 *  Counties pages (docs/numbers.md R14). */
export function countyOf(school: Pick<School, 'county'>): string {
  return countyGroupName(school.county.trim()) || NO_COUNTY;
}

function bucket(n: number): string {
  if (n === 0) return '0';
  if (n === 1) return '1';
  if (n <= 5) return '2-5';
  if (n <= 15) return '6-15';
  return '16+';
}

export function contactCoverage(schools: School[], contacts: Contact[]): ContactCoverage {
  const ids = new Set(schools.map((s) => s.id));
  const listed = contacts.filter((c) => ids.has(c.schoolId));
  const active = listed.filter((c) => c.isActive);
  const perSchool = new Map<string, number>();
  for (const c of active) perSchool.set(c.schoolId, (perSchool.get(c.schoolId) ?? 0) + 1);

  const byState: ContactCoverage['byState'] = {};
  const counties = new Map<string, CountyCoverage>();
  const buckets: Record<string, string[]> = { '0': [], '1': [], '2-5': [], '6-15': [], '16+': [] };
  for (const s of schools) {
    const n = perSchool.get(s.id) ?? 0;
    const st = (byState[s.state || '(none)'] ??= { total: 0, withoutIds: [] });
    st.total++;
    const county = countyOf(s);
    const key = `${s.state}|${county}`;
    const c = counties.get(key) ?? { state: s.state, county, schoolIds: [], withoutIds: [] };
    c.schoolIds.push(s.id);
    if (n === 0) {
      st.withoutIds.push(s.id);
      c.withoutIds.push(s.id);
    }
    counties.set(key, c);
    buckets[bucket(n)].push(s.id);
  }
  const share = (c: CountyCoverage) => (c.schoolIds.length - c.withoutIds.length) / c.schoolIds.length;
  return {
    contactIds: listed.map((c) => c.id),
    activeContactIds: active.map((c) => c.id),
    withIds: schools.filter((s) => perSchool.has(s.id)).map((s) => s.id),
    withoutIds: schools.filter((s) => !perSchool.has(s.id)).map((s) => s.id),
    byState,
    byCounty: [...counties.values()].sort((a, b) => share(a) - share(b) || b.schoolIds.length - a.schoolIds.length
      || (a.state + a.county).localeCompare(b.state + b.county)),
    buckets,
  };
}

// ── Events ──────────────────────────────────────────────────────────────────────

const hasDate = (e: Event): e is Event & { date: string } => e.date !== null;

export interface EventSummary {
  /** Outreach events (testing dates left out) in the range that have happened (day ≤ today). */
  pastIds: string[];
  /** Outreach events from today on, soonest first, with no end. */
  upcomingIds: string[];
  upcomingByMonth: Record<string, number>;
  /** Upcoming events that list at least one school. */
  upcomingWithSchoolsIds: string[];
}

export function eventSummary(events: Event[], range: DayRange, today: Day): EventSummary {
  // An event with no date is neither upcoming nor past (eventTiming).
  const outreach = events.filter((e) => !isTestingDate(e)).filter(hasDate);
  const upcoming = outreach
    .filter((e) => eventTiming(e, today) === 'upcoming')
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id)));
  const upcomingByMonth: Record<string, number> = {};
  for (const e of upcoming) upcomingByMonth[monthOf(dayOf(e.date))] = (upcomingByMonth[monthOf(dayOf(e.date))] ?? 0) + 1;
  return {
    pastIds: outreach.filter((e) => inRange(dayOf(e.date), range) && eventTiming(e, today) === 'past').map((e) => e.id),
    upcomingIds: upcoming.map((e) => e.id),
    upcomingByMonth,
    upcomingWithSchoolsIds: upcoming.filter((e) => eventSchoolIds(e).length > 0).map((e) => e.id),
  };
}

export interface EventImpact {
  eventId: string;
  day: Day;
  /** Schools with attendance for the event (listed schools only). */
  schoolIds: string[];
  /** Visitors: the visitor counts on that attendance. */
  visitors: number;
  /** Of those schools, the ones with a call, email, visit or other within FOLLOW_UP_DAYS after. */
  followedIds: string[];
  /** The follow-up window hasn't closed yet: the rate isn't final. */
  windowOpen: boolean;
}

/**
 * Events in the range that are past and have attendance (docs/numbers.md R10: the type
 * "Event attendance" linked to the event, imported or logged by hand), most schools
 * first. Events without it aren't ranked: their listed schools are mostly the calendar a
 * scraped event came from, not who attended. A follow-up is a call, email, visit or other
 * activity with the school in the FOLLOW_UP_DAYS days after the event, not itself
 * attendance and not linked to the same event. ("Other" is to confirm with Dr. Gordon.)
 */
export function eventImpact(events: Event[], activities: ActivityRecord[], schools: School[], range: DayRange, today: Day): EventImpact[] {
  const listed = onListedSchools(activities, schools);
  return events
    .filter((e) => !isTestingDate(e)).filter(hasDate)
    .filter((e) => inRange(dayOf(e.date), range) && eventTiming(e, today) === 'past')
    .map((e) => {
      const day = dayOf(e.date);
      const until = addDays(day, FOLLOW_UP_DAYS);
      const rows = listed.filter((a) => isAttendance(a) && a.eventId === e.id);
      const schoolIds = [...new Set(rows.map((a) => a.schoolId))];
      const followedIds = schoolIds.filter((id) => listed.some((a) => a.schoolId === id
        && !isAttendance(a) && a.eventId !== e.id
        && dayOf(a.date) > day && dayOf(a.date) <= until));
      return { eventId: e.id, day, schoolIds, visitors: rows.reduce((n, a) => n + (a.attendeeCount ?? 0), 0), followedIds, windowOpen: until >= today };
    })
    .filter((x) => x.schoolIds.length > 0)
    .sort((a, b) => b.schoolIds.length - a.schoolIds.length || b.visitors - a.visitors
      || (a.day < b.day ? 1 : a.day > b.day ? -1 : a.eventId.localeCompare(b.eventId)));
}

/** What to say when no event in the range has attendance. Pass every state's activities:
 *  the first answer is about all of them, not the region chosen. */
export function noImpactText(activities: ActivityRecord[], rangeLabel: string): string {
  return activities.some((a) => isAttendance(a) && a.eventId)
    ? `No event in ${rangeLabel} has attendance linked to it`
    : 'No attendance lists are linked to events yet';
}

// ── Coverage gaps ───────────────────────────────────────────────────────────────

export interface Gaps {
  /** Schools with no activity on or before asOf. */
  neverIds: string[];
  /** Schools whose last activity is more than QUIET_MONTHS before asOf. */
  quietIds: string[];
  /** "State|County" keys of counties where no school has any activity. */
  untouchedCounties: string[];
  /** Per county: its schools and those with any activity; lowest share contacted first. */
  byCounty: { state: string; county: string; schoolIds: string[]; contactedIds: string[] }[];
  /** The day a school's last activity must be before to count as quiet. */
  quietBefore: Day;
}

export function gaps(schools: School[], activities: ActivityRecord[], asOf: Day): Gaps {
  const last = new Map<string, Day>();
  for (const a of onListedSchools(activities, schools)) {
    const d = dayOf(a.date);
    if (d > asOf) continue;
    const seen = last.get(a.schoolId);
    if (!seen || d > seen) last.set(a.schoolId, d);
  }
  const quietBefore = monthsBack(asOf, QUIET_MONTHS);
  const counties = new Map<string, Gaps['byCounty'][number]>();
  for (const s of schools) {
    const county = countyOf(s);
    const key = `${s.state}|${county}`;
    const c = counties.get(key) ?? { state: s.state, county, schoolIds: [], contactedIds: [] };
    c.schoolIds.push(s.id);
    if (last.has(s.id)) c.contactedIds.push(s.id);
    counties.set(key, c);
  }
  const share = (c: Gaps['byCounty'][number]) => c.contactedIds.length / c.schoolIds.length;
  return {
    neverIds: schools.filter((s) => !last.has(s.id)).map((s) => s.id),
    quietIds: schools.filter((s) => last.has(s.id) && last.get(s.id)! < quietBefore).map((s) => s.id),
    untouchedCounties: [...counties.values()].filter((c) => c.contactedIds.length === 0).map((c) => `${c.state}|${c.county}`).sort(),
    byCounty: [...counties.values()].sort((a, b) => share(a) - share(b) || b.schoolIds.length - a.schoolIds.length
      || (a.state + a.county).localeCompare(b.state + b.county)),
    quietBefore,
  };
}

// ── Data health ─────────────────────────────────────────────────────────────────

export interface DataHealth {
  /** Contacts on listed schools by when they were last updated (db/027: a real change),
   *  the same 12-month rule as the amber flag. Not dated = updated_at is blank. */
  updatedRecentIds: string[];
  updatedOlderIds: string[];
  notDatedIds: string[];
  /** Contacts the scraper has ever seen. */
  scrapedContactIds: string[];
  /** Schools by the scraper's last check of their website; "unchecked" when never checked. */
  siteStatus: Record<string, string[]>;
  noCountyIds: string[];
  /** The day an update must be on or after to count as recent. */
  recentFrom: Day;
}

export function dataHealth(schools: School[], contacts: Contact[], asOf: Day): DataHealth {
  const ids = new Set(schools.map((s) => s.id));
  const listed = contacts.filter((c) => ids.has(c.schoolId));
  const recentFrom = monthsBack(asOf, UPDATED_RECENT_MONTHS);
  const updated = (c: Contact) => (c.lastUpdatedAt ? chicagoParts(c.lastUpdatedAt).date : null);
  const siteStatus: Record<string, string[]> = { working: [], broken: [], not_found: [], unchecked: [] };
  for (const s of schools) siteStatus[s.sourceStatus ?? 'unchecked'].push(s.id);
  return {
    // An update after asOf (a range in the past) counts as recent: it's known to be current.
    updatedRecentIds: listed.filter((c) => { const v = updated(c); return v !== null && v >= recentFrom; }).map((c) => c.id),
    updatedOlderIds: listed.filter((c) => { const v = updated(c); return v !== null && v < recentFrom; }).map((c) => c.id),
    notDatedIds: listed.filter((c) => updated(c) === null).map((c) => c.id),
    scrapedContactIds: listed.filter((c) => c.lastScrapedAt).map((c) => c.id),
    siteStatus,
    noCountyIds: schools.filter((s) => !s.county.trim()).map((s) => s.id),
    recentFrom,
  };
}

// ── Snapshot: every figure as a plain number ───────────────────────────────────

export interface ReportInput {
  schools: School[];
  contacts: Contact[];
  events: Event[];
  activities: ActivityRecord[];
}

/**
 * Every figure on the page as a number, keyed the same way as the JSON from
 * db/checks/reports_checks.sql, so the two can be compared key by key.
 */
export function reportSnapshot(data: ReportInput, range: DayRange, today: Day): Record<string, number> {
  const { schools, contacts, events } = data;
  const activities = countedActivities(data.activities, schools, today);
  const r = reach(schools, activities, range);
  const act = activitySummary(activities, schools, range);
  const mon = monthly(activities, schools, range);
  const cov = contactCoverage(schools, contacts);
  const ev = eventSummary(events, range, today);
  const fu = eventImpact(events, activities, schools, range, today);
  const g = gaps(schools, activities, range.end);
  const h = dataHealth(schools, contacts, range.end);
  const out: Record<string, number> = {
    'schools.total': r.totalSchools,
    'reach.engaged': r.engagedIds.length,
    'reach.first_time': r.firstTimeIds.length,
    'activity.total': act.ids.length,
    'activity.visitors': act.visitors,
    'activity.visitor_rows': act.visitorRowIds.length,
    'activity.months_with_data': mon.monthsWithData,
    'contacts.total': cov.contactIds.length,
    'contacts.active': cov.activeContactIds.length,
    'coverage.with': cov.withIds.length,
    'coverage.without': cov.withoutIds.length,
    'events.past': ev.pastIds.length,
    'events.upcoming': ev.upcomingIds.length,
    'events.upcoming_with_schools': ev.upcomingWithSchoolsIds.length,
    'impact.events': fu.length,
    'impact.schools': fu.reduce((n, e) => n + e.schoolIds.length, 0),
    'impact.visitors': fu.reduce((n, e) => n + e.visitors, 0),
    'impact.followed': fu.reduce((n, e) => n + e.followedIds.length, 0),
    'impact.closed_schools': fu.filter((e) => !e.windowOpen).reduce((n, e) => n + e.schoolIds.length, 0),
    'impact.closed_followed': fu.filter((e) => !e.windowOpen).reduce((n, e) => n + e.followedIds.length, 0),
    'gaps.never': g.neverIds.length,
    'gaps.quiet': g.quietIds.length,
    'gaps.untouched_counties': g.untouchedCounties.length,
    'health.updated_recent': h.updatedRecentIds.length,
    'health.updated_older': h.updatedOlderIds.length,
    'health.not_dated': h.notDatedIds.length,
    'health.scraped_contacts': h.scrapedContactIds.length,
    'health.no_county': h.noCountyIds.length,
  };
  for (const [state, s] of Object.entries(r.byState)) {
    out[`reach.state.${state}.total`] = s.total;
    out[`reach.state.${state}.engaged`] = s.ids.length;
  }
  for (const [state, s] of Object.entries(cov.byState)) out[`coverage.state.${state}.without`] = s.withoutIds.length;
  for (const [b, list] of Object.entries(cov.buckets)) out[`coverage.bucket.${b}`] = list.length;
  for (const c of cov.byCounty) {
    out[`coverage.county.${c.state}|${c.county}.total`] = c.schoolIds.length;
    out[`coverage.county.${c.state}|${c.county}.without`] = c.withoutIds.length;
  }
  for (const c of g.byCounty) out[`gaps.county.${c.state}|${c.county}.contacted`] = c.contactedIds.length;
  for (const [type, list] of Object.entries(act.byType)) out[`activity.type.${type}`] = list.length;
  for (const row of mon.months) if (row.activityIds.length) {
    out[`month.${row.month}.activities`] = row.activityIds.length;
    out[`month.${row.month}.schools`] = row.schoolIds.length;
    out[`month.${row.month}.new_schools`] = row.newSchoolIds.length;
    out[`month.${row.month}.visitors`] = row.visitors;
  }
  for (const [m, n] of Object.entries(ev.upcomingByMonth)) out[`events.upcoming.${m}`] = n;
  for (const [status, list] of Object.entries(h.siteStatus)) out[`health.site.${status}`] = list.length;
  return out;
}
