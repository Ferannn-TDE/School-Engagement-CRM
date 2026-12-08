// SIUE student counts by high school (db/032). Counts only, editors and admins only.
// "Current" means the newest upload of a term that isn't archived; the figures always
// come from current uploads, never from several uploads added together.

import type { OtherKind, SiueStudentType } from '../utils/siueStudentsFile';

export type { OtherKind, SiueStudentType };

/** A current count: one school, term and student type. */
export interface SiueStudentCount {
  term: string;
  batchId: string;
  schoolId: string;
  studentType: SiueStudentType;
  studentCount: number;
}

/** A current count from an institution that isn't one of our schools. */
export interface SiueStudentOther {
  term: string;
  batchId: string;
  nameAsTyped: string;
  cityAsTyped: string;
  stateAsTyped: string;
  kind: OtherKind;
  studentType: SiueStudentType;
  studentCount: number;
}

/** A term's current upload. */
export interface SiueStudentTermUpload {
  term: string;
  batchId: string;
  fileName: string;
  createdAt: string;
  createdBy?: string;
}

/** Everything the pages read: the current upload of every term. */
export interface SiueStudentData {
  counts: SiueStudentCount[];
  other: SiueStudentOther[];
  uploads: SiueStudentTermUpload[];
}

/** One saved upload, current or not, for Recent uploads. */
export interface SiueStudentBatch {
  id: string;
  term: string;
  fileName: string;
  fileHash: string;
  rowCount: number;
  createdAt: string;
  createdBy?: string;
  archived: boolean;
  archivedAt?: string;
  archivedBy?: string;
}
