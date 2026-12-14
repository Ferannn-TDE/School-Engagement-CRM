// Adding an old import's rows from its original file (audit A12): which of the import's
// schools each row belongs to, and which rows a person has to confirm first.
import type { MatchSchool, RowMatch } from './activityImportMatch';

export interface AttachReview {
  row: RowMatch;
  /** The school when there's no doubt: the file's exact name and place, and one of the import's schools. */
  certain: string | null;
  /** For the rest: the import's schools this row could be, most likely first. */
  options: MatchSchool[];
}

/** Every row that names a school, with the import's own schools it could be. Nothing uncertain is picked. */
export function reviewAttachRows(results: RowMatch[], importSchools: Set<string>): AttachReview[] {
  return results
    .filter((r) => r.outcome !== 'header' && r.outcome !== 'blank' && r.outcome !== 'not_a_school')
    .map((row) => {
      const options = row.candidates.map((c) => c.school).filter((s) => importSchools.has(s.id));
      const top = row.candidates[0]?.school;
      const certain = row.outcome === 'matched' && row.identical && top && importSchools.has(top.id) ? top.id : null;
      return { row, certain, options };
    });
}
