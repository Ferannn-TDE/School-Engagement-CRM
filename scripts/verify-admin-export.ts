/**
 * Export database is for admins only, in the page and in the code that builds the file.
 * The page shows the card only to admins; the export asks the database for the account's
 * role again and refuses anyone but an admin.
 *
 * Run:  npm run verify:admin-export
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { buildDatabaseExport } from '../src/utils/databaseExport.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const data = { schools: [{ id: 'S1' }], contacts: [{ id: 'C1' }], events: [], activities: [] };

check('an admin gets the file', () => {
  const json = buildDatabaseExport(data, 'admin');
  assert.deepEqual(JSON.parse(json), data);
});

for (const role of ['editor', 'viewer', undefined, ''] as const) {
  check(`${String(role) || 'no role'} is refused`, () => {
    assert.throws(() => buildDatabaseExport(data, role as never), /admins/i);
  });
}

const settings = readFileSync('src/pages/SettingsPage.tsx', 'utf8');

check('Settings shows the Export database card only to admins', () => {
  const card = settings.indexOf('title="Export database"');
  assert.ok(card > 0, 'card not found');
  const gate = settings.lastIndexOf('{isAdmin && (', card);
  assert.ok(gate > 0, 'no {isAdmin && ( before the card');
  const between = settings.slice(gate, card);
  assert.equal((between.match(/\)\}/g) ?? []).length, 0, 'the isAdmin block closes before the card');
});

check('Settings exports through the admin-checked service, not its own JSON', () => {
  assert.match(settings, /exportDatabase\(/);
  assert.doesNotMatch(settings, /JSON\.stringify/);
});

const service = readFileSync('src/services/databaseExportService.ts', 'utf8');

check('the service reads the role from the database before building the file', () => {
  assert.match(service, /await fetchMyRole\(\)/);
  assert.match(service, /buildDatabaseExport\(/);
});

console.log(`verify:admin-export  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
