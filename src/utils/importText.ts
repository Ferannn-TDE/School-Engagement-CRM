// How an import is described in lists and at the top of its page.
import { format } from 'date-fns';
import { activityTypeLabel } from './reportLists';
import type { ImportListItem } from '../services/importBatchesService';

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
export const dayText = (day: string) => format(new Date(`${day.slice(0, 10)}T12:00:00`), 'MMM d, yyyy');
export const stampText = (iso: string) => format(new Date(iso), 'MMM d, yyyy h:mm a');

/** "Imported Nov 2, 2026 3:15 PM by someone@siue.edu" */
export const importedStamp = (what: string, at: string, by?: string) => `${what} ${stampText(at)}${by ? ` by ${by}` : ''}`;

export const KIND_LABELS: Record<ImportListItem['kind'], string> = {
  activities: 'Activity list', schools: 'School upload', contacts: 'Contact upload', schools_and_contacts: 'School and contact upload',
};

/** One line saying what the import is: type, date, event and size, or what an upload created. */
export function importSummary(i: ImportListItem, eventName?: string): string {
  if (i.kind === 'activities') {
    const type = activityTypeLabel(i.activityType ?? '', i.activityTypeOther);
    return [
      `${type} on ${i.activityDate ? dayText(i.activityDate) : 'no date'}`,
      eventName ?? (i.activityType === 'event_participation' ? 'no event linked' : ''),
      i.archived ? n(i.rowCount, 'row') : `${n(i.liveActivities, 'activity', 'activities')} from ${n(i.rowCount, 'row')}`,
    ].filter(Boolean).join(', ');
  }
  const made = [
    i.schoolsCreated && `${n(i.schoolsCreated, 'school')} added`,
    i.contactsCreated && `${n(i.contactsCreated, 'contact')} added`,
    i.contactsUpdated && `${n(i.contactsUpdated, 'contact')} updated`,
  ].filter(Boolean);
  return `${KIND_LABELS[i.kind]}: ${made.length ? made.join(', ') : 'nothing new'}, from ${n(i.rowCount, 'row')}`;
}
