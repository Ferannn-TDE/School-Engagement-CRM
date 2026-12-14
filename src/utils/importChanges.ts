// An import's details, what editing them changes, and the change log in words.
import { format } from 'date-fns';
import { activityTypeLabel } from './reportLists';

/** What an editor can change on a whole import (db/040 change_import_batch). */
export interface ImportDetails {
  activityDate: string;
  activityType: string;
  /** The "Please specify" text; only for 'other'. */
  activityTypeOther: string;
  description: string;
  /** "e_12", or '' for none. */
  eventId: string;
}

export type ImportEdit = Partial<{
  activity_date: string; activity_type: string; activity_type_other: string; description: string;
  event_id: number | null; new_event_name: string;
}>;

export const eventNumber = (id: string | undefined): number | null => {
  const n = parseInt((id ?? '').replace(/^e_/, ''), 10);
  return Number.isNaN(n) ? null : n;
};

/** Only the fields that differ, as the database takes them. */
export function importEdit(before: ImportDetails, after: ImportDetails): ImportEdit {
  const edit: ImportEdit = {};
  if (after.activityDate !== before.activityDate) edit.activity_date = after.activityDate;
  if (after.activityType !== before.activityType) edit.activity_type = after.activityType;
  const other = after.activityType === 'other' ? after.activityTypeOther.trim() : '';
  if (after.activityType === 'other' && other !== before.activityTypeOther.trim()) edit.activity_type_other = other;
  if (after.description.trim() !== before.description.trim()) edit.description = after.description.trim();
  if (after.eventId !== before.eventId) edit.event_id = eventNumber(after.eventId);
  return edit;
}

interface ImportedActivity { date: string; activityType: string; activityTypeOther?: string; description: string; eventId?: string; archived?: boolean }

/**
 * Live activities someone edited on their own, in a field this edit changes: the edit
 * overwrites them, so the screen says how many first.
 */
export function overwrittenCount(activities: ImportedActivity[], before: ImportDetails, edit: ImportEdit): number {
  return activities.filter((a) => !a.archived && (
    ('activity_date' in edit && a.date.slice(0, 10) !== before.activityDate)
    || ('activity_type' in edit && a.activityType !== before.activityType)
    || ('activity_type_other' in edit && (a.activityTypeOther ?? '') !== before.activityTypeOther)
    || ('description' in edit && a.description !== before.description)
    || (('event_id' in edit || 'new_event_name' in edit) && (a.eventId ?? '') !== before.eventId)
  )).length;
}

export type ChangeAction =
  | 'created' | 'changed' | 'undone' | 'row_changed' | 'row_removed' | 'row_restored' | 'name_removed' | 'activity_changed'
  | 'archived' | 'restored' | 'replaced' | 'rows_attached' | 'link_skipped' | 'link_unskipped' | 'corrected';

export interface ImportChange {
  id: string;
  rowId?: string;
  activityId?: string;
  action: ChangeAction;
  oldValues: Record<string, unknown>;
  newValues: Record<string, unknown>;
  activities?: number;
  undoes?: string;
  at: string;
  by: string;
}

const TITLES: Record<ChangeAction, string> = {
  created: 'Imported', changed: 'Edited the whole import', undone: 'Undid an edit', row_changed: 'Changed a row',
  row_removed: 'Removed a row', row_restored: 'Restored a row', name_removed: 'Removed a visitor’s name',
  activity_changed: 'Changed one activity', archived: 'Rolled back the import', restored: 'Restored the import',
  replaced: 'Replaced with a corrected file', rows_attached: 'Added the rows from the original file',
  link_skipped: 'Skipped linking to an event', link_unskipped: 'Put back in the lists to link',
  corrected: 'Corrected by the database owner',
};

const FIELDS: Record<string, string> = {
  activity_date: 'Date', date: 'Date', activity_type: 'Type', activity_type_other: 'Please specify', description: 'Description',
  event_id: 'Event', school_id: 'School', visitors: 'Visitors', attendee_count: 'Visitors', archived: 'Archived', contact_id: 'Person', outcome: 'Outcome',
};

export interface ChangeNames { event: (id: string) => string | undefined; school: (id: string) => string | undefined }

/** One log entry in words: what was done, and old and new for every field it changed. */
export function describeChange(change: ImportChange, names: ChangeNames): { title: string; lines: { field: string; from: string; to: string }[] } {
  const show = (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return field === 'event_id' ? 'No event' : field === 'visitors' ? 'blank (1)' : 'blank';
    if (field === 'event_id') return names.event(`e_${String(value)}`) ?? 'an event no longer listed';
    if (field === 'school_id') return names.school(String(value)) ?? 'a school no longer listed';
    if (field === 'activity_type') return activityTypeLabel(String(value));
    if ((field === 'activity_date' || field === 'date') && /^\d{4}-\d\d-\d\d/.test(String(value))) {
      return String(value) < '1000' ? String(value).slice(0, 10) : format(new Date(`${String(value).slice(0, 10)}T12:00:00`), 'MMM d, yyyy');
    }
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    return String(value);
  };
  const edits = ['changed', 'undone', 'row_changed', 'activity_changed', 'corrected'].includes(change.action);
  const lines = edits
    ? Object.keys(change.newValues).filter((f) => f in FIELDS).map((f) => ({ field: FIELDS[f], from: show(f, change.oldValues[f]), to: show(f, change.newValues[f]) }))
    : [];
  return { title: TITLES[change.action] ?? change.action, lines };
}

/**
 * Whether the log offers Undo: an edit of the whole import that hasn't been undone.
 * Never for a correction made by the database owner, nor while the import is rolled back.
 */
export function canUndo(change: ImportChange, all: ImportChange[], importArchived: boolean): boolean {
  return change.action === 'changed' && !importArchived && !all.some((c) => c.undoes === change.id);
}
