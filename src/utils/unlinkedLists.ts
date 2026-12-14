// Attendance lists not linked to an event yet, and the events each is probably from.
// Suggestions only: nothing is ever linked without someone choosing it.
import type { Event } from '../types';
import { isTestingDate } from './events';

const DAY = 86_400_000;
const noon = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00Z`).getTime();

/** Events on the list's own day first, then those within 3 days, nearest first. */
export function suggestEvents(listDay: string, events: Event[], within = 3): { event: Event; daysAway: number }[] {
  return events
    .filter((e) => e.date && e.id.startsWith('e_') && !isTestingDate(e))
    .map((event) => ({ event, daysAway: Math.round((noon(event.date as string) - noon(listDay)) / DAY) }))
    .filter((s) => Math.abs(s.daysAway) <= within)
    .sort((a, b) => Math.abs(a.daysAway) - Math.abs(b.daysAway) || a.event.name.localeCompare(b.event.name));
}

export function daysAwayText(n: number): string {
  if (n === 0) return 'same day';
  const size = Math.abs(n);
  return `${size} day${size === 1 ? '' : 's'} ${n < 0 ? 'before' : 'after'}`;
}
