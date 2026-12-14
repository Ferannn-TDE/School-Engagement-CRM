import { format } from 'date-fns';

// Event dates and times are America/Chicago wall time (audit A09). The form's
// "2026-12-14T14:00" means 2:00 PM in Chicago, whatever zone the browser is in; it is
// kept as that local text ("2026-12-14T14:00:00") and stored as events.date + events.time.
// Converting through the browser's clock is what shifted times on a second edit.

export const EVENT_TIME_ZONE = 'America/Chicago';

const chicago = new Intl.DateTimeFormat('en-CA', {
  timeZone: EVENT_TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** A timestamp with a zone ("…Z" or "+05:00") rather than local wall time. */
const hasZone = (value: string) => /(?:Z|[+-]\d\d:?\d\d)$/i.test(value);

/** The Chicago calendar day and time of an event date (local text, or a zoned timestamp). */
export function chicagoParts(value: string): { date: string; time: string } {
  if (!hasZone(value)) {
    const [date, time = ''] = value.split('T');
    const [h = '00', m = '00', s = '00'] = time.split(':');
    return { date, time: `${h.padStart(2, '0')}:${m.padStart(2, '0')}:${s.slice(0, 2).padStart(2, '0')}` };
  }
  const p = Object.fromEntries(chicago.formatToParts(new Date(value)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}

/** The form's datetime-local value, kept as Chicago local text. */
export function eventDateFromForm(value: string): string {
  const { date, time } = chicagoParts(value);
  return `${date}T${time}`;
}

/** An event date as the form's datetime-local value ("2026-12-14T14:00"). */
export function formDateTime(value: string): string {
  const { date, time } = chicagoParts(value);
  return `${date}T${time.slice(0, 5)}`;
}

/**
 * The event's local date and time, from events.date and events.time. Every event is
 * stored in local (Central) time: school-calendar events since db/017 and scraper-fixes
 * a70d4af, IACAC and manually entered events always. A date on its own is that local day.
 * Midnight exactly means an all-day event. No date stays null: never today (docs/numbers.md R8).
 */
export function storedEventTime(row: { date: string | null; time: string | null }): { date: string | null; hasTime: boolean } {
  if (!row.date) return { date: null, hasTime: false };
  if (!row.time) return { date: `${row.date}T00:00:00`, hasTime: false };
  const local = `${row.date}T${row.time.slice(0, 8)}`;
  return { date: local, hasTime: !local.endsWith('T00:00:00') };
}

/** An event's date as shown, "Nov 12, 2026", or "No date". */
export function eventDateText(event: { date: string | null }, pattern = 'MMM d, yyyy'): string {
  return event.date ? format(new Date(event.date), pattern) : 'No date';
}

/** An event's time as shown: "2:00 PM Central", or "2:00 PM to 4:30 PM Central" with an end. */
export function eventTimeText(event: { date: string | null; hasTime?: boolean; endTime?: string }): string {
  if (!event.date || !event.hasTime) return 'All day, or no time given';
  const start = eventDateText(event, 'h:mm a');
  if (!event.endTime) return `${start} Central`;
  return `${start} to ${eventDateText({ date: `${event.date.slice(0, 10)}T${event.endTime}:00` }, 'h:mm a')} Central`;
}

/** For sorting by day, newest first: events with no date come last. */
export function newestEventFirst(a: { date: string | null }, b: { date: string | null }): number {
  return (b.date ?? '').localeCompare(a.date ?? '');
}
