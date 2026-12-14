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
