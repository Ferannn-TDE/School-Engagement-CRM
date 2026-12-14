/**
 * A09: the event form saves what it shows, in Chicago time, and an edit is all or nothing.
 *  - no End Date or Notes fields: the events table has no columns for them;
 *  - a time typed as 2:00 PM is stored as 14:00 Chicago time and reopens as 2:00 PM,
 *    whatever time zone the browser is in, across daylight saving;
 *  - if saving the participating schools fails, the event's earlier values are put back.
 *    (One transaction for both needs a database function; until then, this undo.)
 *
 * Run:  npm run verify:event-edit
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { chicagoParts, eventDateFromForm, formDateTime } from '../src/utils/eventTime.ts';
import { saveEventEdit } from '../src/utils/eventEdit.ts';

let passed = 0;
let failed = 0;
const pending: Promise<void>[] = [];
const check = (name: string, fn: () => void | Promise<void>) => {
  pending.push((async () => {
    try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
  })());
};
const inZone = <T>(tz: string, fn: () => T): T => {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try { return fn(); } finally { process.env.TZ = old; }
};

for (const tz of ['America/Chicago', 'UTC', 'Asia/Tokyo']) {
  check(`2:00 PM typed in a ${tz} browser is saved as 14:00 and reopens as 2:00 PM`, () => inZone(tz, () => {
    for (const day of ['2026-12-14', '2026-07-01']) {
      const saved = eventDateFromForm(`${day}T14:00`);
      assert.deepEqual(chicagoParts(saved), { date: day, time: '14:00:00' }, `${day}: ${saved}`);
      assert.equal(formDateTime(saved), `${day}T14:00`, `${day}: reopened`);
    }
  }));
}

check('a UTC timestamp is read as Chicago time, standard and daylight', () => {
  assert.deepEqual(chicagoParts('2026-12-14T20:00:00.000Z'), { date: '2026-12-14', time: '14:00:00' });
  assert.deepEqual(chicagoParts('2026-07-01T19:00:00Z'), { date: '2026-07-01', time: '14:00:00' });
  assert.deepEqual(chicagoParts('2026-12-15T03:30:00Z'), { date: '2026-12-14', time: '21:30:00' }, 'the day before in Chicago');
});

check('a stored local time is kept as it is', () => {
  assert.deepEqual(chicagoParts('2026-11-12T18:30:00'), { date: '2026-11-12', time: '18:30:00' });
  assert.equal(formDateTime('2026-11-12T18:30:00'), '2026-11-12T18:30');
});

check('a failed schools save puts the event back as it was', async () => {
  const writes: Record<string, unknown>[] = [];
  const before = { fair_name: 'Fair', location: 'Gym', date: '2026-12-14', time: '14:00:00' };
  await assert.rejects(
    saveEventEdit({
      patch: { fair_name: 'Renamed', time: '15:00:00' },
      readBefore: async (cols) => Object.fromEntries(cols.map((c) => [c, before[c as keyof typeof before]])),
      write: async (p) => { writes.push(p); },
      saveSchools: async () => { throw new Error('school archived meanwhile'); },
    }),
    /school archived meanwhile/,
  );
  assert.deepEqual(writes, [{ fair_name: 'Renamed', time: '15:00:00' }, { fair_name: 'Fair', time: '14:00:00' }]);
});

check('a successful edit writes once and saves the schools', async () => {
  const writes: Record<string, unknown>[] = [];
  let schools = 0;
  await saveEventEdit({
    patch: { fair_name: 'Renamed' },
    readBefore: async () => ({ fair_name: 'Fair' }),
    write: async (p) => { writes.push(p); },
    saveSchools: async () => { schools++; },
  });
  assert.deepEqual(writes, [{ fair_name: 'Renamed' }]);
  assert.equal(schools, 1);
});

check('the form has no End Date or Notes, and events carry neither', () => {
  const form = readFileSync('src/components/events/EventForm.tsx', 'utf8');
  assert.doesNotMatch(form, /endDate|End Date|register\('notes'\)/);
  const types = readFileSync('src/types/index.ts', 'utf8');
  const event = types.slice(types.indexOf('export interface Event {'), types.indexOf('}', types.indexOf('export interface Event {')));
  assert.doesNotMatch(event, /endDate|notes/);
});

check('the service writes Chicago parts and undoes a failed schools save', () => {
  const svc = readFileSync('src/services/eventsService.ts', 'utf8');
  assert.match(svc, /chicagoParts\(/);
  assert.match(svc, /saveEventEdit\(/);
});

void Promise.all(pending).then(() => {
  console.log(`verify:event-edit  ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
});
