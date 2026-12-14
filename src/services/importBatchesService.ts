import { supabase, fetchAllRows, readAllPages } from './supabase';
import { eventNumber, type ChangeAction, type ImportChange, type ImportEdit } from '../utils/importChanges';
import type { MatchSchool } from '../utils/activityImportMatch';
import type { PlannedActivity } from '../utils/activityImportFile';

// Activity imports (db/022), read here and changed only through the database's functions
// (db/040): each checks the role, does the whole change or none of it, and logs it.

interface ImportBatchRow {
  batch_id: string;
  file_name: string;
  file_hash: string;
  row_count: number;
  activity_type: string;
  /** db/030 */
  activity_type_other?: string | null;
  activity_date: string;
  description: string;
  event_id: number | null;
  created_at: string;
  created_by: string | null;
  archived: boolean;
  archived_at: string | null;
  archived_by: string | null;
  /** db/038 */
  updated_at?: string | null;
  updated_by?: string | null;
  created_event_id?: number | null;
  replaces?: string | null;
  link_skipped_at?: string | null;
  link_skipped_by?: string | null;
}

export interface ImportBatch {
  id: string;
  fileName: string;
  fileHash: string;
  rowCount: number;
  activityType: string;
  /** The "Please specify" text when activityType is 'other' (db/030). */
  activityTypeOther?: string;
  activityDate: string;
  description: string;
  eventId?: string;
  createdAt: string;
  createdBy?: string;
  archived: boolean;
  archivedAt?: string;
  archivedBy?: string;
  /** Exactly as stored: sent back with an edit, so one made meanwhile is never overwritten. */
  updatedAt: string | null;
  updatedBy?: string;
  /** The event this import created, if it did: rolling back archives it too. */
  createdEventId?: string;
  /** The import this one corrected. */
  replaces?: string;
  linkSkippedAt?: string;
  linkSkippedBy?: string;
  /** Activities saved with the batch, and how many of them are archived. */
  activityCount: number;
  archivedActivityCount: number;
}

function rowToBatch(row: ImportBatchRow, counts?: { total: number; archived: number }): ImportBatch {
  return {
    id: row.batch_id,
    fileName: row.file_name,
    fileHash: row.file_hash,
    rowCount: row.row_count,
    activityType: row.activity_type,
    activityTypeOther: row.activity_type_other ?? undefined,
    activityDate: row.activity_date,
    description: row.description,
    eventId: row.event_id != null ? `e_${row.event_id}` : undefined,
    createdAt: row.created_at,
    createdBy: row.created_by ?? undefined,
    archived: row.archived,
    archivedAt: row.archived_at ?? undefined,
    archivedBy: row.archived_by ?? undefined,
    updatedAt: row.updated_at ?? null,
    updatedBy: row.updated_by ?? undefined,
    createdEventId: row.created_event_id != null ? `e_${row.created_event_id}` : undefined,
    replaces: row.replaces ?? undefined,
    linkSkippedAt: row.link_skipped_at ?? undefined,
    linkSkippedBy: row.link_skipped_by ?? undefined,
    activityCount: counts?.total ?? 0,
    archivedActivityCount: counts?.archived ?? 0,
  };
}

/** One line of the Imports page: an activity list, or a school/contact upload (db/042 all_imports). */
export interface ImportListItem {
  id: string;
  kind: 'activities' | 'schools' | 'contacts' | 'schools_and_contacts';
  fileName: string;
  rowCount: number;
  createdAt: string;
  createdBy?: string;
  archived: boolean;
  archivedAt?: string;
  archivedBy?: string;
  activityType?: string;
  activityTypeOther?: string;
  activityDate?: string;
  eventId?: string;
  liveActivities: number;
  schoolsCreated: number;
  contactsCreated: number;
  contactsUpdated: number;
}

interface ImportListRow {
  import_id: string; kind: ImportListItem['kind']; file_name: string; row_count: number; created_at: string; created_by: string | null;
  archived: boolean; archived_at: string | null; archived_by: string | null; activity_type: string | null; activity_type_other: string | null;
  activity_date: string | null; event_id: number | null; live_activities: number | null;
  schools_created: number | null; contacts_created: number | null; contacts_updated: number | null;
}

/** One page of every import, newest first, and how many there are in all. */
export async function fetchImportPage(pageIndex: number, pageSize: number): Promise<{ imports: ImportListItem[]; total: number }> {
  const from = pageIndex * pageSize;
  const { data, error, count } = await supabase
    .from('all_imports')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('import_id', { ascending: true })
    .range(from, from + pageSize - 1);
  if (error) throw error;
  return {
    total: count ?? 0,
    imports: ((data ?? []) as ImportListRow[]).map((r) => ({
      id: r.import_id, kind: r.kind, fileName: r.file_name, rowCount: r.row_count, createdAt: r.created_at, createdBy: r.created_by ?? undefined,
      archived: r.archived, archivedAt: r.archived_at ?? undefined, archivedBy: r.archived_by ?? undefined,
      activityType: r.activity_type ?? undefined, activityTypeOther: r.activity_type_other ?? undefined, activityDate: r.activity_date ?? undefined,
      eventId: r.event_id != null ? `e_${r.event_id}` : undefined, liveActivities: r.live_activities ?? 0,
      schoolsCreated: r.schools_created ?? 0, contactsCreated: r.contacts_created ?? 0, contactsUpdated: r.contacts_updated ?? 0,
    })),
  };
}

/** Live event-attendance imports with no event, newest first, with their live activity counts. */
export async function fetchUnlinkedLists(): Promise<ImportBatch[]> {
  const rows = await readAllPages<ImportBatchRow>((from, to) => supabase
    .from('import_batches').select('*')
    .eq('archived', false).eq('activity_type', 'event_participation').is('event_id', null)
    .order('activity_date', { ascending: false }).order('batch_id').range(from, to));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.batch_id);
  const acts = await readAllPages<{ import_batch_id: string }>((from, to) => supabase
    .from('activities').select('import_batch_id').in('import_batch_id', ids).eq('archived', false).order('activity_id').range(from, to));
  const counts = new Map<string, number>();
  for (const a of acts) counts.set(a.import_batch_id, (counts.get(a.import_batch_id) ?? 0) + 1);
  return rows.map((r) => rowToBatch(r, { total: counts.get(r.batch_id) ?? 0, archived: 0 }));
}

export interface ImportedActivity {
  id: string;
  schoolId: string;
  date: string;
  activityType: string;
  activityTypeOther?: string;
  description: string;
  eventId?: string;
  visitors?: number;
  archived: boolean;
}

/** Every activity an import made, archived ones included. */
export async function fetchImportActivities(batchId: string): Promise<ImportedActivity[]> {
  const rows = await readAllPages<{
    activity_id: string; school_id: string; date: string; activity_type: string; activity_type_other: string | null;
    description: string | null; event_id: number | null; attendee_count: number | null; archived: boolean;
  }>((from, to) => supabase.from('activities')
    .select('activity_id, school_id, date, activity_type, activity_type_other, description, event_id, attendee_count, archived')
    .eq('import_batch_id', batchId).order('activity_id').range(from, to));
  return rows.map((r) => ({
    id: r.activity_id, schoolId: r.school_id, date: r.date, activityType: r.activity_type, activityTypeOther: r.activity_type_other ?? undefined,
    description: r.description ?? '', eventId: r.event_id != null ? `e_${r.event_id}` : undefined, visitors: r.attendee_count ?? undefined, archived: r.archived,
  }));
}

/** An import's change log, newest first (db/038). It never holds a visitor's name. */
export async function fetchImportChanges(batchId: string): Promise<ImportChange[]> {
  const rows = await readAllPages<{
    change_id: number; row_id: number | null; activity_id: string | null; action: ChangeAction; old_values: Record<string, unknown>;
    new_values: Record<string, unknown>; activities: number | null; undoes: number | null; changed_at: string; changed_by: string;
  }>((from, to) => supabase.from('import_changes').select('*').eq('batch_id', batchId).order('change_id', { ascending: false }).range(from, to));
  return rows.map((r) => ({
    id: String(r.change_id), rowId: r.row_id != null ? String(r.row_id) : undefined, activityId: r.activity_id ?? undefined, action: r.action,
    oldValues: r.old_values, newValues: r.new_values, activities: r.activities ?? undefined,
    undoes: r.undoes != null ? String(r.undoes) : undefined, at: r.changed_at, by: r.changed_by,
  }));
}

/** One batch by id (the visit details panel), without activity counts. Null if not found. */
export async function fetchImportBatch(batchId: string): Promise<ImportBatch | null> {
  const { data, error } = await supabase.from('import_batches').select('*').eq('batch_id', batchId).maybeSingle();
  if (error) throw error;
  return data ? rowToBatch(data as ImportBatchRow) : null;
}

/** Earlier batches saved from a file with the same bytes, archived ones included. */
export async function findImportBatchesByHash(fileHash: string): Promise<ImportBatch[]> {
  const rows = await readAllPages<ImportBatchRow>((from, to) => supabase
    .from('import_batches')
    .select('*')
    .eq('file_hash', fileHash)
    .order('created_at', { ascending: false })
    .order('batch_id', { ascending: true })
    .range(from, to));
  return rows.map((r) => rowToBatch(r));
}

export interface NewImportBatch {
  fileName: string;
  fileHash: string;
  rowCount: number;
  activityType: string;
  activityTypeOther?: string;
  /** "2026-10-01" */
  activityDate: string;
  description: string;
  /** App event id ("e_123"), if the activities are linked to an event. */
  eventId?: string;
  /** Instead of eventId: makes a minimal event of this name on the import's day, in the same step. */
  newEventName?: string;
  /** The import this file corrects: rolled back in the same step. */
  replaces?: string;
  activities: PlannedActivity[];
  /** The file's rows that were saved (db/029): kept so the batch can be previewed. */
  rows: NewImportRow[];
}

/**
 * One saved file row (db/029). visitorName is student data: the table is readable by
 * editors and admins only (RLS), and names never go to lists, exports or Reports
 * (scripts/verify-no-names.mjs fails the build if they do).
 */
export interface NewImportRow {
  rowNumber: number;
  schoolAsTyped: string;
  cityAsTyped: string;
  stateAsTyped: string;
  schoolId: string | null;
  visitors: number | null;
  visitorName: string | null;
}

export interface ImportRow extends NewImportRow {
  id: string;
  activityId?: string;
  archived: boolean;
}

interface ImportRowRow {
  row_id: number;
  row_number: number;
  school_as_typed: string;
  city_as_typed: string;
  state_as_typed: string;
  school_id: string | null;
  activity_id: string | null;
  visitors: number | null;
  visitor_name: string | null;
  archived: boolean;
}

const rowsPayload = (rows: NewImportRow[]) => rows.map((r) => ({
  row_number: r.rowNumber, school_as_typed: r.schoolAsTyped, city_as_typed: r.cityAsTyped,
  state_as_typed: r.stateAsTyped, school_id: r.schoolId, visitors: r.visitors, visitor_name: r.visitorName,
}));

const toImportRow = (r: ImportRowRow): ImportRow => ({
  id: String(r.row_id), rowNumber: r.row_number, schoolAsTyped: r.school_as_typed, cityAsTyped: r.city_as_typed,
  stateAsTyped: r.state_as_typed, schoolId: r.school_id, activityId: r.activity_id ?? undefined,
  visitors: r.visitors, visitorName: r.visitor_name, archived: r.archived,
});

/** A batch's saved rows, in file order. Empty for viewers (RLS) and for batches saved before 029. */
export async function fetchImportRows(batchId: string): Promise<ImportRow[]> {
  const rows = await readAllPages<ImportRowRow>((from, to) => supabase
    .from('import_rows').select('*').eq('batch_id', batchId).order('row_number').order('row_id').range(from, to));
  return rows.map(toImportRow);
}

/** The visitors' names behind one activity (editors and admins only; [] for viewers). */
export async function fetchVisitorNames(activityId: string): Promise<string[]> {
  const rows = await readAllPages<{ visitor_name: string }>((from, to) => supabase
    .from('import_rows').select('visitor_name, row_number').eq('activity_id', activityId)
    .not('visitor_name', 'is', null).order('row_number').order('row_id').range(from, to));
  return rows.map((r) => r.visitor_name);
}

/**
 * Adds the rows of a batch saved before 029 from its original file: refused unless the
 * file's SHA-256 is the batch's, and only once. Creates no activity. Returns the count.
 */
export async function attachImportRows(batchId: string, fileHash: string, rows: NewImportRow[]): Promise<number> {
  const { data, error } = await supabase.rpc('attach_import_rows', {
    p_batch_id: batchId, p_file_hash: fileHash, p_rows: rowsPayload(rows),
  });
  if (error) throw error;
  return data as number;
}

/** Saves the batch, one activity per school, and the rows, in one transaction; returns the batch id. */
export async function createImportBatch(batch: NewImportBatch): Promise<string> {
  const { data, error } = await supabase.rpc('create_import_batch', {
    p_file_name: batch.fileName,
    p_file_hash: batch.fileHash,
    p_row_count: batch.rowCount,
    p_activity_type: batch.activityType,
    p_activity_date: batch.activityDate,
    p_description: batch.description,
    p_event_id: eventNumber(batch.eventId),
    p_schools: batch.activities.map((a) => ({ school_id: a.schoolId, attendee_count: a.attendeeCount })),
    p_rows: rowsPayload(batch.rows),
    // db/030: kept only when the type is 'other'.
    p_activity_type_other: batch.activityTypeOther ?? null,
    p_new_event_name: batch.newEventName ?? null,
    p_replaces: batch.replaces ?? null,
  });
  if (error) throw error;
  return data as string;
}

async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
}

/** Rolls an import back: archives it, its activities and rows, and the event it created unless that is used elsewhere. */
export async function archiveImportBatch(batchId: string): Promise<void> {
  await call('archive_import_batch', { p_batch_id: batchId });
}

/** Restores an import and exactly what was archived with it. */
export async function restoreImportBatch(batchId: string): Promise<void> {
  await call('restore_import_batch', { p_batch_id: batchId });
}

/** Changes an import and its activities together. Refused if someone changed it since it was read. */
export async function changeImportBatch(batch: Pick<ImportBatch, 'id' | 'updatedAt'>, edit: ImportEdit): Promise<void> {
  await call('change_import_batch', { p_batch_id: batch.id, p_changes: edit, p_expected: batch.updatedAt });
}

export async function undoImportChange(changeId: string): Promise<void> {
  await call('undo_import_change', { p_change_id: Number(changeId) });
}

export async function changeImportRow(rowId: string, schoolId: string, visitors: number | null): Promise<void> {
  await call('change_import_row', { p_row_id: Number(rowId), p_school_id: schoolId, p_visitors: visitors });
}

export async function setImportRowRemoved(rowId: string, removed: boolean): Promise<void> {
  await call('set_import_row_removed', { p_row_id: Number(rowId), p_removed: removed });
}

/** For imports saved before rows were kept: changes one of their activities. */
export async function changeImportActivity(activityId: string, schoolId: string, visitors: number): Promise<void> {
  await call('change_import_activity', { p_activity_id: activityId, p_school_id: schoolId, p_visitors: visitors });
}

/** Remembers (or forgets) that a list isn't going to be linked to an event. */
export async function skipImportLink(batchId: string, skip: boolean): Promise<void> {
  await call('skip_import_link', { p_batch_id: batchId, p_skip: skip });
}

/** Archived schools, so an import row that names one is shown as archived, not "Not found". */
export async function fetchArchivedSchoolsForMatching(): Promise<MatchSchool[]> {
  const rows = await fetchAllRows<{ facility_key: string; name: string; city: string | null; state_code: string | null }>(
    'schools',
    'facility_key',
    'facility_key, name, city, state_code',
    { archived: true }
  );
  return rows.map((r) => ({ id: r.facility_key, name: r.name, city: r.city ?? '', state: r.state_code ?? '', archived: true }));
}

/** Blanks one visitor's name (nothing is deleted: the row, school and count stay). Editors only. */
export async function removeVisitorName(rowId: string): Promise<void> {
  await call('remove_visitor_name', { p_row_id: Number(rowId) });
}
