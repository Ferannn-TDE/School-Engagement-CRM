/**
 * Fails if app code under src/ brings back an old action name, or formats a date or a
 * number outside the shared helpers (audit E08, design-system.md "Copy").
 *
 * Run:  npm run verify:copy
 *
 * The names live in src/constants/actions.ts. Comments are skipped: only code and text
 * people see is scanned. The dev-only component gallery is skipped too.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const srcDir = join(root, 'src');
const SKIP = new Set(['src/dev/ComponentGallery.tsx']);

// Each old name, as text people would see: inside quotes, backticks or JSX text.
const OLD_NAMES = [
  'Log Activity', 'Log contact', 'Log contacts', 'log a contact', 'Logged contact', 'logged contact',
  'Add New School', 'Add New Contact', 'Add School', 'Add Contact', 'Create Event',
  'Update School', 'Update Contact', 'Update Event', 'Update STEM program',
  'Edit School', 'Edit Contact', 'Edit Event',
  'Archive School', 'Archive Contact', 'Archive Event', 'Archive Logged Contact',
  'Clear Filters', 'Clear All Filters', 'Import Contacts', 'Generate List', 'View Details',
  'Mark as verified', 'Mark verified', 'Mark All Verified', 'Activity History', 'Copy Emails', 'Download Labels',
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RULES = [
  {
    name: 'old action name (use ACTIONS in src/constants/actions.ts)',
    // Plurals count too ("logged contacts"). Not part of a longer word, and "Generate List"
    // takes no plural: "Generate Lists" is still the page's name until its own rename.
    pattern: new RegExp(
      `(?<![A-Za-z])(?:(?:${OLD_NAMES.filter((n) => n !== 'Generate List').map(escape).join('|')})s?|Generate List)(?![A-Za-z])`,
      'g',
    ),
  },
  {
    name: 'date formatted outside src/utils/dates.ts (use formatDate, formatDateTime, formatTime, formatRange or formatMonth)',
    // date-fns format(), and the browser's own date formatting.
    pattern: /(?<![\w.])format\(|\.toLocaleDateString\(|\.toLocaleTimeString\(|\bIntl\.DateTimeFormat\b/g,
    allow: ['src/utils/dates.ts'],
  },
  {
    name: 'number formatted outside src/utils/numbers.ts (use formatCount or countNoun)',
    pattern: /\.toLocaleString\(|\bIntl\.NumberFormat\b/g,
    allow: ['src/utils/numbers.ts'],
  },
  {
    name: 'raw count printed (use formatCount or countNoun)',
    // {rows.length} as JSX text, or ${rows.length} in a template: shown without separators.
    pattern: /(?<![=\w])\{[A-Za-z_][\w.?!()]*\.(?:length|size)\}|\$\{[A-Za-z_][\w.?!()]*\.(?:length|size)\}/g,
    // A Map key, not text.
    allow: ['src/utils/counties.ts'],
  },
];

function* sourceFiles(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.(ts|tsx)$/.test(name)) yield path;
  }
}

/** Blank out comments, keeping line numbers. A "//" right after ":" is a URL, not a comment. */
function stripComments(text) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:\\])\/\/[^\n]*/gm, (m, before) => before + blank(m.slice(before.length)));
}

const found = [];
for (const file of sourceFiles(srcDir)) {
  const rel = relative(root, file);
  if (SKIP.has(rel)) continue;
  const text = stripComments(readFileSync(file, 'utf8'));
  for (const { name, pattern, allow } of RULES) {
    if (allow?.includes(rel)) continue;
    for (const match of text.matchAll(pattern)) {
      const line = text.slice(0, match.index).split('\n').length;
      found.push(`${rel}:${line}  ${name}: ${match[0]}`);
    }
  }
}

if (found.length) {
  console.error(`verify:copy: ${found.length} problem${found.length === 1 ? '' : 's'}`);
  for (const f of found) console.error(`  ${f}`);
  process.exit(1);
}
console.log('verify:copy: action names come from one list; dates and numbers go through the shared helpers');
