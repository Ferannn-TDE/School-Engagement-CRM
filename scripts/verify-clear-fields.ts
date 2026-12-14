/**
 * A10: clearing a field saves null. A form sends only the fields that changed; a changed
 * field that is now blank is cleared in the database (null), an unchanged field is left
 * out, and zero is a value, not a blank.
 *
 * Run:  npm run verify:clear-fields
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { contactPatch, eventPatch, schoolPatch } from '../src/utils/rowPatches.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

check('school: cleared fields become null', () => {
  assert.deepEqual(
    schoolPatch({ notes: undefined, enrollment: undefined, phone: '', gradeRange: undefined, zipCode: '', address: '  ' }),
    { notes: null, enrollment: null, phone: null, grade_range: null, zipcode: null, address: null },
  );
});

check('school: fields not sent are left alone', () => {
  assert.deepEqual(schoolPatch({ name: 'Alpha High' }), { name: 'Alpha High' });
});

check('school: zero enrollment is saved as zero', () => {
  assert.deepEqual(schoolPatch({ enrollment: 0 }), { enrollment: 0 });
});

check('contact: cleared phone, notes, title and email become null', () => {
  assert.deepEqual(
    contactPatch({ phone: undefined, notes: undefined, title: '', email: '' }),
    { phone: null, notes: null, job_name: null, email: null },
  );
});

check('event: a cleared attendee count becomes null; zero stays zero', () => {
  assert.deepEqual(eventPatch({ attendeeCount: undefined }), { attendance: null });
  assert.deepEqual(eventPatch({ attendeeCount: 0 }), { attendance: 0 });
});

check('the services build their updates with these', () => {
  assert.match(readFileSync('src/services/schoolsService.ts', 'utf8'), /schoolPatch\(updates\)/);
  assert.match(readFileSync('src/services/contactsService.ts', 'utf8'), /contactPatch\(updates\)/);
  assert.match(readFileSync('src/services/eventsService.ts', 'utf8'), /eventPatch\(updates\)/);
});

check('the forms show a stored zero as 0, not blank', () => {
  assert.doesNotMatch(readFileSync('src/components/schools/SchoolForm.tsx', 'utf8'), /school\.enrollment \?/);
  assert.doesNotMatch(readFileSync('src/components/events/EventForm.tsx', 'utf8'), /event\.attendeeCount \?/);
});

console.log(`verify:clear-fields  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
