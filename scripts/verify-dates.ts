/**
 * A17: the activity importer and the event and activity forms refuse a date before
 * 2000-01-01 or more than 2 years ahead, and the message shows the date typed (a year
 * typed as "22" reached the database as 0022). Planned dates within 2 years still work.
 *
 * Run:  npm run verify:dates
 */
import { strict as assert } from 'node:assert';
import { eventSchema } from '../src/utils/eventFields.ts';
import { readFileSync } from 'node:fs';
import { activityDateError, EARLIEST_DAY, latestActivityDay } from '../src/utils/activityDates.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const now = new Date('2026-12-13T12:00:00');

check('the earliest date is 2000-01-01', () => {
  assert.equal(EARLIEST_DAY, '2000-01-01');
  assert.equal(activityDateError('2000-01-01', now), '');
});

check('a date before 2000 is refused, showing it', () => {
  for (const day of ['0022-10-04', '1999-12-31']) {
    const message = activityDateError(day, now);
    assert.ok(message.includes(day), `${day}: ${message}`);
  }
});

check('up to 2 years ahead is fine', () => {
  assert.equal(latestActivityDay(now), '2028-12-13');
  assert.equal(activityDateError('2027-06-01', now), '', 'a planned date next year');
  assert.equal(activityDateError('2028-12-13', now), '', 'exactly 2 years ahead');
});

check('more than 2 years ahead is refused, showing it', () => {
  const message = activityDateError('2028-12-14', now);
  assert.match(message, /2028-12-14/);
  assert.match(message, /2 years/);
});

check('a blank date still asks for one', () => {
  assert.equal(activityDateError('', now), 'Choose the date');
});

check('the event form checks its date with the same rule', () => {
  const problems = (day: string) => (eventSchema.safeParse({ name: 'A', type: 'workshop', date: `${day}T09:00`, participatingSchools: [] })
    .error?.issues ?? []).map((i) => i.message);
  for (const day of ['0022-11-19', '1999-12-31', '2000-01-01']) {
    assert.deepEqual(problems(day), [activityDateError(day)].filter(Boolean), day);
  }
  assert.match(readFileSync('src/components/events/EventForm.tsx', 'utf8'), /zodResolver\(eventSchema\)/);
});

check('the date inputs offer only allowed days', () => {
  for (const f of ['src/components/activities/LogContactForm.tsx', 'src/components/activities/ActivityDetails.tsx',
    'src/components/imports/ActivityImport.tsx', 'src/components/events/EventForm.tsx']) {
    assert.match(readFileSync(f, 'utf8'), /min=\{`?\$?\{?EARLIEST_DAY/, f);
  }
});

console.log(`verify:dates  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
