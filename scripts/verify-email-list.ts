/**
 * B11: the Generate Lists email copy and contacts CSV count addresses, not people.
 * Contacts with no email are left out, the same address (any case, extra spaces) is kept
 * once, and an address that fails a basic format check is left out of the copy and listed
 * separately to fix on the contact. No contact data is changed.
 *
 * Run:  npm run verify:email-list
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { buildEmailList, looksLikeEmail } from '../src/utils/emailList.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const c = (id: string, email: string) => ({ id, email, firstName: id, lastName: '' });

check('a blank email is left out and counted', () => {
  const list = buildEmailList([c('a', 'pat@alpha.org'), c('b', ''), c('c', '   ')]);
  assert.deepEqual(list.addresses, ['pat@alpha.org']);
  assert.equal(list.noEmail, 2);
});

check('the same address with different case or spaces is kept once', () => {
  const list = buildEmailList([c('a', 'Pat@Alpha.org'), c('b', ' pat@alpha.org '), c('c', 'PAT@ALPHA.ORG')]);
  assert.deepEqual(list.addresses, ['Pat@Alpha.org']);
  assert.equal(list.duplicates, 2);
  assert.deepEqual(list.contacts.map((x) => x.id), ['a'], 'one contact per address, the first');
});

check('x.@y.org is invalid: left out of the copy and listed with its contact', () => {
  const list = buildEmailList([c('a', 'x.@y.org'), c('b', 'ok@y.org')]);
  assert.deepEqual(list.addresses, ['ok@y.org']);
  assert.deepEqual(list.invalid.map((x) => x.id), ['a']);
});

check('the basic format check', () => {
  for (const ok of ['a@b.org', 'first.last@school.k12.il.us', 'o\'neil@x.org', 'a+b@x.co']) assert.ok(looksLikeEmail(ok), ok);
  for (const bad of ['x.@y.org', '.x@y.org', 'x..y@z.org', 'x@y', 'x@.y.org', 'x@y..org', 'x y@z.org', 'x@y.o', 'x@-y.org', '@y.org', 'x@']) {
    assert.ok(!looksLikeEmail(bad), bad);
  }
});

check('the summary counts distinct addresses and says what was left out', () => {
  const contacts = [
    ...Array.from({ length: 3 }, (_, i) => c(`v${i}`, `p${i}@x.org`)),
    c('d', 'P0@x.org'), c('n', ''), c('bad', 'x.@y.org'),
  ];
  const list = buildEmailList(contacts);
  assert.equal(list.summary, '3 addresses (1 contact without email skipped, 1 duplicate removed)');
  assert.equal(list.invalidSummary, '1 address looks invalid. Fix it on the contact.');
  assert.equal(buildEmailList([c('a', 'a@x.org'), c('b', 'b@x.org')]).summary, '2 addresses');
});

check('Generate Lists copies and exports from the list, and says when copying fails', () => {
  const page = readFileSync('src/pages/GenerateListsPage.tsx', 'utf8');
  assert.match(page, /buildEmailList\(/);
  assert.match(page, /emailList\.summary/);
  assert.match(page, /emailList\.invalid/);
  assert.match(page, /clipboard\.writeText\([^)]*\)[\s\S]{0,200}\.catch\(/, 'a failed copy is reported');
});

console.log(`verify:email-list  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
