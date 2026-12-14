import { supabase, fetchAllRows, readAllPages } from './supabase';
import type { Directory, DirectoryPlan, DirectoryResult } from '../utils/directoryImport';

// School and contact uploads (db/042): saved whole, with a record of exactly what each one
// created, updated and restored, so it can be rolled back and restored.

export type DirectoryKind = 'schools' | 'contacts' | 'schools_and_contacts';

export async function saveDirectoryImport(
  file: { kind: DirectoryKind; name: string; hash: string; rowCount: number }, plan: DirectoryPlan,
): Promise<DirectoryResult> {
  const { data, error } = await supabase.rpc('import_directory', {
    p_kind: file.kind, p_file_name: file.name, p_file_hash: file.hash, p_row_count: file.rowCount,
    p_schools: plan.schools, p_contacts: plan.contacts,
    p_restore_schools: plan.restoreSchools, p_restore_contacts: plan.restoreContacts,
  });
  if (error) throw error;
  const saved = data as { import_id: string; schools: DirectoryResult['schools']; contacts: DirectoryResult['contacts'] };
  return { importId: saved.import_id, schools: saved.schools, contacts: saved.contacts };
}

export interface DirectoryImport {
  id: string;
  kind: DirectoryKind;
  fileName: string;
  rowCount: number;
  createdAt: string;
  createdBy: string;
  archived: boolean;
  archivedAt?: string;
  archivedBy?: string;
  restoredAt?: string;
  restoredBy?: string;
}

/** An updated contact's fields before or after the upload. */
export interface ContactValues { name: string | null; phone: string | null; job_name: string | null; school_worked_at: string | null; links: string[] }

export interface DirectoryImportItem {
  id: string;
  kind: 'school' | 'contact';
  recordId: string;
  name: string;
  outcome: 'created' | 'updated' | 'restored';
  recordArchived: boolean;
  oldValues?: ContactValues;
  newValues?: ContactValues;
  reverted: boolean;
  skippedReason?: string;
}

/** One school or contact upload, or null when there is none with that id. */
export async function fetchDirectoryImport(id: string): Promise<DirectoryImport | null> {
  const { data, error } = await supabase.from('directory_imports').select('*').eq('import_id', id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as Record<string, unknown>;
  const text = (k: string) => (r[k] as string | null) ?? undefined;
  return {
    id: r.import_id as string, kind: r.kind as DirectoryKind, fileName: r.file_name as string, rowCount: r.row_count as number,
    createdAt: r.created_at as string, createdBy: r.created_by as string, archived: r.archived as boolean,
    archivedAt: text('archived_at'), archivedBy: text('archived_by'), restoredAt: text('restored_at'), restoredBy: text('restored_by'),
  };
}

interface ItemRow {
  item_id: number; school_id: string | null; staff_id: number | null; outcome: DirectoryImportItem['outcome'];
  old_values: ContactValues | null; new_values: ContactValues | null; reverted: boolean; skipped_reason: string | null;
  schools: { name: string; archived: boolean } | null; staff: { name: string; archived: boolean } | null;
}

/** Everything one upload did, in file order: schools, then contacts. */
export async function fetchDirectoryImportItems(id: string): Promise<DirectoryImportItem[]> {
  const rows = await readAllPages<ItemRow>((from, to) => supabase
    .from('directory_import_items').select('*, schools(name, archived), staff(name, archived)')
    .eq('import_id', id).order('item_id').range(from, to));
  return rows.map((r) => ({
    id: String(r.item_id), kind: r.school_id ? 'school' : 'contact', recordId: r.school_id ?? String(r.staff_id),
    name: (r.schools ?? r.staff)?.name ?? 'Unknown', outcome: r.outcome, recordArchived: (r.schools ?? r.staff)?.archived ?? false,
    oldValues: r.old_values ?? undefined, newValues: r.new_values ?? undefined, reverted: r.reverted, skippedReason: r.skipped_reason ?? undefined,
  }));
}

export interface RollbackNote { kind: 'school' | 'contact'; id: string; label: string; reason: string; blocks: boolean }

/** What rolling back would run into: what stops it, and the updated contacts it would leave alone. */
export async function fetchRollbackNotes(id: string): Promise<RollbackNote[]> {
  const { data, error } = await supabase.rpc('directory_import_blockers', { p_import_id: id });
  if (error) throw error;
  return (data ?? []) as RollbackNote[];
}

export interface RollbackResult { schools: number; contacts: number; put_back: number; skipped: { id: number; name: string; reason: string }[] }

export async function rollBackDirectoryImport(id: string): Promise<RollbackResult> {
  const { data, error } = await supabase.rpc('roll_back_directory_import', { p_import_id: id });
  if (error) throw error;
  return data as RollbackResult;
}

export async function restoreDirectoryImport(id: string): Promise<RollbackResult> {
  const { data, error } = await supabase.rpc('restore_directory_import', { p_import_id: id });
  if (error) throw error;
  return data as RollbackResult;
}

/** Archived schools and contacts, for matching an upload's rows. */
export async function fetchArchivedDirectory(): Promise<Directory> {
  const [schools, staff] = await Promise.all([
    fetchAllRows<{ facility_key: string; name: string; city: string | null; state_code: string | null }>(
      'schools', 'facility_key', 'facility_key, name, city, state_code', { archived: true }),
    fetchAllRows<{ staff_id: number; name: string; email: string | null; school_worked_at: string | null }>(
      'staff', 'staff_id', 'staff_id, name, email, school_worked_at', { archived: true }),
  ]);
  return {
    schools: schools.map((s) => ({ id: s.facility_key, name: s.name, city: s.city ?? '', state: s.state_code ?? '' })),
    contacts: staff.map((s) => ({ id: String(s.staff_id), name: s.name, email: s.email ?? '', schoolId: s.school_worked_at ?? '' })),
  };
}
