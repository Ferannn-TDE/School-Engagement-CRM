// The combined import adds new schools only (audit A02). A school whose name is already
// stored is left exactly as it is: updating existing schools from a combined file is
// turned off for now. Its contacts are still linked to it.

const key = (name: string) => name.trim().toLowerCase();

/** File rows split into new schools (each name once) and the stored rows they match. */
export function splitSchoolImport<R extends { name: string }, S extends { name: string }>(
  rows: R[],
  stored: S[],
): { toAdd: R[]; alreadyThere: S[] } {
  const byName = new Map(stored.map((s) => [key(s.name), s]));
  const toAdd: R[] = [];
  const alreadyThere: S[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const k = key(row.name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const match = byName.get(k);
    if (match) alreadyThere.push(match);
    else toAdd.push(row);
  }
  return { toAdd, alreadyThere };
}
