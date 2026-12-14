// Reads the SIUE totals' three parts (db/033 views) as one set (docs/numbers.md, section
// 8). Each view answers with a term's current upload, so replacing an upload between two
// requests could mix both. Saved uploads can't be edited (db/033), so the parts belong
// together when the list of uploads is the same before and after, and every row names it.

export interface StudentReaders<U, C, O> {
  uploads: () => Promise<U[]>;
  counts: () => Promise<C[]>;
  other: () => Promise<O[]>;
}

type Row = { term: string; batch_id: string };
const TRIES = 3;

export async function readStudentParts<U extends Row, C extends Row, O extends Row>(
  read: StudentReaders<U, C, O>
): Promise<{ uploads: U[]; counts: C[]; other: O[] }> {
  let before = await read.uploads();
  for (let i = 0; i < TRIES; i++) {
    const [counts, other] = await Promise.all([read.counts(), read.other()]);
    const uploads = await read.uploads();
    const batchOf = new Map(before.map((u) => [u.term, u.batch_id]));
    const same = uploads.length === before.length && uploads.every((u) => batchOf.get(u.term) === u.batch_id)
      && [...counts, ...other].every((r) => batchOf.get(r.term) === r.batch_id);
    if (same) return { uploads, counts, other };
    before = uploads;
  }
  throw new Error('The SIUE student counts are being replaced right now. Try again in a minute.');
}
