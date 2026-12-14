/**
 * A08: a form says "saved" only after the database said so. On failure the form stays
 * open with what was typed and shows the error; a second click while saving does nothing.
 * Covers the school, contact, event and program forms, and archiving.
 *
 * The save actions (AppContext) resolve to true when saved and false when not (the error
 * is shown). Every caller awaits them; the guard below runs each save once at a time.
 *
 * Run:  npm run verify:saves
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createSaveGuard } from '../src/utils/saveGuard.ts';

let passed = 0;
let failed = 0;
const pending: Promise<void>[] = [];
const check = (name: string, fn: () => void | Promise<void>) => {
  const run = async () => {
    try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
  };
  pending.push(run());
};

check('a failed save never reports success', async () => {
  const guard = createSaveGuard();
  let saved = 0;
  assert.equal(await guard(async () => false, () => { saved++; }), false);
  assert.equal(saved, 0);
});

check('a successful save reports success once', async () => {
  const guard = createSaveGuard();
  let saved = 0;
  assert.equal(await guard(async () => true, () => { saved++; }), true);
  assert.equal(saved, 1);
});

check('a second submit while the first is saving is ignored', async () => {
  const guard = createSaveGuard();
  let calls = 0;
  let finish: (ok: boolean) => void = () => {};
  const first = guard(() => { calls++; return new Promise<boolean>((r) => { finish = r; }); }, () => {});
  const second = await guard(async () => { calls++; return true; }, () => {});
  assert.equal(second, false);
  finish(true);
  assert.equal(await first, true);
  assert.equal(calls, 1);
  assert.equal(await guard(async () => { calls++; return true; }, () => {}), true, 'free again afterwards');
});

check('a save that throws counts as not saved, and frees the guard', async () => {
  const guard = createSaveGuard();
  assert.equal(await guard(async () => { throw new Error('network'); }, () => {}), false);
  assert.equal(await guard(async () => true, () => {}), true);
});

const ACTIONS = /\b(add|update|archive)(School|Contact|Event|Program|Activity)\(/g;
const CALLERS = [
  'src/components/schools/SchoolForm.tsx', 'src/components/contacts/ContactForm.tsx',
  'src/components/events/EventForm.tsx', 'src/components/programs/ProgramForm.tsx',
  'src/components/contacts/useContactActions.tsx', 'src/pages/SchoolDetailPage.tsx', 'src/pages/EventsPage.tsx',
];

check('every save or archive call is awaited', () => {
  const bad: string[] = [];
  for (const f of CALLERS) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      for (const m of line.matchAll(ACTIONS)) {
        const before = line.slice(0, m.index);
        // Awaited here, or handed to the save guard, which awaits it.
        if (!/await\s+$/.test(before) && !/[gG]uard\(\(\) => $/.test(before)) bad.push(`${f}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

check('the actions report whether they saved', () => {
  const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
  for (const name of ['addSchool', 'updateSchool', 'archiveSchool', 'addContact', 'updateContact', 'archiveContact',
    'updateEvent', 'archiveEvent', 'archiveActivity', 'addProgram', 'updateProgram', 'archiveProgram']) {
    assert.match(ctx, new RegExp(`\\n  ${name}: \\([^)]*\\) => Promise<boolean>;`), `${name} should return Promise<boolean>`);
  }
});

check('the forms use the save guard', () => {
  for (const f of CALLERS.slice(0, 3)) assert.match(readFileSync(f, 'utf8'), /createSaveGuard/, f);
});

check('a confirmation stays open when its action did not save', () => {
  assert.match(readFileSync('src/components/common/ConfirmDialog.tsx', 'utf8'), /=== false\) return;/);
});

void Promise.all(pending).then(() => {
  console.log(`verify:saves  ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
});
