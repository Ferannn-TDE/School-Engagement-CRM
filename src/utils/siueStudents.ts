// SIUE student counts (db/033): display rules and term helpers shared by every page.
// Counts only. Every count shown or exported goes through studentCountText, so a
// number under 5 never appears: it reads "fewer than 5".

import { SIUE_TERMS, type Term } from '../constants/reportSettings';
import type { ActivityRecord, School } from '../types';
import type { SiueStudentData, SiueStudentOther, SiueStudentType } from '../types/siueStudents';
import { countyOf, dayOf, type Day } from './reports';
import { formatCount } from './numbers';

/** Below this, a count is shown as "fewer than 5". */
export const SMALL_COUNT = 5;
export const FEWER_THAN = `fewer than ${SMALL_COUNT}`;

/** Every displayed or exported count: "fewer than 5" under 5, else the number with commas. */
export function studentCountText(n: number): string {
  return n < SMALL_COUNT ? FEWER_THAN : formatCount(n);
}

/** "12 students", "fewer than 5 students", "1 student" never appears. */
export function studentsText(n: number): string {
  return n < SMALL_COUNT ? `${FEWER_THAN} students` : `${formatCount(n)} students`;
}

/**
 * For sorting a column of counts: every count under 5 sorts as one tied value, so the
 * order of hidden counts never gives them away. 0 (none) sorts below them.
 */
export function sortableCount(n: number): number {
  if (n <= 0) return 0;
  return n < SMALL_COUNT ? 1 : n;
}

// ── Terms ──────────────────────────────────────────────────────────────────────────

const SEASON: Record<string, number> = { Spring: 1, Summer: 2, Fall: 3 };

/** Chronological order of "Fall 2026"-style terms: year, then Spring, Summer, Fall. */
export function termOrder(term: string): number {
  const m = /^(Spring|Summer|Fall) (\d{4})$/.exec(term);
  return m ? Number(m[2]) * 10 + SEASON[m[1]] : 0;
}

export const byTerm = (a: string, b: string) => termOrder(a) - termOrder(b);

/** The upload form's default: the term holding today, else the last one to start. */
export function defaultUploadTerm(today: string, terms: Term[] = SIUE_TERMS): string {
  const current = terms.find((t) => t.start <= today && today <= t.end);
  if (current) return current.name;
  const started = terms.filter((t) => t.start <= today).sort((a, b) => byTerm(a.name, b.name));
  return (started[started.length - 1] ?? terms[0])?.name ?? '';
}

// ── Figures ────────────────────────────────────────────────────────────────────────
// Pure functions of the loaded data, like utils/reports.ts, so scripts/verify-reports.ts
// can check them on a fixture and db/checks/reports_checks.sql can give the same numbers.
// They read only current uploads (the db/033 views), so uploads are never added together.
// Counts count only for schools on the list passed in: an archived school's students
// drop out, as its activities do. "Visited" means any logged or imported activity ever,
// up to today; it describes our outreach, never a cause of anyone's enrollment.


export const TYPE_ORDER: SiueStudentType[] = ['freshman', 'transfer', 'other', 'unspecified'];
const TYPE_PLURAL: Record<SiueStudentType, string> = {
  freshman: 'freshmen', transfer: 'transfers', other: 'other', unspecified: 'type not given',
};

export interface SchoolStudents {
  total: number;
  byType: Partial<Record<SiueStudentType, number>>;
}

/** Terms that have a current upload, newest first. */
export function studentTerms(data: SiueStudentData | null): string[] {
  return [...new Set((data?.uploads ?? []).map((u) => u.term))].sort((a, b) => byTerm(b, a));
}

/** The newest term with a current upload, or null when nothing has been uploaded. */
export function latestStudentTerm(data: SiueStudentData | null): string | null {
  return studentTerms(data)[0] ?? null;
}

/** Each listed school's students in a term (only schools with at least one). */
export function studentsBySchool(
  data: SiueStudentData | null,
  term: string | null,
  schools: Pick<School, 'id'>[],
  freshmenOnly = false
): Map<string, SchoolStudents> {
  const listed = new Set(schools.map((s) => s.id));
  const out = new Map<string, SchoolStudents>();
  if (!data || !term) return out;
  for (const c of data.counts) {
    if (c.term !== term || !listed.has(c.schoolId)) continue;
    if (freshmenOnly && c.studentType !== 'freshman') continue;
    const e = out.get(c.schoolId) ?? { total: 0, byType: {} };
    e.total += c.studentCount;
    e.byType[c.studentType] = (e.byType[c.studentType] ?? 0) + c.studentCount;
    out.set(c.schoolId, e);
  }
  return out;
}

/** A term's other institutions. Under IL or MO they're left out: they belong to no listed school. */
export function otherInstitutions(data: SiueStudentData | null, term: string | null, includeOther: boolean, freshmenOnly = false): SiueStudentOther[] {
  if (!data || !term || !includeOther) return [];
  return data.other.filter((o) => o.term === term && (!freshmenOnly || o.studentType === 'freshman'));
}

/** One school's students per term, newest first (for the school page). */
export function schoolStudentTerms(data: SiueStudentData | null, schoolId: string): { term: string; students: SchoolStudents }[] {
  if (!data) return [];
  const byTermMap = new Map<string, SchoolStudents>();
  for (const c of data.counts) {
    if (c.schoolId !== schoolId) continue;
    const e = byTermMap.get(c.term) ?? { total: 0, byType: {} };
    e.total += c.studentCount;
    e.byType[c.studentType] = (e.byType[c.studentType] ?? 0) + c.studentCount;
    byTermMap.set(c.term, e);
  }
  return [...byTermMap.entries()].sort((a, b) => byTerm(b[0], a[0])).map(([term, students]) => ({ term, students }));
}

/**
 * The split by type, for display, or null when it can't be shown: only when there are
 * two or more types and each is 5 or more, so a total and one side never give away a
 * hidden count. Unspecified on its own is no split.
 */
export function typeSplitText(s: SchoolStudents): string | null {
  const parts = TYPE_ORDER.map((t) => [t, s.byType[t] ?? 0] as const).filter(([, n]) => n > 0);
  if (parts.length < 2 || parts.some(([, n]) => n < SMALL_COUNT)) return null;
  return parts.map(([t, n]) => `${studentCountText(n)} ${TYPE_PLURAL[t]}`).join(' · ');
}

/** Schools with any logged or imported activity up to today (outreach ever). */
export function visitedSchoolIds(activities: ActivityRecord[], today: Day): Set<string> {
  return new Set(activities.filter((a) => dayOf(a.date) <= today).map((a) => a.schoolId));
}

export interface OutreachGroups {
  /** Visited and sends students. */
  visitedSends: string[];
  /** Visited, sends none. */
  visitedNone: string[];
  /** Never visited, but sends students. */
  neverSends: string[];
  /** Neither. */
  neither: string[];
}

/** Every listed school in exactly one of the four groups, in the schools' order. */
export function outreachGroups(schools: School[], activities: ActivityRecord[], students: Map<string, SchoolStudents>, today: Day): OutreachGroups {
  const visited = visitedSchoolIds(activities, today);
  const g: OutreachGroups = { visitedSends: [], visitedNone: [], neverSends: [], neither: [] };
  for (const s of schools) {
    const sends = (students.get(s.id)?.total ?? 0) > 0;
    if (visited.has(s.id)) (sends ? g.visitedSends : g.visitedNone).push(s.id);
    else (sends ? g.neverSends : g.neither).push(s.id);
  }
  return g;
}

/** Largest first; every count under 5 ties, then by name. */
export function byStudentsThenName(schools: Map<string, School>, students: Map<string, SchoolStudents>) {
  return (a: string, b: string) =>
    sortableCount(students.get(b)?.total ?? 0) - sortableCount(students.get(a)?.total ?? 0) ||
    (schools.get(a)?.name ?? '').localeCompare(schools.get(b)?.name ?? '');
}

/** Priorities: schools that send students but have never had any outreach, most students first. */
export function sendsNeverReached(schools: School[], activities: ActivityRecord[], students: Map<string, SchoolStudents>, today: Day): { schoolId: string; students: number }[] {
  const byId = new Map(schools.map((s) => [s.id, s]));
  return outreachGroups(schools, activities, students, today).neverSends
    .sort(byStudentsThenName(byId, students))
    .map((schoolId) => ({ schoolId, students: students.get(schoolId)!.total }));
}

export interface CountyStudents {
  county: string;
  state: string;
  students: number;
  schoolIds: string[];
}

/** Students per county (schools on the list only), most first; ties by name. */
export function studentsByCounty(schools: School[], students: Map<string, SchoolStudents>): CountyStudents[] {
  const byKey = new Map<string, CountyStudents>();
  for (const s of schools) {
    const n = students.get(s.id)?.total ?? 0;
    if (!n) continue;
    const county = countyOf(s);
    const key = `${s.state}|${county}`;
    const e = byKey.get(key) ?? { county, state: s.state, students: 0, schoolIds: [] };
    e.students += n;
    e.schoolIds.push(s.id);
    byKey.set(key, e);
  }
  return [...byKey.values()].sort((a, b) => sortableCount(b.students) - sortableCount(a.students) || a.county.localeCompare(b.county));
}

export interface TermTotal {
  term: string;
  /** From schools on the list. */
  inList: number;
  /** From other institutions (only under All). */
  other: number;
  total: number;
}

/** Each term's total, oldest first: from its current upload only. */
export function studentTrend(data: SiueStudentData | null, schools: Pick<School, 'id'>[], includeOther: boolean, freshmenOnly = false): TermTotal[] {
  return studentTerms(data).reverse().map((term) => {
    const inList = [...studentsBySchool(data, term, schools, freshmenOnly).values()].reduce((n, s) => n + s.total, 0);
    const other = otherInstitutions(data, term, includeOther, freshmenOnly).reduce((n, o) => n + o.studentCount, 0);
    return { term, inList, other, total: inList + other };
  });
}

/**
 * Every SIUE student figure as a plain number, for one term, keyed the same way as
 * db/checks/reports_checks.sql. `includeOther` is true under All (other institutions
 * belong to no state's list).
 */
export function siueStudentSnapshot(
  input: { schools: School[]; activities: ActivityRecord[]; students: SiueStudentData | null },
  term: string | null,
  today: Day,
  includeOther: boolean
): Record<string, number> {
  const { schools, activities, students: data } = input;
  const out: Record<string, number> = { 'students.terms': studentTerms(data).length };
  for (const t of studentTrend(data, schools, includeOther)) out[`students.trend.${t.term}`] = t.total;
  if (!term) return out;
  const bySchool = studentsBySchool(data, term, schools);
  const other = otherInstitutions(data, term, includeOther);
  const inList = [...bySchool.values()].reduce((n, s) => n + s.total, 0);
  const otherTotal = other.reduce((n, o) => n + o.studentCount, 0);
  out['students.in_list'] = inList;
  out['students.other'] = otherTotal;
  out['students.total'] = inList + otherTotal;
  out['students.schools'] = bySchool.size;
  for (const s of bySchool.values()) for (const [t, n] of Object.entries(s.byType)) out[`students.type.${t}`] = (out[`students.type.${t}`] ?? 0) + n;
  for (const o of other) out[`students.type.${o.studentType}`] = (out[`students.type.${o.studentType}`] ?? 0) + o.studentCount;
  for (const c of studentsByCounty(schools, bySchool)) out[`students.county.${c.state}|${c.county}`] = c.students;
  const all = outreachGroups(schools, activities, bySchool, today);
  const fresh = outreachGroups(schools, activities, studentsBySchool(data, term, schools, true), today);
  for (const [prefix, g] of [['outreach', all], ['outreach.freshmen', fresh]] as const) {
    out[`${prefix}.visited_sends`] = g.visitedSends.length;
    out[`${prefix}.visited_none`] = g.visitedNone.length;
    out[`${prefix}.never_sends`] = g.neverSends.length;
    out[`${prefix}.neither`] = g.neither.length;
  }
  out['priorities.sends_never_reached'] = sendsNeverReached(schools, activities, bySchool, today).length;
  return out;
}
