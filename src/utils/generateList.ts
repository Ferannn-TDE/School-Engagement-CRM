// Generate Lists: which contacts a list holds (audit A07). A filter the page can't work
// out never widens the list: an event that can't be found, or activities that failed
// to load (imported attendance decides who was at an event), block Copy and Download
// with the reason instead.
import type { ActivityRecord, Contact, Event, School } from '../types';
import { inCounty } from './counties';
import { attendanceByEvent, schoolsAtEvent } from './events';

export interface ListFilters {
  county: string;
  role: string;
  schoolType: string;
  eventId: string;
  activeOnly: boolean;
  includeUnverified: boolean;
  /** Limited to these schools (e.g. "Export contacts" on Priorities), or null. */
  limitIds: Set<string> | null;
}

export interface ListData {
  contacts: Contact[];
  schools: School[];
  events: Event[];
  activities: ActivityRecord[];
  activitiesFailed: boolean;
}

export interface ContactList {
  contacts: Contact[];
  /** Why the list can't be made, or null. While set, there are no contacts. */
  blocked: string | null;
}

export function buildContactList(d: ListData, f: ListFilters, today: string): ContactList {
  if (d.activitiesFailed) {
    return { contacts: [], blocked: 'Activities didn’t load, so who attended an event can’t be worked out. Retry loading, then make the list.' };
  }
  const event = f.eventId ? d.events.find((e) => e.id === f.eventId) : undefined;
  if (f.eventId && !event) {
    return { contacts: [], blocked: 'The chosen event can’t be found (archived, or hidden by the region chosen). Pick another event or clear the event filter.' };
  }

  let contacts = d.contacts;
  if (f.limitIds) contacts = contacts.filter((c) => f.limitIds!.has(c.schoolId));
  if (f.activeOnly) contacts = contacts.filter((c) => c.isActive);
  if (!f.includeUnverified) contacts = contacts.filter((c) => c.isVerified === true);
  if (f.role) contacts = contacts.filter((c) => c.role === f.role);

  if (f.county || f.schoolType) {
    const ids = new Set(
      d.schools
        .filter((s) => (!f.county || inCounty(s, f.county)) && (!f.schoolType || s.schoolType === f.schoolType))
        .map((s) => s.id)
    );
    contacts = contacts.filter((c) => ids.has(c.schoolId));
  }

  if (event) {
    // Listed on the event, or imported attendance for it.
    const ids = new Set(schoolsAtEvent(event, attendanceByEvent(d.activities, today)));
    contacts = contacts.filter((c) => ids.has(c.schoolId));
  }
  return { contacts, blocked: null };
}
