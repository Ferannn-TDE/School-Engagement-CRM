// The headers a SIUE students file is refused for: columns that would hold something
// about a single student. The upload is counts only (db/033), so a file with any of
// these is refused before anything is matched or saved.
//
// Whole headers only, after tidying case, punctuation and spacing: "Student Name" and
// "Banner ID" are refused, "School name", "City" and "State" never are. Plain "Name"
// and "ID" are not on the list: on their own they usually mean the school.
//
// This is the only file in the SIUE students path allowed to name these fields
// (scripts/verify-no-student-fields.mjs), and the reader must use it.

const REFUSED = [
  'student', 'student name', 'students name', 'name of student', 'first name', 'firstname', 'given name',
  'last name', 'lastname', 'surname', 'family name', 'middle name', 'middle initial', 'full name',
  'preferred name', 'legal name',
  'student id', 'studentid', 'student number', 'student no', 'student num', 'banner id', 'bannerid',
  'banner number', 'banner', 'uin', 'siue id', 'e number', 'enumber', 'ssn', 'social security number',
  'dob', 'date of birth', 'birth date', 'birthdate', 'birthday',
  'email', 'e mail', 'email address', 'e mail address', 'student email', 'siue email', 'personal email',
];

/** Lower case, punctuation to spaces, single spaces: "E-Mail Address" → "e mail address". */
export function tidyHeader(text: string): string {
  return text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const REFUSED_SET = new Set(REFUSED);

export function isStudentLevelHeader(text: string): boolean {
  return REFUSED_SET.has(tidyHeader(text));
}

export interface RefusedHeader {
  /** The cell's text, as in the file. */
  text: string;
  /** Spreadsheet address, e.g. "B1". */
  cell: string;
}

/** A zero-based column index as a spreadsheet letter: 0 → "A", 26 → "AA". */
export const columnLetter = (c: number): string => {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** The first cell anywhere in the sheet whose whole text is a student-level header. */
export function findStudentLevelHeader(grid: unknown[][]): RefusedHeader | null {
  for (let r = 0; r < grid.length; r++) {
    const cells = grid[r] ?? [];
    for (let c = 0; c < cells.length; c++) {
      const text = String(cells[c] ?? '').trim();
      if (text && isStudentLevelHeader(text)) return { text, cell: `${columnLetter(c)}${r + 1}` };
    }
  }
  return null;
}

/** For the template's Instructions sheet and the upload screen. */
export const COUNTS_ONLY_NOTE =
  'Counts only. Never add a column for a student\'s name, ID, birth date or email: a file with one is refused.';
