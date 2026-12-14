// A listed school is one that isn't archived (docs/numbers.md R2). AppContext passes the
// loaded activities through here once, so an archived school's are in no count (R3), on
// any page.
import type { ActivityRecord, School } from '../types';

/** The activities at listed schools. With no schools (they failed to load), all of them. */
export function listedActivities(activities: ActivityRecord[], schools: Pick<School, 'id'>[]): ActivityRecord[] {
  if (!schools.length) return activities;
  const ids = new Set(schools.map((s) => s.id));
  return activities.filter((a) => ids.has(a.schoolId));
}
