// Import rows that match archived records (db/009). An import must never quietly
// update an archived record and leave it hidden, nor quietly restore it: the
// preview lists every match and the person chooses, per record, to restore it or
// skip the rows that match it.

export type ArchivedDecision = 'restore' | 'skip';

export interface ArchivedMatch {
  /** "school:<facility_key>" or "contact:<staff_id>" */
  key: string;
  kind: 'school' | 'contact';
  id: string;
  label: string;
  /** Labels of the file rows that match, e.g. "Schools row 3". */
  rows: string[];
}

/** Number of file rows that match at least one archived record. */
export function matchedRowCount(matches: ArchivedMatch[]): number {
  return new Set(matches.flatMap((m) => m.rows)).size;
}
