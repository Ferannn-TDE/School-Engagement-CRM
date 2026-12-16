import { format } from 'date-fns';

/**
 * Every date and time people see, in one place (audit E08, design-system.md "Copy"):
 *
 *   formatDate      "Nov 6, 2026"                    always with the year
 *                   "Friday, Nov 6, 2026"            { weekday: true }, in detail views
 *   formatDateTime  "Nov 6, 2026 at 2:15 PM CT"      audit times: archived, changed, uploaded
 *   formatTime      "2:15 PM"
 *   formatRange     "Aug 24 – Oct 27, 2026"          the year once when both ends share it
 *   formatMonth     "September 2026"
 *
 * Everything is read in Chicago time (CT), whatever zone the browser is in. A value is a
 * calendar day ("2026-11-06"), local wall time with no zone ("2026-11-06T14:15:00",
 * already Chicago: events and activities), or a timestamp with a zone ("…Z", from the
 * database's created_at, archived_at and the like), which is moved to Chicago first.
 *
 * npm run verify:copy fails if a date is formatted anywhere else.
 */

export const TIME_ZONE = 'America/Chicago';

const chicago = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** A timestamp with a zone ("…Z" or "+05:00") rather than local wall time. */
const hasZone = (value: string) => /(?:Z|[+-]\d\d:?\d\d)$/i.test(value);

/** The Chicago calendar day and time of a value (a day, local text, or a zoned timestamp). */
export function chicagoParts(value: string): { date: string; time: string } {
  if (!hasZone(value)) {
    const [date, time = ''] = value.split('T');
    const [h = '00', m = '00', s = '00'] = time.split(':');
    return { date, time: `${h.padStart(2, '0')}:${m.padStart(2, '0')}:${s.slice(0, 2).padStart(2, '0')}` };
  }
  const p = Object.fromEntries(chicago.formatToParts(new Date(value)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const dayParts = (day: string) => day.slice(0, 10).split('-').map(Number) as [number, number, number];
const short = (m: number) => MONTHS[m - 1].slice(0, 3);

/** "Nov 6, 2026", or "Friday, Nov 6, 2026" with { weekday: true }. */
export function formatDate(value: string, { weekday = false }: { weekday?: boolean } = {}): string {
  const [y, m, d] = dayParts(chicagoParts(value).date);
  const date = `${short(m)} ${d}, ${y}`;
  if (!weekday) return date;
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${date}`;
}

/** "2:15 PM", from a value with a time. */
export function formatTime(value: string): string {
  const [h, min] = chicagoParts(value).time.split(':').map(Number);
  return `${h % 12 || 12}:${String(min).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Nov 6, 2026 at 2:15 PM CT": when something was archived, changed or uploaded. */
export function formatDateTime(value: string): string {
  return `${formatDate(value)} at ${formatTime(value)} CT`;
}

/** "Aug 24 – Oct 27, 2026", or "Dec 1, 2025 – Jan 31, 2026" when the years differ. */
export function formatRange(start: string, end: string): string {
  const [y1, m1, d1] = dayParts(chicagoParts(start).date);
  const y2 = dayParts(chicagoParts(end).date)[0];
  return `${y1 === y2 ? `${short(m1)} ${d1}` : formatDate(start)} – ${formatDate(end)}`;
}

/** "September 2026" for "2026-09". */
export function formatMonth(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** "2026-11-06" for a Date on the browser's calendar: keys for the events calendar grid. */
export const localDayKey = (d: Date) => format(d, 'yyyy-MM-dd');

/** "2026-11" for a Date on the browser's calendar. */
export const localMonthKey = (d: Date) => format(d, 'yyyy-MM');
