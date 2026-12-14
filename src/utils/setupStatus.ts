// The Reports "Getting started" box (admins): what has been logged, imported and added.
import type { ActivityRecord, Contact, Event, School } from '../types';
import { chicagoParts } from './eventTime';
import { countedActivities, loggingStatus, monthly, type Day } from './reports';

export interface SetupStatus {
  logged: number;
  since: Day | null;
  monthsWithData: number;
  importedActivities: number;
  importedLists: number;
  /** The day the newest contact or event not typed in by hand was added. */
  newestAdded: Day | null;
}

export function setupStatus(data: { schools: School[]; contacts: Contact[]; events: Event[]; activities: ActivityRecord[] }, today: Day): SetupStatus {
  const done = countedActivities(data.activities, data.schools, today);
  const { start, total } = loggingStatus(done);
  const imported = done.filter((a) => a.importBatchId);
  const newest = [
    ...data.contacts.filter((c) => c.dataSource !== 'manual').map((c) => c.createdAt),
    ...data.events.filter((e) => e.source && e.source !== 'manual').map((e) => e.createdAt),
  ].reduce<string | null>((max, d) => (d && (!max || d > max) ? d : max), null);
  return {
    logged: total, since: start,
    monthsWithData: start ? monthly(done, data.schools, { start, end: today }).monthsWithData : 0,
    importedActivities: imported.length,
    importedLists: new Set(imported.map((a) => a.importBatchId)).size,
    newestAdded: newest ? chicagoParts(newest).date : null,
  };
}
