import { supabase, fetchAllRows } from './supabase';
import type { Event } from '../types';
import { EventType } from '../types';
import { nowISO } from '../utils/helpers';
import { chicagoParts, storedEventTime } from '../utils/eventTime';
import { schoolLinkChanges } from '../utils/listed';
import { saveEventEdit } from '../utils/eventEdit';
import { eventPatch } from '../utils/rowPatches';

// All events live in the `events` table.
// Scraped events are identified by is_scraped = true and have fair_name populated.
// App IDs are always "e_<event_id>".

interface EventRow {
  event_id: number;
  schools_involved: string | null;
  location: string | null;
  time: string | null;
  date: string | null;
  attendance: number | null;
  is_scraped: boolean | null;
  external_id: string | null;
  fair_name: string | null;
  category: string | null;
  /** db/028: NULL = "Not set". */
  event_type?: string | null;
  event_type_other?: string | null;
  /** db/044; absent until it's applied. */
  end_time?: string | null;
  notes?: string | null;
  created_at: string | null;
  updated_at: string | null;
}

function rowToEvent(row: EventRow, listed: string[] = []): Event {
  const { date, hasTime } = storedEventTime(row);
  // schools_involved holds at most one school (its foreign key): the host school the
  // school-calendar scraper found, kept apart as hostSchoolId. participatingSchools is
  // only the live event_schools rows (db/031). utils/events eventSchoolIds joins them.
  const host = row.schools_involved?.trim() || undefined;
  const schools = [...new Set(listed)].filter((id) => id !== host);
  return {
    id: `e_${row.event_id}`,
    name: row.fair_name ?? row.location ?? 'Untitled Event',
    // Saved since db/028. Before, the app showed "Outreach Fair" for scraped events and
    // "Other" for the rest; those events now show "Not set" until someone edits them.
    type: (row.event_type as EventType | null) ?? undefined,
    typeOther: row.event_type_other ?? undefined,
    date,
    hasTime,
    endTime: row.end_time?.slice(0, 5) ?? undefined,
    notes: row.notes ?? undefined,
    source: row.external_id?.startsWith('schoolreach:')
      ? 'school_calendar'
      : row.external_id?.startsWith('iacac:')
        ? 'iacac'
        : row.external_id?.startsWith('import:')
          ? 'import'
          : 'manual',
    category: row.category ?? undefined,
    location: row.location ?? '',
    participatingSchools: schools,
    hostSchoolId: host,
    attendeeCount: row.attendance ?? undefined,
    createdAt: row.created_at ?? nowISO(),
    updatedAt: row.updated_at ?? nowISO(),
  };
}

function parseEventId(id: string): number {
  // Strips "e_" prefix; also tolerates legacy "se_" IDs if any linger in state
  return parseInt(id.replace(/^[es]e?_/, ''), 10);
}

/** The table or function db/031 adds isn't there yet (PostgREST / Postgres codes). */
function isMissing031(err: { code?: string } | null): boolean {
  return !!err && ['PGRST205', 'PGRST202', '42P01', '42883'].includes(err.code ?? '');
}

/** Each event's listed schools from event_schools (db/031); empty until 031 is applied. */
async function fetchListedSchools(): Promise<Map<number, string[]>> {
  const byEvent = new Map<number, string[]>();
  try {
    const rows = await fetchAllRows<{ event_id: number; school_id: string }>(
      'event_schools', 'event_school_id', 'event_id, school_id', { archived: false });
    for (const r of rows) byEvent.set(r.event_id, [...(byEvent.get(r.event_id) ?? []), r.school_id]);
  } catch (err) {
    if (!isMissing031(err as { code?: string })) throw err;
  }
  return byEvent;
}

export async function fetchEvents(): Promise<Event[]> {
  // Archived events (db/009) are left out; Settings → Archived lists them.
  const [rows, listed] = await Promise.all([
    fetchAllRows<EventRow>('events', 'event_id', '*', { archived: false }),
    fetchListedSchools(),
  ]);
  return rows.map((row) => rowToEvent(row, listed.get(row.event_id)));
}

/**
 * A new event's schools: makes its listed schools exactly `schoolIds` (db/031 set_event_schools: adds,
 * restores and archives in one transaction; nothing is deleted). Not for edits: it
 * archives every link it isn't given, those of archived schools included (saveSchoolLinks).
 */
async function saveListedSchools(eventId: number, schoolIds: string[]): Promise<void> {
  const ids = [...new Set(schoolIds)];
  const { error } = await supabase.rpc('set_event_schools', { p_event_id: eventId, p_school_ids: ids });
  if (!error) return;
  if (isMissing031(error)) {
    throw Object.assign(new Error('The database needs update 031 (event schools) before an event can list schools.'), { code: 'APP031' });
  }
  throw error;
}

/**
 * An edit's changed links only, in one statement, so all of them save or none. A school
 * taken off is archived, one added back is restored, and every other link is left alone,
 * so an archived school is still on the event when it's restored.
 */
async function saveSchoolLinks(eventId: number, links: { school_id: string; archived: boolean }[]): Promise<void> {
  const { error } = await supabase
    .from('event_schools')
    .upsert(links.map((l) => ({ event_id: eventId, ...l })), { onConflict: 'event_id,school_id' });
  if (error) throw error;
}

export async function createEvent(
  event: Omit<Event, 'id' | 'createdAt' | 'updatedAt'>
): Promise<Event> {
  const parts = event.date ? chicagoParts(event.date) : null;

  const { data, error } = await supabase
    .from('events')
    .insert({
      fair_name: event.name,
      location: event.location,
      time: parts?.time ?? null,
      date: parts?.date ?? null,
      attendance: event.attendeeCount ?? null,
      is_scraped: false,
      event_type: event.type ?? null,
      event_type_other: event.type === 'other' ? event.typeOther ?? null : null,
      // Named only when filled in, so other events still save before db/044 is applied.
      ...(event.endTime ? { end_time: event.endTime } : {}),
      ...(event.notes ? { notes: event.notes } : {}),
    })
    .select()
    .single();
  if (error) throw error;
  const row = data as EventRow;
  if (event.participatingSchools.length) {
    try {
      await saveListedSchools(row.event_id, event.participatingSchools);
    } catch (err) {
      // Don't leave a half-saved event behind: archive it (restorable) and report why.
      await supabase.from('events').update({ archived: true }).eq('event_id', row.event_id);
      throw err;
    }
  }
  return rowToEvent(row, event.participatingSchools);
}

/**
 * A minimal event made from Import Activities ("Other: type an event name"): the name,
 * the batch's day as an all-day event, type Not set, and an external_id of
 * "import:<uuid>" so it shows as "Added from an import". The scraper only writes its own
 * "schoolreach:" and "iacac:" rows, and only where is_scraped is true.
 */
export async function createImportedEvent(name: string, day: string): Promise<Event> {
  const { data, error } = await supabase
    .from('events')
    .insert({
      fair_name: name.trim(),
      date: day,
      time: '00:00:00',
      is_scraped: false,
      event_type: null,
      external_id: `import:${crypto.randomUUID()}`,
    })
    .select()
    .single();
  if (error) throw error;
  return rowToEvent(data as EventRow);
}

/** `schoolsBefore`: the participating schools the form opened with (listed schools only). */
export async function updateEvent(id: string, updates: Partial<Event>, schoolsBefore: string[], hostSchoolId?: string): Promise<void> {
  const eventId = parseEventId(id);
  // Sent and blank means cleared: saved as null (utils/rowPatches, audit A10).
  const patch = eventPatch(updates);
  const links = updates.participatingSchools ? schoolLinkChanges(schoolsBefore, updates.participatingSchools, hostSchoolId) : [];
  await saveEventEdit({
    patch,
    readBefore: async (columns) => {
      const { data, error } = await supabase.from('events').select(columns.join(', ')).eq('event_id', eventId).single();
      if (error) throw error;
      return data as unknown as Record<string, unknown>;
    },
    write: async (values) => {
      const { error } = await supabase.from('events').update(values).eq('event_id', eventId);
      if (error) throw error;
    },
    saveSchools: links.length ? () => saveSchoolLinks(eventId, links) : undefined,
  });
}

/** Archives an event: it stays in the database and can be restored (db/009). */
export async function archiveEvent(id: string): Promise<void> {
  const { error } = await supabase
    .from('events')
    .update({ archived: true })
    .eq('event_id', parseEventId(id));
  if (error) throw error;
}
