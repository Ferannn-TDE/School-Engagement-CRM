import * as XLSX from 'xlsx';
import type { RowOutcome } from './activityImportMatch';
import { columnLetter, COUNTS_ONLY_NOTE, findStudentLevelHeader, tidyHeader, type RefusedHeader } from './siueStudentHeaders';

// Reading a SIUE students file (db/033): counts of current SIUE students by the high
// school they came from. Columns by position, like the activity template:
//   1 School name, 2 City, 3 State, 4 Student count, 5 Student type (optional),
//   6 CEEB code (optional, kept as typed, never used to match).
// The "Students" sheet is read if there is one, else the first sheet. Counts only: a
// sheet with any student-level header (siueStudentHeaders.ts) is refused before
// anything is matched.

export type SiueStudentType = 'freshman' | 'transfer' | 'other' | 'unspecified';
export type OtherKind = 'college' | 'not_in_list' | 'placeholder';

export const STUDENT_TYPE_LABELS: Record<SiueStudentType, string> = {
  freshman: 'Freshman',
  transfer: 'Transfer',
  other: 'Other',
  unspecified: 'Not given',
};

export interface SiueFileRow {
  /** Spreadsheet row number, 1-based. */
  row: number;
  name: string;
  city: string;
  state: string;
  /** Column 4 as typed. */
  count: string;
  /** Column 5 as typed. */
  type: string;
  /** Column 6 as typed. */
  ceeb: string;
}

export type SiueFileResult =
  | { ok: true; rows: SiueFileRow[]; headerRows: number[]; sheetName: string; hasTypeColumn: boolean }
  | { ok: false; reason: 'no-sheets' | 'no-rows' }
  | { ok: false; reason: 'student-level'; header: RefusedHeader }
  /** Something in column G or later, or a header in A–F that isn't the column's (audit B13). */
  | { ok: false; reason: 'extra-column' | 'unknown-header'; header: RefusedHeader; column: string };

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const HEADER_NAME = /\b(school|name|institution|high school)\b/i;

/** A whole number written plainly ("12", "1,204", "12.0"); null for anything else. */
function wholeNumber(text: string): number | null {
  const t = text.trim();
  if (/^\d{1,3}(,\d{3})+$/.test(t)) return Number(t.replace(/,/g, ''));
  if (/^\d+(\.0+)?$/.test(t)) return Number(t);
  return null;
}

export type CountCheck = { ok: true; value: number } | { ok: false; zero: true } | { ok: false; zero: false; message: string };

/** Column 4: a whole number of at least 1. 0 means nothing to store. */
export function parseStudentCount(text: string): CountCheck {
  const t = text.trim();
  if (!t) return { ok: false, zero: false, message: 'No student count' };
  const n = wholeNumber(t);
  if (n === 0) return { ok: false, zero: true };
  if (n === null || !Number.isSafeInteger(n)) return { ok: false, zero: false, message: `Student count "${t}" isn't a whole number` };
  if (n > 999999) return { ok: false, zero: false, message: `Student count ${t} is too large` };
  return { ok: true, value: n };
}

/** Column 5: Freshman, Transfer or Other (and their plurals); null when not recognised. */
export function parseStudentType(text: string): Exclude<SiueStudentType, 'unspecified'> | null {
  const t = tidyHeader(text);
  if (['freshman', 'freshmen', 'first year', 'firstyear', 'new freshman', 'new freshmen'].includes(t)) return 'freshman';
  if (['transfer', 'transfers', 'new transfer', 'new transfers'].includes(t)) return 'transfer';
  if (t === 'other') return 'other';
  return null;
}

/** The columns an upload has: A–F, as in the template. */
const COLUMN_COUNT = 6;

/** The headings each column A–F accepts, tidied (tidyHeader). */
const KNOWN_HEADERS: string[][] = [
  ['school name', 'school', 'high school', 'high school name', 'name', 'institution', 'institution name', 'school institution'],
  ['city', 'town'],
  ['state', 'st'],
  ['student count', 'count', 'students', 'number of students', 'student total', 'total', 'total students', 'enrolled', 'enrollment', 'headcount'],
  ['student type', 'type'],
  ['ceeb code', 'ceeb', 'ceeb number', 'ceeb no'],
];

export function readSiueStudentWorkbook(workbook: XLSX.WorkBook): SiueFileResult {
  if (!workbook.SheetNames.length) return { ok: false, reason: 'no-sheets' };
  const sheetName = workbook.SheetNames.find((n) => n.trim().toLowerCase() === 'students') ?? workbook.SheetNames[0];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
    header: 1,
    defval: '',
    blankrows: true,
    raw: false,
  });

  const refused = findStudentLevelHeader(grid);
  if (refused) return { ok: false, reason: 'student-level', header: refused };

  // Columns A–F only (audit B13): anything further right is refused, not ignored.
  for (let r = 0; r < grid.length; r++) {
    const cells = grid[r] ?? [];
    for (let c = COLUMN_COUNT; c < cells.length; c++) {
      const text = clean(cells[c]);
      if (text) return { ok: false, reason: 'extra-column', header: { text, cell: `${columnLetter(c)}${r + 1}` }, column: columnLetter(c) };
    }
  }

  const all: SiueFileRow[] = grid.map((cells, i) => {
    const [name, city, state, count, type, ceeb] = [0, 1, 2, 3, 4, 5].map((c) => clean(cells[c]));
    return { row: i + 1, name, city, state, count, type, ceeb };
  });
  while (all.length && !all[all.length - 1].name && !all[all.length - 1].city && !all[all.length - 1].state && !all[all.length - 1].count) {
    all.pop();
  }

  // Header rows: a school-name heading over a count heading that isn't a number.
  const headerRows: number[] = [];
  const rows = all.filter((r) => {
    const isHeader = HEADER_NAME.test(r.name) && !!r.count && wholeNumber(r.count) === null && /count|student|number|total|enroll/i.test(r.count);
    if (isHeader) headerRows.push(r.row);
    return !isHeader;
  });

  // Each heading must be its column's (audit B13): a type in the CEEB column, or City and
  // State swapped, would otherwise be read as the wrong thing.
  for (const row of headerRows) {
    const cells = grid[row - 1] ?? [];
    for (let c = 0; c < COLUMN_COUNT; c++) {
      const text = clean(cells[c]);
      if (text && !KNOWN_HEADERS[c].includes(tidyHeader(text))) {
        return { ok: false, reason: 'unknown-header', header: { text, cell: `${columnLetter(c)}${row}` }, column: columnLetter(c) };
      }
    }
  }

  if (!rows.some((r) => r.name || r.count)) return { ok: false, reason: 'no-rows' };
  const hasTypeColumn = rows.some((r) => r.type !== '');
  return { ok: true, rows, headerRows, sheetName, hasTypeColumn };
}

// ── Planning what is saved ─────────────────────────────────────────────────────────

export interface NewSiueStudentCount {
  schoolId: string;
  studentType: SiueStudentType;
  studentCount: number;
  /** The distinct CEEB codes the rows gave, joined with ", ". */
  ceebAsTyped: string;
}

export interface NewSiueStudentOther {
  nameAsTyped: string;
  cityAsTyped: string;
  stateAsTyped: string;
  ceebAsTyped: string;
  kind: OtherKind;
  studentType: SiueStudentType;
  studentCount: number;
}

export interface RowProblem {
  row: number;
  message: string;
}

export interface SiueStudentPlan {
  counts: NewSiueStudentCount[];
  other: NewSiueStudentOther[];
  /** Rows that block saving until the file is fixed. */
  problems: RowProblem[];
  /** Rows with a count of 0: nothing to store. */
  zeroRows: number[];
  /** Students in the file's valid rows; equals what is saved. */
  fileTotal: number;
  savedTotal: number;
}

export interface PlanInput {
  rows: SiueFileRow[];
  hasTypeColumn: boolean;
  /** The matcher's outcome per row number. */
  outcomes: Map<number, RowOutcome>;
  /** The school chosen for each row, or null: saved as an other institution. */
  choices: Record<number, string | null>;
}

function kindFor(outcome: RowOutcome | undefined): OtherKind {
  if (outcome === 'not_k12') return 'college';
  if (outcome === 'not_a_school') return 'placeholder';
  return 'not_in_list';
}

/**
 * What the upload saves: one count per school and type (rows added up), and one row per
 * other institution with the same name, city, state, CEEB and type (rows added up), so
 * the database's unique rules are never hit. Every valid row is saved somewhere, so the
 * saved total always equals the file's total.
 */
export function planSiueStudents({ rows, hasTypeColumn, outcomes, choices }: PlanInput): SiueStudentPlan {
  const problems: RowProblem[] = [];
  const zeroRows: number[] = [];
  const counts = new Map<string, NewSiueStudentCount & { ceebs: string[] }>();
  const other = new Map<string, NewSiueStudentOther>();
  let fileTotal = 0;

  for (const r of rows) {
    const outcome = outcomes.get(r.row);
    if (outcome === 'blank' || outcome === 'header') continue;
    if (!r.name && !r.count && !r.city && !r.state) continue;

    const count = parseStudentCount(r.count);
    if (!count.ok) {
      if (count.zero) zeroRows.push(r.row);
      else problems.push({ row: r.row, message: count.message });
      continue;
    }
    let type: SiueStudentType = 'unspecified';
    if (hasTypeColumn) {
      const parsed = parseStudentType(r.type);
      if (!parsed) {
        problems.push({ row: r.row, message: r.type ? `Student type "${r.type}" isn't Freshman, Transfer or Other` : 'No student type (the file has a type column, so every row needs one)' });
        continue;
      }
      type = parsed;
    }
    if (!r.name) {
      problems.push({ row: r.row, message: 'No school name' });
      continue;
    }

    fileTotal += count.value;
    const schoolId = choices[r.row] ?? null;
    if (schoolId) {
      const key = `${schoolId}\u0000${type}`;
      const entry = counts.get(key) ?? { schoolId, studentType: type, studentCount: 0, ceebAsTyped: '', ceebs: [] };
      entry.studentCount += count.value;
      if (r.ceeb && !entry.ceebs.includes(r.ceeb)) entry.ceebs.push(r.ceeb);
      counts.set(key, entry);
    } else {
      const key = [r.name, r.city, r.state, r.ceeb, type].join('\u0000');
      const entry = other.get(key) ?? {
        nameAsTyped: r.name, cityAsTyped: r.city, stateAsTyped: r.state, ceebAsTyped: r.ceeb,
        kind: kindFor(outcome), studentType: type, studentCount: 0,
      };
      entry.studentCount += count.value;
      other.set(key, entry);
    }
  }

  const countList = [...counts.values()].map(({ ceebs, ...c }) => ({ ...c, ceebAsTyped: ceebs.join(', ').slice(0, 100) }));
  const otherList = [...other.values()];
  const savedTotal = [...countList, ...otherList].reduce((n, c) => n + c.studentCount, 0);
  return { counts: countList, other: otherList, problems, zeroRows, fileTotal, savedTotal };
}

// ── Template ──────────────────────────────────────────────────────────────────────

export const SIUE_TEMPLATE_HEADER = ['School name', 'City', 'State', 'Student count', 'Student type', 'CEEB code'];

/** Shown on the upload screen and in the template: an upload is a whole term. */
export const COMPLETE_TERM_NOTE =
  "This upload should include all students for the term; it replaces the term's current upload.";

export function buildSiueStudentTemplate(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const students = XLSX.utils.aoa_to_sheet([SIUE_TEMPLATE_HEADER]);
  students['!cols'] = [{ wch: 40 }, { wch: 20 }, { wch: 8 }, { wch: 14 }, { wch: 14 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, students, 'Students');
  const instructions = XLSX.utils.aoa_to_sheet([
    ['How to fill in the Students sheet'],
    [''],
    ['One row per school (and student type), on the Students sheet. Six columns:'],
    ['School name', 'The high school (or college, for transfers) as you know it. It does not need to match exactly.'],
    ['City', 'Optional. Used only to tell apart schools with the same name.'],
    ['State', 'The school\'s state, e.g. IL or MO.'],
    ['Student count', 'A whole number: how many current SIUE students came from this school. Rows with 0 are skipped.'],
    ['Student type', 'Optional: Freshman, Transfer or Other. If you use this column, fill it on every row.'],
    ['CEEB code', 'Optional. Kept as typed; not used to match schools.'],
    [''],
    [COMPLETE_TERM_NOTE],
    ['The term is chosen in the app. Earlier uploads for the term are kept as history, never added in.'],
    [COUNTS_ONLY_NOTE],
    ['Schools that aren\'t in our list (colleges, schools elsewhere) are kept by name with their count, so totals add up.'],
    ['This sheet is never imported.'],
  ]);
  instructions['!cols'] = [{ wch: 40 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, instructions, 'Instructions');
  return wb;
}
