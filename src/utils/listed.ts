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

/**
 * The event_schools rows an edit changes: the schools added, then the ones taken off
 * (archived, never deleted). A school the form couldn't show, because it is archived, is
 * in neither, so its link stays. The host school is never a participant.
 */
export function schoolLinkChanges(before: string[], after: string[], hostSchoolId?: string): { school_id: string; archived: boolean }[] {
  const was = new Set(before), now = new Set(after);
  return [
    ...[...now].filter((id) => !was.has(id) && id !== hostSchoolId).map((school_id) => ({ school_id, archived: false })),
    ...[...was].filter((id) => !now.has(id)).map((school_id) => ({ school_id, archived: true })),
  ];
}

/** An edited event with its archived schools put back, host included: hidden from every
 *  page by listedEvents, and there again when the school is restored. */
export function withHiddenSchools(edited: Event, stored: Event | undefined, schools: Pick<School, 'id'>[]): Event {
  if (!stored) return edited;
  const ids = new Set(schools.map((s) => s.id));
  const hidden = stored.participatingSchools.filter((id) => !ids.has(id));
  return {
    ...edited,
    hostSchoolId: edited.hostSchoolId ?? stored.hostSchoolId,
    participatingSchools: [...new Set([...edited.participatingSchools, ...hidden])],
  };
}
