/** The most visitors one activity can record: a typo guard, not a real-world limit. */
import { formatCount } from './numbers';
export const MAX_VISITORS = 10000;

/**
 * Reads a "Number of visitors" entry. Blank means not recorded (null); otherwise a
 * whole number from 1 to MAX_VISITORS (activities.attendee_count is >= 1, db/022).
 */
export function parseVisitors(text: string): { value: number | null; error: string } {
  const typed = text.trim();
  if (!typed) return { value: null, error: '' };
  // Commas only as thousands separators ("1,200"): "1,5" or "1,,2" is refused rather than
  // read as 15 or 12 (audit A15).
  if (!/^\d+$/.test(typed) && !/^\d{1,3}(,\d{3})+$/.test(typed)) {
    return { value: null, error: 'Enter a whole number, or leave it blank' };
  }
  const n = Number(typed.replace(/,/g, ''));
  if (n < 1) return { value: null, error: 'Enter at least 1, or leave it blank' };
  if (n > MAX_VISITORS) return { value: null, error: `Enter ${formatCount(MAX_VISITORS)} or fewer` };
  return { value: n, error: '' };
}

export function visitorsLabel(n: number): string {
  return `${formatCount(n)} visitor${n === 1 ? '' : 's'}`;
}


/** A Visitors problem for one file row, naming the row and what was typed; '' if none. */
export function visitorRowMessage(row: number, typed: string): string {
  const { error } = parseVisitors(typed);
  return error ? `Row ${row}: Visitors “${typed.trim()}”: ${error.toLowerCase()}.` : '';
}
