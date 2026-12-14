import { format } from 'date-fns';
import type { ActivityRecord } from '../types';
import { chicagoParts } from './eventTime';

// An activity or event can be dated from 2000-01-01 to 2 years ahead (audit A17): a
// planned visit or event is fine; a year typed as "22" (0022) or "2062" is refused.
// A date in the future is a visit or an event that is planned,
// such as a list of people coming tomorrow. Until its day it is "Upcoming": shown in
// the school's Activity History, but counted nowhere (Reports, Priorities, the
// engagement score, the Schools columns, the Dashboard) and never the "last contact".

/** Today as "yyyy-MM-dd" in Chicago, whatever the browser's time zone (docs/numbers.md R1).
 *  Pages use hooks/useToday, which keeps it current. */
export function todayDay(now: Date = new Date()): string {
  return chicagoParts(now.toISOString()).date;
}

/** The earliest date an activity or event can have. */
export const EARLIEST_DAY = '2000-01-01';

/** How far ahead an activity or event can be dated. */
export const YEARS_AHEAD = 2;

/** The latest date an activity or event can have: two years from today. */
export function latestActivityDay(now: Date = new Date()): string {
  const [year, monthDay] = [Number(todayDay(now).slice(0, 4)) + YEARS_AHEAD, todayDay(now).slice(4)];
  // Feb 29 has no match two years on: the day before.
  return `${year}${monthDay === '-02-29' ? '-02-28' : monthDay}`;
}

/** The rule for an activity or event date ("yyyy-MM-dd"): '' when it's fine. */
export function activityDateError(day: string, now: Date = new Date()): string {
  if (!day) return 'Choose the date';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < EARLIEST_DAY) {
    return `${day} is before ${EARLIEST_DAY}. Check the year.`;
  }
  const latest = latestActivityDay(now);
  if (day > latest) return `${day} is more than ${YEARS_AHEAD} years ahead (the latest is ${latest}). Check the year.`;
  return '';
}

/** True once the activity's day has come: only these are counted. */
export function hasHappened(activity: Pick<ActivityRecord, 'date'>, today: string = todayDay()): boolean {
  return activity.date.slice(0, 10) <= today;
}

/** The activities whose day has come (today included). */
export function happenedActivities<T extends Pick<ActivityRecord, 'date'>>(activities: T[], today: string = todayDay()): T[] {
  return activities.filter((a) => hasHappened(a, today));
}

/** The note shown under a date that is in the future. */
export function futureDateNote(day: string): string {
  const shown = format(new Date(`${day}T12:00:00`), 'MMM d, yyyy');
  return `This date is in the future. It’s saved as upcoming and won’t count in Reports or Priorities until ${shown}. Update the number of visitors after the event if it changed.`;
}

