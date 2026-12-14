/**
 * A02: a school the combined import marks as already existing is really left alone.
 * Updating existing schools from a combined file is turned off for now: the import adds
 * new schools only, links contacts to existing ones, and the preview says so plainly.
 *
 * Run:  npm run verify:combined-import
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { splitSchoolImport } from '../src/utils/schoolImport.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

check('an existing name (any case) is kept as is; only new names are added', () => {
  const existing = [{ name: 'Alpha High', city: 'Alton' }];
  const { toAdd, alreadyThere } = splitSchoolImport(
    [{ name: 'alpha high', city: 'Somewhere Else' }, { name: 'Beta High', city: 'Granite City' }],
    existing,
  );
  assert.deepEqual(toAdd.map((s) => s.name), ['Beta High']);
  assert.deepEqual(alreadyThere, [{ name: 'Alpha High', city: 'Alton' }], 'the stored row, not the file row');
});

check('the same new name twice in a file is added once', () => {
  const { toAdd } = splitSchoolImport([{ name: 'Beta High' }, { name: 'BETA HIGH ' }], []);
  assert.equal(toAdd.length, 1);
});

/** The source of one exported function, up to the next top-level export. */
function body(file: string, fn: string): string {
  const text = readFileSync(file, 'utf8');
  const start = text.indexOf(`export async function ${fn}(`);
  assert.ok(start >= 0, `${fn} not found`);
  const next = text.indexOf('\nexport ', start + 1);
  return text.slice(start, next < 0 ? undefined : next);
}

check('importSchoolsBulk never writes to an existing school', () => {
  const src = body('src/services/schoolsService.ts', 'importSchoolsBulk');
  assert.doesNotMatch(src, /\.(update|upsert)\(/);
});

check('the preview says existing schools are not changed', () => {
  const page = readFileSync('src/pages/ImportPage.tsx', 'utf8');
  assert.doesNotMatch(page, /Duplicate — skip|already exist \(will skip\)/);
  assert.match(page, /Updating existing schools from a combined file is turned off for now/);
});

console.log(`verify:combined-import  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
