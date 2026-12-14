import type { Program, ProgramCategory } from '../types';

/** Per program type, how many of these schools have at least one active program of it
 *  (docs/numbers.md, section 5): two robotics clubs at one school count one school. */
export function programCoverage(programs: Pick<Program, 'schoolId' | 'category' | 'isActive'>[], schoolIds: Set<string>): Map<ProgramCategory, number> {
  const schools = new Map<ProgramCategory, Set<string>>();
  for (const p of programs) {
    if (!p.isActive || !schoolIds.has(p.schoolId)) continue;
    schools.set(p.category, (schools.get(p.category) ?? new Set()).add(p.schoolId));
  }
  return new Map([...schools].map(([category, ids]) => [category, ids.size]));
}
