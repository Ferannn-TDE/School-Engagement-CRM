/**
 * Fails if a student-level field (a student's name, ID, birth date or email) appears in
 * the SIUE students upload path. The upload is counts only (db/033): school, city,
 * state, count, student type and CEEB code. Nothing about a single student is ever
 * read, stored or sent.
 *
 * Run:  npm run verify:no-student-fields
 *
 * The upload path is every file under src/ whose name contains "siueStudent" (or
 * "siue-student", "siue_student"), plus every migration under db/ that creates or
 * changes the siue_student tables. A migration that only asks whether a school has counts
 * ("from public.siue_student_counts", as db/042 does) isn't part of it. In those files, outside comments, no identifier or
 * string may name a student-level field. Two exceptions, both spelled out below:
 *   * the staff stamp in SQL, created_by / archived_by = auth.jwt() ->> 'email' (who
 *     saved or archived an upload, as on every table);
 *   * src/utils/siueStudentHeaders.ts, which holds the list of headers the file reader
 *     REFUSES, and must be used by the reader.
 * These files must not read import_rows or visitor names (db/029) either.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

// Student-level fields, as identifiers or text: snake_case, camelCase or words.
const FIELD = new RegExp(
  '\\b(' +
    [
      'student[_ ]?name', 'studentname', 'first[_ ]?name', 'firstname', 'last[_ ]?name', 'lastname',
      'middle[_ ]?name', 'middlename', 'full[_ ]?name', 'fullname', 'preferred[_ ]?name', 'legal[_ ]?name',
      'student[_ ]?(id|number|no)', 'studentid', 'banner[_ ]?(id|number)', 'bannerid', 'uin', 'siue[_ ]?id',
      'dob', 'date[_ ]?of[_ ]?birth', 'birth[_ ]?date', 'birthdate', 'birthday',
      'e[-_ ]?mail', 'email[_ ]?address', 'ssn', 'social[_ ]?security',
    ].join('|') +
    ')\\b',
  'i'
);
const VISITOR_NAMES = /visitorName|visitor_name|fetchVisitorNames|fetchImportRows|import_rows/;
const STAFF_STAMP = /^\s*(created_by|archived_by)?.*auth\.jwt\(\)\s*->>\s*'email'/;
const HEADER_LIST = 'src/utils/siueStudentHeaders.ts';
const READER = 'src/utils/siueStudentsFile.ts';

const problems = [];

// The pattern itself: it must catch the student-level headers and leave the upload's
// own columns alone. A change that breaks either fails here.
const mustHit = ['Student Name', 'student_name', 'studentName', 'First name', 'lastName', 'Banner ID',
  'banner_id', 'UIN', 'Student ID', 'studentId', 'DOB', 'Date of birth', 'birthDate', 'email', 'E-mail',
  'Email address', 'SSN'];
const mustMiss = ['School name', 'school_name', 'City', 'State', 'Student count', 'student_count',
  'Student type', 'student_type', 'CEEB code', 'ceeb_as_typed', 'created_by', 'name_as_typed',
  'Warning banner', 'build', 'fluid', 'students'];
for (const s of mustHit) if (!FIELD.test(s)) problems.push(`pattern misses "${s}": fix FIELD in this script`);
for (const s of mustMiss) if (FIELD.test(s)) problems.push(`pattern wrongly hits "${s}": fix FIELD in this script`);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** The text with comments blanked out (line numbers kept). */
function stripComments(text, sql) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  out = out
    .split('\n')
    .map((line) => (sql ? line.replace(/--.*$/, '') : line.replace(/(^|[^:'"`])\/\/.*$/, '$1')))
    .join('\n');
  return out;
}

const files = [];
for (const path of walk(join(root, 'src'))) {
  const rel = relative(root, path);
  if (/\.(ts|tsx|js|jsx)$/.test(rel) && /siue[-_]?student/i.test(rel)) files.push(rel);
}
for (const name of readdirSync(join(root, 'db'))) {
  if (!/^\d{3}_.*\.sql$/.test(name)) continue;
  const rel = `db/${name}`;
  const text = stripComments(readFileSync(join(root, rel), 'utf8'), true);
  if (/siue_student/.test(text.replace(/select '[^']*' from public\.siue_student_counts c where/g, ''))) files.push(rel);
}
if (!files.includes('db/033_siue_student_counts.sql')) problems.push('db/033_siue_student_counts.sql was not found or not scanned');

for (const rel of files) {
  const raw = readFileSync(join(root, rel), 'utf8');
  const lines = stripComments(raw, rel.endsWith('.sql')).split('\n');
  lines.forEach((line, i) => {
    if (VISITOR_NAMES.test(line)) problems.push(`${rel}:${i + 1}  visitor names / import_rows don't belong in the SIUE students path`);
    if (rel === HEADER_LIST) return;
    if (!FIELD.test(line)) return;
    if (rel.endsWith('.sql') && STAFF_STAMP.test(line)) return;
    problems.push(`${rel}:${i + 1}  student-level field: ${line.trim().slice(0, 120)}`);
  });
}

// The reader must use the refusal list.
if (existsSync(join(root, READER))) {
  const reader = readFileSync(join(root, READER), 'utf8');
  if (!/from '\.\/siueStudentHeaders'/.test(reader)) problems.push(`${READER} must import the refusal list from ./siueStudentHeaders`);
}

if (problems.length) {
  console.error('verify:no-student-fields FAILED: the SIUE students upload is counts only (db/033).');
  for (const p of problems) console.error('  ' + p);
  console.error('Never read, store or send a student\'s name, ID, birth date or email in this path.');
  process.exit(1);
}
console.log(`verify:no-student-fields: no student-level field in the ${files.length} file${files.length === 1 ? '' : 's'} of the SIUE students path`);
