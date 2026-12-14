/**
 * A01: "Mark all verified" changes only the schools shown, with the search box and the
 * filters applied, and asks first with the exact count.
 *
 * The rows come from the table itself (DataTable onRowsShownChange: the same filtered,
 * sorted rows as Export CSV, every page), so a search narrows them like it narrows the
 * screen. The check below runs TanStack's own filter the way DataTable does.
 *
 * Run:  npm run verify:bulk-verify
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  createTable, getCoreRowModel, getFilteredRowModel, getSortedRowModel, getPaginationRowModel,
  type ColumnDef, type TableOptionsResolved,
} from '@tanstack/table-core';
import { bulkVerifyPlan, verifiedResultMessage, idChunks } from '../src/utils/bulkVerify.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

interface Row { id: string; name: string; city: string; isVerified: boolean }
const schools: Row[] = [
  { id: 'IL:1', name: 'Cedar High', city: 'Alton', isVerified: false },
  { id: 'IL:2', name: 'Oak High', city: 'Alton', isVerified: false },
  { id: 'IL:3', name: 'Pine Middle', city: 'Edwardsville', isVerified: false },
  { id: 'IL:4', name: 'Elm High', city: 'Granite City', isVerified: false },
];
const columns: ColumnDef<Row, unknown>[] = [
  { id: 'name', accessorKey: 'name' },
  { id: 'city', accessorKey: 'city' },
];

/** The rows DataTable reports: every page of the filtered, sorted view. */
function shownBy(search: string, pageSize = 2): Row[] {
  const options: TableOptionsResolved<Row> = {
    data: schools, columns, state: { globalFilter: search, pagination: { pageIndex: 0, pageSize }, sorting: [] },
    onStateChange: () => {}, renderFallbackValue: null,
    getCoreRowModel: getCoreRowModel(), getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(), getPaginationRowModel: getPaginationRowModel(),
  };
  const table = createTable(options);
  table.setOptions((prev) => ({ ...prev, state: { ...table.initialState, ...options.state } }));
  return table.getPrePaginationRowModel().rows.map((r) => r.original);
}

check('a search narrows the schools to verify', () => {
  const plan = bulkVerifyPlan(shownBy('Cedar'));
  assert.deepEqual(plan.ids, ['IL:1']);
  assert.match(plan.message, /^Mark 1 school as verified\?/);
});

check('every page of the view counts, not just the first', () => {
  const plan = bulkVerifyPlan(shownBy('Alton', 1));
  assert.deepEqual(plan.ids, ['IL:1', 'IL:2']);
  assert.match(plan.message, /^Mark 2 schools as verified\?/);
});

check('schools already verified are left out', () => {
  const plan = bulkVerifyPlan([{ ...schools[0], isVerified: true }, schools[1]]);
  assert.deepEqual(plan.ids, ['IL:2']);
});

check('the result counts what the database changed', () => {
  assert.equal(verifiedResultMessage(3, 3), '3 schools marked as verified');
  assert.equal(verifiedResultMessage(3, 2), '2 of 3 schools marked as verified; the other 1 was not changed (archived or changed by someone else?)');
});

check('a long list goes in requests of at most 100', () => {
  const ids = Array.from({ length: 250 }, (_, i) => `IL:${i}`);
  assert.deepEqual(idChunks(ids).map((c) => c.length), [100, 100, 50]);
});

const page = readFileSync('src/pages/SchoolsPage.tsx', 'utf8');
check('the Schools page verifies the table\'s rows, after a confirmation', () => {
  assert.match(page, /onRowsShownChange=\{/, 'the table reports the rows it shows');
  assert.doesNotMatch(page, /verifySchoolsBulk\(filteredSchools/, 'no bulk verify from the pre-search list');
  assert.match(page, /<ConfirmDialog[\s\S]*?onConfirm=\{\(\) => verifySchoolsBulk\(verifyPlan\.ids\)\}/, 'verify runs from the confirmation');
});

console.log(`verify:bulk-verify  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
