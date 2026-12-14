import { supabase, fetchAllRows, readAllPages } from './supabase';
import type {
  OtherKind,
  SiueStudentBatch,
  SiueStudentCount,
  SiueStudentData,
  SiueStudentOther,
  SiueStudentTermUpload,
  SiueStudentType,
} from '../types/siueStudents';
import { readStudentParts } from '../utils/studentRead';
import type { NewSiueStudentCount, NewSiueStudentOther } from '../utils/siueStudentsFile';

// SIUE student counts (db/033). Editors and admins only: RLS returns no rows to anyone
// else, so the app doesn't ask unless the account can edit. Figures are read from the
// three "current" views only, so uploads are never added together. Saving, archiving
// and restoring go through the three functions, which run as the signed-in user.

interface CountRow { term: string; batch_id: string; school_id: string; student_type: SiueStudentType; student_count: number }
interface OtherRow {
  term: string; batch_id: string; name_as_typed: string; city_as_typed: string; state_as_typed: string;
  kind: OtherKind; student_type: SiueStudentType; student_count: number;
}
interface UploadRow { term: string; batch_id: string; file_name: string; created_at: string; created_by: string | null }
interface BatchRow {
  batch_id: string; term: string; file_name: string; file_hash: string; row_count: number;
  created_at: string; created_by: string | null; archived: boolean; archived_at: string | null; archived_by: string | null;
}

export async function fetchSiueStudentData(): Promise<SiueStudentData> {
  const { counts, other, uploads } = await readStudentParts({
    counts: () => fetchAllRows<CountRow>('siue_student_current', ['term', 'school_id', 'student_type']),
    other: () => fetchAllRows<OtherRow>('siue_student_current_other', ['term', 'name_as_typed', 'city_as_typed', 'state_as_typed', 'student_type', 'student_count']),
    uploads: () => fetchAllRows<UploadRow>('siue_student_current_batches', ['term']),
  });
  return {
    counts: counts.map((r): SiueStudentCount => ({
      term: r.term, batchId: r.batch_id, schoolId: r.school_id, studentType: r.student_type, studentCount: r.student_count,
    })),
    other: other.map((r): SiueStudentOther => ({
      term: r.term, batchId: r.batch_id, nameAsTyped: r.name_as_typed, cityAsTyped: r.city_as_typed,
      stateAsTyped: r.state_as_typed, kind: r.kind, studentType: r.student_type, studentCount: r.student_count,
    })),
    uploads: uploads.map((r): SiueStudentTermUpload => ({
      term: r.term, batchId: r.batch_id, fileName: r.file_name, createdAt: r.created_at, createdBy: r.created_by ?? undefined,
    })),
  };
}

function rowToBatch(r: BatchRow): SiueStudentBatch {
  return {
    id: r.batch_id, term: r.term, fileName: r.file_name, fileHash: r.file_hash, rowCount: r.row_count,
    createdAt: r.created_at, createdBy: r.created_by ?? undefined, archived: r.archived,
    archivedAt: r.archived_at ?? undefined, archivedBy: r.archived_by ?? undefined,
  };
}

/** One page of uploads, newest first, and how many there are in all. */
export async function fetchSiueStudentBatchPage(pageIndex: number, pageSize: number): Promise<{ batches: SiueStudentBatch[]; total: number }> {
  const { data, error, count } = await supabase
    .from('siue_student_batches')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('batch_id', { ascending: false })
    .range(pageIndex * pageSize, pageIndex * pageSize + pageSize - 1);
  if (error) throw error;
  return { batches: ((data ?? []) as BatchRow[]).map(rowToBatch), total: count ?? 0 };
}

/** Earlier uploads of the same file (by SHA-256), newest first. */
export async function findSiueStudentBatchesByHash(fileHash: string): Promise<SiueStudentBatch[]> {
  const rows = await readAllPages<BatchRow>((from, to) => supabase
    .from('siue_student_batches').select('*').eq('file_hash', fileHash)
    .order('created_at', { ascending: false }).order('batch_id', { ascending: true }).range(from, to));
  return rows.map(rowToBatch);
}

export interface NewSiueStudentBatch {
  term: string;
  fileName: string;
  fileHash: string;
  rowCount: number;
  counts: NewSiueStudentCount[];
  other: NewSiueStudentOther[];
}

/** A count as the database takes it: a whole-number integer of at least 1. */
function wholeCount(n: number): number {
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`A count must be a whole number of at least 1 (got ${n})`);
  return n;
}

/** Saves an upload and its rows in one transaction; returns its id. Only the agreed fields are sent. */
export async function saveSiueStudentBatch(batch: NewSiueStudentBatch): Promise<string> {
  const { data, error } = await supabase.rpc('save_siue_student_batch', {
    p_term: batch.term,
    p_file_name: batch.fileName,
    p_file_hash: batch.fileHash,
    p_row_count: Math.trunc(batch.rowCount),
    p_counts: batch.counts.map((c) => ({
      school_id: c.schoolId, student_type: c.studentType, student_count: wholeCount(c.studentCount), ceeb_as_typed: c.ceebAsTyped,
    })),
    p_other: batch.other.map((o) => ({
      name_as_typed: o.nameAsTyped, city_as_typed: o.cityAsTyped, state_as_typed: o.stateAsTyped,
      ceeb_as_typed: o.ceebAsTyped, kind: o.kind, student_type: o.studentType, student_count: wholeCount(o.studentCount),
    })),
  });
  if (error) throw error;
  return data as string;
}

export async function archiveSiueStudentBatch(batchId: string): Promise<void> {
  const { error } = await supabase.rpc('archive_siue_student_batch', { p_batch_id: batchId });
  if (error) throw error;
}

export async function restoreSiueStudentBatch(batchId: string): Promise<void> {
  const { error } = await supabase.rpc('restore_siue_student_batch', { p_batch_id: batchId });
  if (error) throw error;
}
