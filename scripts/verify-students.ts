/**
 * Checks the SIUE students file reader and the plan of what an upload saves
 * (src/utils/siueStudentsFile.ts, db/033), on workbooks built here and the synthetic
 * schools list in scripts/fixtures/activity-import. No database, no live data.
 *
 * Run:  npm run verify:students
 *
 * Covers: the template and a file headed "School name" are read; a file with a
 * student-level header ("Student Name", "Banner ID", ...) is refused; counts must be
 * whole numbers of at least 1 (0 skipped); the type column; repeated rows are added up
 * (schools and other institutions alike); unmatched rows are kept as other
 * institutions, so the saved total is the file's total; every count is an integer.
 */
import * as XLSX from 'xlsx';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { matchRows, type MatchSchool, type RowOutcome } from '../src/utils/activityImportMatch.ts';
import { isStudentLevelHeader } from '../src/utils/siueStudentHeaders.ts';
import {
  COMPLETE_TERM_NOTE,
  SIUE_TEMPLATE_HEADER,
  buildSiueStudentTemplate,
  parseStudentCount,
  parseStudentType,
  planSiueStudents,
  readSiueStudentWorkbook,
} from '../src/utils/siueStudentsFile.ts';

const schools: MatchSchool[] = JSON.parse(
  readFileSync(join(process.cwd(), 'scripts', 'fixtures', 'activity-import', 'schools.json'), 'utf8')
);

let passed = 0;
const failures: string[] = [];
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures.push(`${name}: ${(err as Error).message}`);
    console.log(`  FAIL ${name}\n       ${(err as Error).message}`);
  }
}

function book(rows: unknown[][], sheet = 'Students'): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return wb;
}

/** Read, match, and plan with every Matched row ticked (as the screen starts), except
 *  an archived school, which counts only once someone chooses Restore. */
function plan(rows: unknown[][]) {
  const read = readSiueStudentWorkbook(book(rows));
  assert.ok(read.ok, 'the file should read');
  const matches = matchRows(read.rows.map(({ row, name, city, state }) => ({ row, name, city, state })), schools);
  const outcomes = new Map<number, RowOutcome>(matches.map((m) => [m.row, m.outcome]));
  const choices: Record<number, string | null> = {};
  for (const m of matches) choices[m.row] = m.outcome === 'matched' && !m.candidates[0].school.archived ? m.candidates[0].school.id : null;
  return { read, matches, plan: planSiueStudents({ rows: read.rows, hasTypeColumn: read.hasTypeColumn, outcomes, choices }) };
}

const HEADER = ['School name', 'City', 'State', 'Student count'];

console.log('Headers: counts only');
check('the template reads (an empty template has no rows, and is not refused)', () => {
  const result = readSiueStudentWorkbook(buildSiueStudentTemplate());
  assert.deepEqual(result, { ok: false, reason: 'no-rows' });
});
check('the filled-in template reads; its header row is skipped', () => {
  const wb = buildSiueStudentTemplate();
  XLSX.utils.sheet_add_aoa(wb.Sheets.Students, [['Alton High School', 'Alton', 'IL', 12, 'Freshman', '140080']], { origin: -1 });
  const result = readSiueStudentWorkbook(wb);
  assert.ok(result.ok);
  assert.deepEqual(result.headerRows, [1]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.sheetName, 'Students');
});
check('a file headed "School name", "City", "State" reads', () => {
  const result = readSiueStudentWorkbook(book([HEADER, ['Alton High School', 'Alton', 'IL', '5']]));
  assert.ok(result.ok);
  assert.deepEqual(result.headerRows, [1]);
});
check('"Student Name" is refused, with its cell', () => {
  const result = readSiueStudentWorkbook(book([['Student Name', ...HEADER], ['Sam Park', 'Alton High School', 'Alton', 'IL', '1']]));
  assert.deepEqual(result, { ok: false, reason: 'student-level', header: { text: 'Student Name', cell: 'A1' } });
});
check('"Banner ID" is refused, even far to the right', () => {
  const result = readSiueStudentWorkbook(book([[...HEADER, '', '', '', 'Banner ID'], ['Alton High School', 'Alton', 'IL', '1', '', '', '', '800123456']]));
  assert.deepEqual(result, { ok: false, reason: 'student-level', header: { text: 'Banner ID', cell: 'H1' } });
});
check('other student-level headers are refused; the upload\'s own are not', () => {
  for (const h of ['First Name', 'last_name', 'Student ID', 'UIN', 'DOB', 'Date of Birth', 'E-mail', 'Email Address', 'student email'])
    assert.ok(isStudentLevelHeader(h), h);
  for (const h of [...SIUE_TEMPLATE_HEADER, 'School', 'Name', 'ID', 'High School', 'Students', 'Count', 'Zip'])
    assert.ok(!isStudentLevelHeader(h), h);
});

console.log('Columns A to F only (B13)');
check('a filled cell in column G or later is refused, naming the column and cell', () => {
  const result = readSiueStudentWorkbook(book([HEADER, ['Alton High School', 'Alton', 'IL', '5', '', '', 'note']]));
  assert.deepEqual(result, { ok: false, reason: 'extra-column', header: { text: 'note', cell: 'G2' }, column: 'G' });
  const far = readSiueStudentWorkbook(book([[...HEADER, '', '', '', 'Zip'], ['Alton High School', 'Alton', 'IL', '5']]));
  assert.ok(!far.ok && far.reason === 'extra-column' && far.column === 'H', JSON.stringify(far));
});
check('a blank or spaces-only cell past column F is fine', () => {
  const result = readSiueStudentWorkbook(book([[...HEADER, '', '', '', '  '], ['Alton High School', 'Alton', 'IL', '5', '', '', '']]));
  assert.ok(result.ok, JSON.stringify(result));
});
check('an unknown header in A to F is refused, naming the column', () => {
  const result = readSiueStudentWorkbook(book([['School name', 'City', 'State', 'Student count', 'Kind'], ['Alton High School', 'Alton', 'IL', '5', 'Freshman']]));
  assert.deepEqual(result, { ok: false, reason: 'unknown-header', header: { text: 'Kind', cell: 'E1' }, column: 'E' });
  const swapped = readSiueStudentWorkbook(book([['School name', 'State', 'City', 'Student count'], ['Alton High School', 'IL', 'Alton', '5']]));
  assert.ok(!swapped.ok && swapped.reason === 'unknown-header' && swapped.column === 'B', JSON.stringify(swapped));
});
check('the template\'s headers and their usual variants are known', () => {
  assert.ok(readSiueStudentWorkbook(book([SIUE_TEMPLATE_HEADER, ['Alton High School', 'Alton', 'IL', '5', 'Freshman', '140080']])).ok);
  assert.ok(readSiueStudentWorkbook(book([['High School', 'city', 'ST', 'Students', 'Type', 'CEEB'], ['Alton High School', 'Alton', 'IL', '5', 'Freshman', '140080']])).ok);
  assert.ok(readSiueStudentWorkbook(book([['Institution', 'City', 'State', 'Number of students'], ['Alton High School', 'Alton', 'IL', '5']])).ok);
});
check('the upload screen explains both refusals', () => {
  const screen = readFileSync('src/components/imports/SiueStudentImport.tsx', 'utf8');
  assert.match(screen, /'extra-column'/);
  assert.match(screen, /'unknown-header'/);
});

console.log('Counts and types');
check('whole numbers of at least 1; 0 is "nothing to store"; anything else is an error', () => {
  assert.deepEqual(parseStudentCount('12'), { ok: true, value: 12 });
  assert.deepEqual(parseStudentCount('1,204'), { ok: true, value: 1204 });
  assert.deepEqual(parseStudentCount('7.0'), { ok: true, value: 7 });
  assert.deepEqual(parseStudentCount('0'), { ok: false, zero: true });
  for (const bad of ['', '-1', '2.5', 'ten', '1e3', '12 students']) assert.equal(parseStudentCount(bad).ok, false, bad);
});
check('types: Freshman/Freshmen, Transfer(s), Other; anything else unrecognised', () => {
  assert.equal(parseStudentType('Freshmen'), 'freshman');
  assert.equal(parseStudentType('TRANSFER'), 'transfer');
  assert.equal(parseStudentType('other'), 'other');
  assert.equal(parseStudentType('Sophomore'), null);
  assert.equal(parseStudentType(''), null);
});
check('a bad count blocks saving and names its row; 0 rows are skipped with a note', () => {
  const { plan: p } = plan([HEADER, ['Alton High School', 'Alton', 'IL', '2.5'], ['Triad High School', 'Troy', 'IL', '0'], ['Barrington High School', 'Barrington', 'IL', '']]);
  assert.deepEqual(p.problems.map((x) => x.row), [2, 4]);
  assert.deepEqual(p.zeroRows, [3]);
});
check('no type column: every count is "unspecified"', () => {
  const { plan: p } = plan([HEADER, ['Alton High School', 'Alton', 'IL', '9']]);
  assert.deepEqual(p.counts, [{ schoolId: 'IL-alton', studentType: 'unspecified', studentCount: 9, ceebAsTyped: '' }]);
});
check('a type column: every row needs a recognised type', () => {
  const { plan: p } = plan([[...HEADER, 'Student type'], ['Alton High School', 'Alton', 'IL', '9', 'Freshman'], ['Barrington High School', 'Barrington', 'IL', '3', ''], ['Eureka High School', 'Eureka', 'IL', '3', 'Junior']]);
  assert.deepEqual(p.problems.map((x) => x.row), [3, 4]);
  assert.deepEqual(p.counts.map((c) => c.studentType), ['freshman']);
});

console.log('What is saved');
const FILE = [
  [...HEADER, 'Student type', 'CEEB code'],
  ['Alton High School', 'Alton', 'IL', '12', 'Freshman', '140080'],
  ['Alton Senior High', 'Alton', 'IL', '3', 'Freshman', '140081'],
  ['Alton High School', 'Alton', 'IL', '4', 'Transfer', ''],
  ['Lewis and Clark Community College', 'Godfrey', 'IL', '7', 'Transfer', ''],
  ['Lewis and Clark Community College', 'Godfrey', 'IL', '2', 'Transfer', ''],
  ['Lewis and Clark Community College', 'Godfrey', 'IL', '1', 'Freshman', ''],
  ['Lincoln High School', 'Lincoln', 'NE', '6', 'Freshman', ''],
  ['Homeschool', '', '', '5', 'Freshman', ''],
  ['Triad High School', 'Troy', 'IL', '8', 'Freshman', ''],
];
check('the same school and type on several rows is added up, CEEB codes kept', () => {
  const { plan: p, matches } = plan(FILE);
  assert.equal(matches.find((m) => m.row === 3)!.outcome, 'matched', 'Alton Senior High matches Alton High School');
  const fr = p.counts.find((c) => c.schoolId === 'IL-alton' && c.studentType === 'freshman')!;
  assert.equal(fr.studentCount, 15);
  assert.equal(fr.ceebAsTyped, '140080, 140081');
  assert.equal(p.counts.find((c) => c.schoolId === 'IL-alton' && c.studentType === 'transfer')!.studentCount, 4);
});
check('repeated other institutions (same name, city, state, CEEB and type) are added up', () => {
  const { plan: p } = plan(FILE);
  const lc = p.other.filter((o) => o.nameAsTyped === 'Lewis and Clark Community College');
  assert.deepEqual(lc.map((o) => [o.studentType, o.studentCount, o.kind]), [['transfer', 9, 'college'], ['freshman', 1, 'college']]);
  const keys = p.other.map((o) => [o.nameAsTyped, o.cityAsTyped, o.stateAsTyped, o.ceebAsTyped, o.studentType].join('|'));
  assert.equal(new Set(keys).size, keys.length, 'no two other rows share the unique key');
  const schoolKeys = p.counts.map((c) => `${c.schoolId}|${c.studentType}`);
  assert.equal(new Set(schoolKeys).size, schoolKeys.length, 'no two school counts share the unique key');
});
check('unmatched rows are kept as other institutions, with their kind', () => {
  const { plan: p } = plan(FILE);
  const kinds = Object.fromEntries(p.other.map((o) => [o.nameAsTyped, o.kind]));
  assert.equal(kinds['Lincoln High School'], 'not_in_list');
  assert.equal(kinds['Homeschool'], 'placeholder');
  assert.equal(kinds['Triad High School'], 'not_in_list', 'an archived school (not offered) is kept by name');
});
check('the saved total equals the file\'s total (48)', () => {
  const { plan: p } = plan(FILE);
  assert.equal(p.fileTotal, 48);
  assert.equal(p.savedTotal, 48);
  assert.deepEqual(p.problems, []);
});
check('unticking a matched school keeps its students, as an other institution', () => {
  const read = readSiueStudentWorkbook(book([HEADER, ['Alton High School', 'Alton', 'IL', '6']]));
  assert.ok(read.ok);
  const p = planSiueStudents({ rows: read.rows, hasTypeColumn: false, outcomes: new Map([[2, 'matched']]), choices: { 2: null } });
  assert.deepEqual(p.counts, []);
  assert.deepEqual(p.other.map((o) => [o.nameAsTyped, o.studentCount, o.kind]), [['Alton High School', 6, 'not_in_list']]);
});
check('every count sent is a whole-number integer', () => {
  const { plan: p } = plan([HEADER, ['Alton High School', 'Alton', 'IL', '1,204'], ['Somewhere College', 'X', 'IL', '3.0']]);
  for (const c of [...p.counts, ...p.other]) assert.ok(Number.isInteger(c.studentCount) && c.studentCount >= 1, String(c.studentCount));
});
check('nothing in the plan carries anything but the agreed fields', () => {
  const { plan: p } = plan(FILE);
  for (const c of p.counts) assert.deepEqual(Object.keys(c).sort(), ['ceebAsTyped', 'schoolId', 'studentCount', 'studentType']);
  for (const o of p.other) assert.deepEqual(Object.keys(o).sort(), ['ceebAsTyped', 'cityAsTyped', 'kind', 'nameAsTyped', 'stateAsTyped', 'studentCount', 'studentType']);
});
check('a file without the Students sheet reads its first sheet', () => {
  const result = readSiueStudentWorkbook(book([HEADER, ['Alton High School', 'Alton', 'IL', '1']], 'Sheet1'));
  assert.ok(result.ok);
  assert.equal(result.sheetName, 'Sheet1');
});

console.log('Template');
check('the template has the six columns and says an upload is a complete term', () => {
  const wb = buildSiueStudentTemplate();
  assert.deepEqual(wb.SheetNames, ['Students', 'Instructions']);
  const head = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Students, { header: 1 })[0];
  assert.deepEqual(head, SIUE_TEMPLATE_HEADER);
  const text = JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets.Instructions, { header: 1 }));
  assert.ok(text.includes(COMPLETE_TERM_NOTE));
  assert.ok(COMPLETE_TERM_NOTE === "This upload should include all students for the term; it replaces the term's current upload.");
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
