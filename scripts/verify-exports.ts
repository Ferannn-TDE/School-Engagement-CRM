/**
 * Every CSV and Excel export, and every list copied to the clipboard, keeps text as text
 * (audit C07). A cell that starts with =, +, -, @, a tab or a carriage return gets a
 * leading ' so a spreadsheet shows it instead of running it as a formula.
 *
 * Checks each writer below, and that no file outside this list starts a new download,
 * spreadsheet or clipboard copy without being added here.
 *
 * Run:  npm run verify:exports
 */
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as XLSX from 'xlsx';
import { toCsv } from '../src/utils/csv.ts';
import { contactsToCsv } from '../src/utils/helpers.ts';
import { listToCsv, type ListSpec } from '../src/utils/reportLists.ts';
import { emailsForClipboard } from '../src/utils/spreadsheetSafe.ts';
import { buildCombinedTemplate, buildContactsTemplate, buildSchoolsTemplate } from '../src/utils/importParsing.ts';
import { buildActivityTemplate } from '../src/utils/activityImportFile.ts';
import { buildSiueStudentTemplate } from '../src/utils/siueStudentsFile.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

// Each risky start, and what the cell must read as in the file.
const RISKY: Array<[string, string]> = [
  ['=1+1', "'=1+1"],
  ['+1 618 555 0100', "'+1 618 555 0100"],
  ['-2+3', "'-2+3"],
  ['@SUM(A1)', "'@SUM(A1)"],
  ['\tHIDDEN', "'\tHIDDEN"],
  ['\rHIDDEN', "'\rHIDDEN"],
];
const SAFE = ['Alpha High', 'O\'Fallon', 'a=b', ''];

/** The cells of a CSV text: handles quotes, doubled quotes and line breaks inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || (ch === '\r' && s[i + 1] === '\n')) {
      if (ch === '\r') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  row.push(cell); rows.push(row);
  return rows;
}

function expectCells(csv: string, values: string[], name: string) {
  const rows = parseCsv(csv);
  assert.equal(rows.length, values.length + 1, `${name}: one row per value plus the header`);
  values.forEach((v, i) => {
    const want = RISKY.find(([raw]) => raw === v)?.[1] ?? v;
    assert.equal(rows[i + 1][0], want, `${name}: ${JSON.stringify(v)}`);
  });
}

const values = [...RISKY.map(([raw]) => raw), ...SAFE, 'two\nlines'];

check('main table CSV (Export CSV on Schools, Contacts, Events, Activities)', () => {
  expectCells(toCsv([{ label: 'Name', value: (r: string) => r }], values), values, 'toCsv');
});

check('main table CSV keeps typed numbers as numbers', () => {
  const rows = parseCsv(toCsv([{ label: 'N', value: (r: number) => r }], [-5, 12]));
  assert.deepEqual(rows.slice(1).map((r) => r[0]), ['-5', '12']);
});

check('main table CSV neutralizes the header too', () => {
  assert.equal(parseCsv(toCsv([{ label: '=HEAD', value: () => '' }], []))[0][0], "'=HEAD");
});

check('Reports list CSV', () => {
  const list: ListSpec = {
    title: 't', subtitle: 's', filename: 'f', columns: [{ key: 'name', label: 'Name' }],
    rows: values.map((v) => ({ cells: { name: v } })),
  };
  expectCells(listToCsv(list), values, 'listToCsv');
});

check('Generate Lists contacts CSV', () => {
  expectCells(contactsToCsv(values.map((v) => ({ name: v })), ['name']), values, 'contactsToCsv');
});

check('Generate Lists copied emails', () => {
  const pasted = emailsForClipboard(['=cmd@x.org', 'plee@alpha.org', '+1@x.org', '@x.org', '-a@x.org']);
  assert.equal(pasted, "'=cmd@x.org, plee@alpha.org, '+1@x.org, '@x.org, '-a@x.org");
});

check('Excel templates: no cell starts like a formula', () => {
  const books = {
    contacts: buildContactsTemplate(), schools: buildSchoolsTemplate(), combined: buildCombinedTemplate(),
    activity: buildActivityTemplate(), siue: buildSiueStudentTemplate(),
  };
  for (const [name, wb] of Object.entries(books)) {
    for (const sheetName of wb.SheetNames) {
      const sheet = wb.Sheets[sheetName];
      for (const [ref, cell] of Object.entries(sheet)) {
        if (ref.startsWith('!')) continue;
        const c = cell as XLSX.CellObject;
        assert.ok(!c.f, `${name}/${sheetName}!${ref} is a formula`);
        if (c.t === 's') assert.ok(!/^[=+\-@\t\r]/.test(String(c.v)), `${name}/${sheetName}!${ref} starts like a formula: ${c.v}`);
      }
    }
  }
});

// Every place that hands data to a file or the clipboard. A new one fails here until it
// is checked above and added.
const EXPORTERS: Record<string, string[]> = {
  'src/utils/csv.ts': ['downloadFile('],
  'src/utils/helpers.ts': ['downloadFile('],
  'src/components/reports/ReportParts.tsx': ['downloadFile('],
  'src/pages/GenerateListsPage.tsx': ['downloadFile(', 'clipboard.writeText('],
  'src/services/databaseExportService.ts': ['downloadFile('], // JSON, admins only (verify:admin-export)
  'src/utils/importParsing.ts': ['aoa_to_sheet('],
  'src/utils/activityImportFile.ts': ['aoa_to_sheet('],
  'src/utils/siueStudentsFile.ts': ['aoa_to_sheet('],
  'src/components/imports/ActivityImport.tsx': ['XLSX.writeFile('],
  'src/components/imports/SiueStudentImport.tsx': ['XLSX.writeFile('],
  'src/pages/ImportPage.tsx': ['XLSX.writeFile('],
};
const PATTERNS = ['downloadFile(', 'clipboard.writeText(', 'aoa_to_sheet(', 'json_to_sheet(', 'XLSX.writeFile(', 'XLSX.write(', 'writeFileXLSX('];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

check('no export path outside the checked list', () => {
  const root = process.cwd();
  const unknown: string[] = [];
  for (const f of files(join(root, 'src'))) {
    const rel = relative(root, f).split('\\').join('/');
    const text = readFileSync(f, 'utf8');
    for (const p of PATTERNS) {
      if (text.includes(p) && !(EXPORTERS[rel] ?? []).includes(p)) {
        unknown.push(`${rel}: ${p}`);
      }
    }
  }
  assert.deepEqual(unknown, [], 'a new export path: check it above, then list it in EXPORTERS');
});

console.log(`verify:exports  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
