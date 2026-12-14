// A listed school is one that isn't archived (docs/numbers.md R2). AppContext passes the
// loaded events and activities through here once, so an archived school is on no event
// (R9) and its activities are in no count (R3), on any page.
import type { ActivityRecord, Event, School } from '../types';

/** The activities at listed schools. With no schools (they failed to load), all of them. */
export function listedActivities(activities: ActivityRecord[], schools: Pick<School, 'id'>[]): ActivityRecord[] {
  if (!schools.length) return activities;
  const ids = new Set(schools.map((s) => s.id));
  return activities.filter((a) => ids.has(a.schoolId));
}

/** Events without their archived schools, host included. The stored links aren't touched. */
export function listedEvents(events: Event[], schools: Pick<School, 'id'>[]): Event[] {
  if (!schools.length) return events;
  const ids = new Set(schools.map((s) => s.id));
  return events.map((e) => {
    const host = e.hostSchoolId && ids.has(e.hostSchoolId) ? e.hostSchoolId : undefined;
    const schoolIds = e.participatingSchools.filter((id) => ids.has(id));
    return host === e.hostSchoolId && schoolIds.length === e.participatingSchools.length
      ? e : { ...e, hostSchoolId: host, participatingSchools: schoolIds };
  });
}
