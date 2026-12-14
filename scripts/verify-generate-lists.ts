/**
 * A07: Generate Lists never widens a list it can't work out. When the chosen event can't
 * be found (archived, or hidden by the region), or activities failed to load, Copy and
 * Download are blocked with the reason, and the page needs activities to open at all.
 *
 * Run:  npm run verify:generate-lists
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { buildContactList, type ListFilters } from '../src/utils/generateList.ts';
import { tablesForPath } from '../src/components/layout/pageTables.ts';
import type { Contact, Event, School } from '../src/types/index.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const school = (id: string): School => ({ id, name: id, county: 'Madison', state: 'IL', schoolType: 'high_school' } as unknown as School);
const contact = (id: string, schoolId: string): Contact =>
  ({ id, firstName: id, lastName: '', email: `${id}@x.org`, schoolId, isActive: true, isVerified: true } as unknown as Contact);
const data = {
  schools: [school('A'), school('B')],
  contacts: [contact('c1', 'A'), contact('c2', 'B')],
  events: [{ id: 'e_1', name: 'Fair', date: '2026-10-01T09:00:00', location: '', participatingSchools: ['A'], createdAt: '', updatedAt: '' } as Event],
  activities: [],
  activitiesFailed: false,
};
const none: ListFilters = { county: '', role: '', schoolType: '', eventId: '', activeOnly: true, includeUnverified: true, limitIds: null };

check('an event that resolves narrows the list', () => {
  const out = buildContactList(data, { ...none, eventId: 'e_1' }, '2026-12-01');
  assert.equal(out.blocked, null);
  assert.deepEqual(out.contacts.map((c) => c.id), ['c1']);
});

check('an event that can\'t be found blocks the list instead of ignoring the filter', () => {
  const out = buildContactList(data, { ...none, eventId: 'e_999' }, '2026-12-01');
  assert.deepEqual(out.contacts, []);
  assert.match(out.blocked ?? '', /event/i);
});

check('activities that failed to load block the list', () => {
  const out = buildContactList({ ...data, activitiesFailed: true }, none, '2026-12-01');
  assert.deepEqual(out.contacts, []);
  assert.match(out.blocked ?? '', /activities/i);
});

check('/generate needs activities to open', () => {
  assert.ok(tablesForPath('/generate').includes('activities'));
});

check('Copy and Download are disabled while the list is blocked', () => {
  const page = readFileSync('src/pages/GenerateListsPage.tsx', 'utf8');
  assert.match(page, /buildContactList\(/);
  assert.match(page, /disabled=\{[^}]*list\.blocked/);
});

console.log(`verify:generate-lists  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
