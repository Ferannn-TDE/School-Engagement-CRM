// SIUE student counts (db/032): display rules and term helpers shared by every page.
// Counts only. Every count shown or exported goes through studentCountText, so a
// number under 5 never appears: it reads "fewer than 5".

import { SIUE_TERMS, type Term } from '../constants/reportSettings';

/** Below this, a count is shown as "fewer than 5". */
export const SMALL_COUNT = 5;
export const FEWER_THAN = `fewer than ${SMALL_COUNT}`;

/** Every displayed or exported count: "fewer than 5" under 5, else the number with commas. */
export function studentCountText(n: number): string {
  return n < SMALL_COUNT ? FEWER_THAN : n.toLocaleString('en-US');
}

/** "12 students", "fewer than 5 students", "1 student" never appears. */
export function studentsText(n: number): string {
  return n < SMALL_COUNT ? `${FEWER_THAN} students` : `${n.toLocaleString('en-US')} students`;
}

/**
 * For sorting a column of counts: every count under 5 sorts as one tied value, so the
 * order of hidden counts never gives them away. 0 (none) sorts below them.
 */
export function sortableCount(n: number): number {
  if (n <= 0) return 0;
  return n < SMALL_COUNT ? 1 : n;
}

// ── Terms ──────────────────────────────────────────────────────────────────────────

const SEASON: Record<string, number> = { Spring: 1, Summer: 2, Fall: 3 };

/** Chronological order of "Fall 2026"-style terms: year, then Spring, Summer, Fall. */
export function termOrder(term: string): number {
  const m = /^(Spring|Summer|Fall) (\d{4})$/.exec(term);
  return m ? Number(m[2]) * 10 + SEASON[m[1]] : 0;
}

export const byTerm = (a: string, b: string) => termOrder(a) - termOrder(b);

/** The upload form's default: the term holding today, else the last one to start. */
export function defaultUploadTerm(today: string, terms: Term[] = SIUE_TERMS): string {
  const current = terms.find((t) => t.start <= today && today <= t.end);
  if (current) return current.name;
  const started = terms.filter((t) => t.start <= today).sort((a, b) => byTerm(a.name, b.name));
  return (started[started.length - 1] ?? terms[0])?.name ?? '';
}
