import { z } from 'zod';
import type { Event } from '../types';
import { activityDateError } from './activityDates';
import { chicagoParts } from './eventTime';
import { MAX, optionalText, requiredChoice, requiredText, wholeNumber } from './formRules';

// The event form's rules, kept apart from the form so the tests can run them.

/**
 * Why an end time can't be saved, or ''. Start is the form's "2026-11-12T14:00" and end
 * its "16:30": both Chicago wall time on the same day, so they're compared as written and
 * the browser's own time zone plays no part. The database has the same rule (db/044).
 */
export function endTimeProblem(start: string, end: string | undefined): string {
  if (!end || !start) return '';
  const { time } = chicagoParts(start);
  // Midnight exactly means an all-day event (utils/eventTime).
  if (time === '00:00:00') return 'An all-day event (a 12:00 AM start) has no end time. Change the start, or clear this.';
  return end > time.slice(0, 5) ? '' : 'The end time must be after the start time, on the same day.';
}

// attendeeCount stays a string in the form; it's converted to a number on submit.
export const eventSchema = z.object({
  name: requiredText('Event name', MAX.name),
  // Starts blank and must be chosen, so no event is saved as "Outreach Fair" by default.
  type: requiredChoice('Choose an event type.'),
  date: requiredChoice('Choose the start date and time.'),
  endTime: z.string().optional(),
  // Optional: 25 events from school calendars have no location, and requiring one
  // made them impossible to save.
  location: optionalText('Location', MAX.location),
  attendeeCountStr: wholeNumber('Attendee count', { max: 100000 }),
  participatingSchools: z.array(z.string()).max(2000, 'An event can list at most 2,000 schools.'),
  // Other: "Please specify" is required, and shown instead of "Other" (db/028).
  typeOther: optionalText('"Please specify"', MAX.other),
  notes: optionalText('Notes', MAX.notes),
})
  .refine((d) => d.type !== 'other' || !!d.typeOther?.trim(), { path: ['typeOther'], message: 'Say what kind of event it is.' })
  // From 2000-01-01 to 2 years ahead, like activities (audit A17).
  .superRefine((d, ctx) => {
    const message = d.date ? activityDateError(d.date.slice(0, 10)) : '';
    if (message) ctx.addIssue({ code: 'custom', path: ['date'], message });
    const end = endTimeProblem(d.date, d.endTime);
    if (end) ctx.addIssue({ code: 'custom', path: ['endTime'], message: end });
  });

export type EventFormData = z.infer<typeof eventSchema>;

/**
 * The end time and notes to save: only those that differ from the event as it was opened,
 * so an edit of something else never writes an older copy over a colleague's notes. One
 * that was cleared is there as undefined, which saves null (utils/rowPatches).
 */
export function changedEventText(
  form: { endTime?: string; notes?: string },
  before?: Pick<Event, 'endTime' | 'notes'>
): Partial<Pick<Event, 'endTime' | 'notes'>> {
  const changes: Partial<Pick<Event, 'endTime' | 'notes'>> = {};
  for (const key of ['endTime', 'notes'] as const) {
    const value = form[key] || undefined;
    if (value !== (before?.[key] || undefined)) changes[key] = value;
  }
  return changes;
}
