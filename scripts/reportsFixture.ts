/**
 * The Reports fixture (scripts/fixtures/reports/data.json) as the app sees it.
 *
 * The rows are in the live tables' shape so the SQL check can load them as they
 * are; this turns them into the app's types the way the services do when loading
 * (archived rows left out, activities' dates at local noon, contacts placed by their
 * junction row or else staff.school_worked_at, an archived school's contacts
 * dropped). Only the fields the Reports figures read are filled in.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ActivityRecord, Contact, Event, School } from '../src/types';
import { ContactRole, EventType } from '../src/types';
import type { ReportInput } from '../src/utils/reports';
import { storedEventTime } from '../src/utils/eventTime';
import { listedActivities, listedEvents } from '../src/utils/listed';
import type { SiueStudentData, SiueStudentType, OtherKind } from '../src/types/siueStudents';

export interface FixtureRows {
  schools: { facility_key: string; name: string; state_code: string | null; county_name: string | null; archived: boolean; source_status: School['sourceStatus'] | null }[];
  activities: { activity_id: string; event_id: number | null; school_id: string; activity_type: string; date: string; archived: boolean; import_batch_id: string | null; attendee_count: number | null }[];
  events: { event_id: number; fair_name: string | null; date: string | null; time: string | null; schools_involved: string | null; location: string | null; category: string | null; archived: boolean }[];
  staff: { staff_id: number; school_worked_at: string | null; is_active: boolean | null; archived: boolean; last_verified_at: string | null; updated_at?: string | null; last_scraped_at: string | null; email?: string | null }[];
  contacts: { school_id: string; staff_id: number; archived: boolean }[];
  /** db/031 */
  event_schools?: { event_id: number; school_id: string; archived: boolean }[];
  /** db/033 */
  siue_student_batches: { batch_id: string; term: string; created_at: string; archived: boolean }[];
  siue_student_counts: { batch_id: string; school_id: string; student_type: SiueStudentType; student_count: number; archived: boolean }[];
  siue_student_other_sources: { batch_id: string; name_as_typed: string; city_as_typed: string; state_as_typed: string; kind: OtherKind; student_type: SiueStudentType; student_count: number; archived: boolean }[];
}

export function loadFixtureRows(file = 'data.json'): FixtureRows {
  return JSON.parse(readFileSync(join(process.cwd(), 'scripts', 'fixtures', 'reports', file), 'utf8'));
}

const STAMP = '2026-01-01T00:00:00Z';

/** The rows as the app holds them after loading (every state). */
export function toAppData(rows: FixtureRows): ReportInput & { programs: [] } {
  const schools: School[] = rows.schools.filter((s) => !s.archived).map((s) => ({
    id: s.facility_key, name: s.name, county: s.county_name ?? '', address: '', city: '',
    state: s.state_code ?? '', zipCode: '', schoolType: 'high_school', isActive: true,
    sourceStatus: s.source_status ?? undefined, createdAt: STAMP, updatedAt: STAMP,
  }));

  const activities: ActivityRecord[] = rows.activities.filter((a) => !a.archived).map((a) => ({
    id: a.activity_id, schoolId: a.school_id, activityType: a.activity_type,
    date: `${a.date.slice(0, 10)}T12:00:00`, description: '',
    eventId: a.event_id != null ? `e_${a.event_id}` : undefined,
    importBatchId: a.import_batch_id ?? undefined, attendeeCount: a.attendee_count ?? undefined,
  }));

  const events: Event[] = rows.events.filter((e) => !e.archived).map((e) => ({
    id: `e_${e.event_id}`, name: e.fair_name ?? e.location ?? 'Untitled Event', type: EventType.OTHER,
    ...storedEventTime(e),
    category: e.category ?? undefined, location: e.location ?? '',
    // data.json still writes several schools in schools_involved; the live column holds one host.
    participatingSchools: [
      ...(e.schools_involved ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      ...(rows.event_schools ?? []).filter((x) => !x.archived && x.event_id === e.event_id).map((x) => x.school_id),
    ],
    createdAt: STAMP, updatedAt: STAMP,
  }));

  // contactsService: junction rows in (school_id, staff_id) order, the last one wins.
  const junction = new Map<number, string>();
  for (const j of rows.contacts.filter((c) => !c.archived).sort((a, b) => (a.school_id < b.school_id ? -1 : a.school_id > b.school_id ? 1 : a.staff_id - b.staff_id))) {
    junction.set(j.staff_id, j.school_id);
  }
  const archivedSchools = new Set(rows.schools.filter((s) => s.archived).map((s) => s.facility_key));
  const contacts: Contact[] = rows.staff.filter((s) => !s.archived).map((s) => ({
    id: String(s.staff_id), firstName: '', lastName: '', email: s.email ?? '', role: ContactRole.OTHER,
    schoolId: junction.get(s.staff_id) ?? s.school_worked_at ?? '', isActive: s.is_active ?? true,
    lastVerifiedAt: s.last_verified_at ?? undefined, lastUpdatedAt: s.updated_at ?? undefined, lastScrapedAt: s.last_scraped_at ?? undefined,
    createdAt: STAMP, updatedAt: STAMP,
  })).filter((c) => !archivedSchools.has(c.schoolId));

  // As AppContext does for every page.
  return { schools, contacts, events: listedEvents(events, schools), activities: listedActivities(activities, schools), programs: [] };
}

/**
 * What the db/033 views return for the fixture: each term's newest upload that isn't
 * archived (ties by id, newest first), and its rows that aren't archived.
 */
export function toStudentData(rows: FixtureRows): SiueStudentData {
  const current = new Map<string, FixtureRows['siue_student_batches'][number]>();
  for (const b of rows.siue_student_batches) {
    if (b.archived) continue;
    const seen = current.get(b.term);
    if (!seen || b.created_at > seen.created_at || (b.created_at === seen.created_at && b.batch_id > seen.batch_id)) current.set(b.term, b);
  }
  const termOf = new Map([...current.values()].map((b) => [b.batch_id, b.term]));
  return {
    uploads: [...current.values()].map((b) => ({ term: b.term, batchId: b.batch_id, fileName: '', createdAt: b.created_at })),
    counts: rows.siue_student_counts.filter((c) => !c.archived && termOf.has(c.batch_id)).map((c) => ({
      term: termOf.get(c.batch_id)!, batchId: c.batch_id, schoolId: c.school_id, studentType: c.student_type, studentCount: c.student_count,
    })),
    other: rows.siue_student_other_sources.filter((o) => !o.archived && termOf.has(o.batch_id)).map((o) => ({
      term: termOf.get(o.batch_id)!, batchId: o.batch_id, nameAsTyped: o.name_as_typed, cityAsTyped: o.city_as_typed,
      stateAsTyped: o.state_as_typed, kind: o.kind, studentType: o.student_type, studentCount: o.student_count,
    })),
  };
}
