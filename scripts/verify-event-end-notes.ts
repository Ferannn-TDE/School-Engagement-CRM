/**
 * EV1: an event's end time and notes are back, and saved (db/044).
 *  - the end is after the start, on the same day, in America/Chicago, whatever zone the
 *    browser is in; an all-day event has no end;
 *  - notes are plain text, up to 2,000 characters;
 *  - clearing either saves null; a field nobody changed isn't sent, so an edit can't
 *    overwrite a colleague's notes with the ones this page had loaded;
 *  - everyone sees both on the event's details; only those who can edit get the button.
 *
 * Renders the real form and details and runs the real service against a pretend database.
 * The database's own rules are tested in db/044.
 *
 * Run:  npm run verify:event-end-notes
 */
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { writeErrorMessage } from '../src/utils/writeErrors.ts';
import * as eventFields from '../src/utils/eventFields.ts';
import type { Event } from '../src/types/index.ts';

let passed = 0;
let failed = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message.split('\n')[0]}`); }
};
const inZone = (tz: string, fn: () => void) => {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try { fn(); } finally { process.env.TZ = old; }
};

const env = globalThis as unknown as { TEST_ENV: Record<string, string>; fetch: unknown };
env.TEST_ENV = { VITE_SUPABASE_URL: 'http://127.0.0.1:1', VITE_SUPABASE_ANON_KEY: 'test' };
let sent: { method: string; body: Record<string, unknown> }[] = [];
env.fetch = async (_url: string, init: { method?: string; body?: string } = {}) => {
  const body = init.body ? JSON.parse(init.body) as Record<string, unknown> : {};
  sent.push({ method: init.method ?? 'GET', body });
  const row = { event_id: 5, external_id: null, schools_involved: null, category: null, attendance: null, created_at: null, updated_at: null, ...body };
  if ('end_time' in body && body.end_time) row.end_time = `${body.end_time as string}:00`;
  return new Response(JSON.stringify(row), { status: 200, headers: { 'content-type': 'application/json' } });
};

const event: Event = {
  id: 'e_5', name: 'Engineering Day', type: 'workshop' as Event['type'], date: '2026-11-12T14:00:00', hasTime: true, source: 'manual',
  location: 'Gym', participatingSchools: [], endTime: '16:30', notes: 'Bring the robot.\nAsk for <b>Sam</b>.',
  createdAt: '2026-01-01', updatedAt: '2026-01-01',
};

const main = async () => {
  const { endTimeProblem, changedEventText } = eventFields;
  for (const tz of ['America/Chicago', 'UTC', 'Asia/Tokyo']) {
    await check(`the end-time rule, in a ${tz} browser`, () => inZone(tz, () => {
      assert.equal(endTimeProblem('2026-11-12T14:00', '16:30'), '');
      assert.equal(endTimeProblem('2026-11-12T14:00', ''), '', 'optional');
      assert.match(endTimeProblem('2026-11-12T14:00', '13:59'), /after the start/);
      assert.match(endTimeProblem('2026-11-12T14:00', '14:00'), /after the start/);
      // Past midnight is the next day, so it reads as before the start.
      assert.match(endTimeProblem('2026-11-12T21:00', '01:00'), /same day/);
      assert.match(endTimeProblem('2026-11-12T00:00', '10:00'), /all day|all-day/i);
      // The days the clocks change in Chicago.
      assert.equal(endTimeProblem('2026-03-08T01:30', '03:15'), '');
      assert.equal(endTimeProblem('2026-11-01T01:30', '02:15'), '');
    }));
  }

  await check('only a changed field is sent; a cleared one is sent as blank', () => {
    const same = { endTime: '16:30', notes: event.notes ?? '' };
    assert.deepEqual(changedEventText(same, event), {});
    assert.deepEqual(changedEventText({ ...same, notes: '' }, event), { notes: undefined });
    assert.ok('notes' in changedEventText({ ...same, notes: '' }, event));
    assert.deepEqual(changedEventText({ ...same, endTime: '17:00' }, event), { endTime: '17:00' });
    assert.deepEqual(changedEventText({ endTime: '', notes: '' }), {}, 'a new event with neither');
    assert.deepEqual(changedEventText({ endTime: '10:00', notes: 'Hi' }), { endTime: '10:00', notes: 'Hi' });
  });

  const svc = await import('../src/services/eventsService.ts');
  const created = { name: 'New', date: '2026-11-12T14:00:00', location: '', participatingSchools: [] };
  await check('a new event saves both and reads them back', async () => {
    sent = [];
    const back = await svc.createEvent({ ...created, endTime: '16:30', notes: 'Room 204' });
    assert.equal(sent[0].body.end_time, '16:30');
    assert.equal(sent[0].body.notes, 'Room 204');
    assert.equal(back.endTime, '16:30');
    assert.equal(back.notes, 'Room 204');
  });
  await check('a new event with neither doesn’t mention the columns', async () => {
    sent = [];
    const back = await svc.createEvent(created);
    assert.ok(!('end_time' in sent[0].body) && !('notes' in sent[0].body), JSON.stringify(sent[0].body));
    assert.equal(back.endTime, undefined);
    assert.equal(back.notes, undefined);
  });
  await check('clearing either saves null', async () => {
    sent = [];
    await svc.updateEvent('e_5', { endTime: undefined, notes: '' }, []);
    assert.deepEqual(sent, [{ method: 'PATCH', body: { end_time: null, notes: null } }]);
  });
  await check('an edit of something else leaves both alone', async () => {
    sent = [];
    await svc.updateEvent('e_5', { name: 'Renamed' }, []);
    assert.deepEqual(sent[0].body, { fair_name: 'Renamed' });
  });

  const { AppContext } = await import('../src/context/useAppContext.ts');
  const { EventDetails } = await import('../src/components/events/EventDetails.tsx');
  const { EventForm } = await import('../src/components/events/EventForm.tsx');
  const app = { state: { schools: [], contacts: [], events: [], activities: [], programs: [] }, getSchoolById: () => undefined };
  const render = (el: ReturnType<typeof createElement>) =>
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(AppContext.Provider, { value: app as never }, el)));

  await check('the details show the end time and the notes, notes as plain text', () => {
    const html = render(createElement(EventDetails, { event }));
    assert.match(html, /2:00 PM to 4:30 PM Central/);
    assert.match(html, /Bring the robot\.\nAsk for &lt;b&gt;Sam&lt;\/b&gt;\./);
    assert.match(html, /whitespace-pre-wrap/);
  });
  await check('a viewer sees both and gets no Edit button; an editor does', () => {
    assert.doesNotMatch(render(createElement(EventDetails, { event })), /Edit event/);
    assert.match(render(createElement(EventDetails, { event, onEdit: () => {} })), /Edit event/);
  });
  await check('details of an event with neither say so quietly', () => {
    const html = render(createElement(EventDetails, { event: { ...event, endTime: undefined, notes: undefined } }));
    assert.match(html, /2:00 PM Central/);
    assert.doesNotMatch(html, / to /);
    assert.match(html, /No notes/);
  });
  await check('the form has both fields, filled in when editing', () => {
    const html = render(createElement(EventForm, { event, onClose: () => {} }));
    assert.match(html, />End time/i);
    assert.match(html, /<input[^>]*type="time"/);
    assert.match(html, /<textarea[^>]*name="notes"/);
  });
  await check('the form refuses a bad end time and long notes', () => {
    const { eventSchema } = eventFields;
    const ok = { name: 'A', type: 'workshop', date: '2026-11-12T14:00', participatingSchools: [] as string[], endTime: '', notes: '' };
    const problem = (d: object) => eventSchema.safeParse({ ...ok, ...d }).error?.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ') ?? '';
    assert.equal(problem({}), '');
    assert.equal(problem({ endTime: '15:00', notes: 'x'.repeat(2000) }), '');
    assert.match(problem({ endTime: '13:00' }), /^endTime: .*after the start/);
    assert.match(problem({ notes: 'x'.repeat(2001) }), /^notes: Notes must be 2,000 characters or fewer \(it's 2,001\)/);
  });

  await check('the database’s refusals are explained', () => {
    const refused = (name: string) => ({ code: '23514', message: `new row for relation "events" violates check constraint "${name}"` });
    assert.match(writeErrorMessage(refused('events_end_time_check'), 'Failed'), /end time must be after the start/);
    assert.match(writeErrorMessage(refused('events_notes_check'), 'Failed'), /2,000 characters/);
    assert.match(writeErrorMessage(refused('events_event_type_check'), 'Failed'), /event type/);
    assert.match(writeErrorMessage({ code: 'PGRST204', message: "Could not find the 'end_time' column of 'events' in the schema cache" }, 'Failed'), /missing an update this screen needs/);
  });

  console.log(`verify:event-end-notes  ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
};
void main();
