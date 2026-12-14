/**
 * A14: a list or import screen whose data failed to load shows an error and a Retry
 * button, never an empty table. An empty list only ever means the database said so.
 *
 * The shared error box is rendered here; the screens are checked in the source, so a new
 * screen that reads from the database and forgets its error fails this script.
 *
 * Run:  npm run verify:load-errors
 */
import { strict as assert } from 'node:assert';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as errorParts from '../src/components/common/ErrorBanner.tsx';
import * as writeErrors from '../src/utils/writeErrors.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
  f.isDirectory() ? files(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${dir}/${f.name}`] : []);
const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const screens = [...files('src/pages'), ...files('src/components')];

// ---------------------------------------------------------------------------
// The error box
// ---------------------------------------------------------------------------

const LoadError = (errorParts as Record<string, unknown>).LoadError as ComponentType<{ title: string; message: string; onRetry: () => void }> | undefined;
const loadErrorReason = (writeErrors as Record<string, unknown>).loadErrorReason as ((e: unknown) => string) | undefined;

check('the error box is announced, says why, and has a Retry button', () => {
  assert.ok(LoadError, 'ErrorBanner.tsx has no LoadError');
  const html = renderToStaticMarkup(createElement(LoadError, { title: 'Recent imports couldn’t be loaded', message: 'no connection', onRetry: () => {} }));
  assert.match(html, /role="alert"/);
  assert.match(html, /Recent imports couldn’t be loaded/);
  assert.match(html, /no connection/);
  assert.match(html, /<button[^>]*>.*Retry.*<\/button>/s);
});

check('a failed read is explained as a read, not as a save', () => {
  assert.ok(loadErrorReason, 'writeErrors.ts has no loadErrorReason');
  assert.match(loadErrorReason({ message: 'TypeError: Failed to fetch' }), /couldn’t be reached/);
  assert.match(loadErrorReason({ code: '42501', message: 'permission denied' }), /can’t see/);
  assert.doesNotMatch(loadErrorReason({ code: '42501', message: 'permission denied' }), /change data/);
});

// ---------------------------------------------------------------------------
// Every screen that reads from the database
// ---------------------------------------------------------------------------

/** fetchX / findX functions a file imports from a service. */
const reads = (src: string): string[] =>
  [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*services\/[^']+'/g)]
    .flatMap((m) => m[1].split(','))
    .map((n) => n.trim())
    .filter((n) => /^(fetch|find)[A-Z]/.test(n));

const readers = screens.filter((f) => reads(read(f)).length > 0);
check('the readers are found at all', () => assert.ok(readers.length >= 8, `only ${readers.length} files found`));

for (const f of readers) {
  const src = read(f);
  check(`${f} shows an error with Retry`, () => {
    assert.match(src, /<(LoadError|ErrorBanner)\b[^>]*onRetry=/s, 'it reads from the database but has no <LoadError … onRetry>');
  });
  check(`${f} never turns a failed read into an empty one`, () => {
    const swallowed = src.match(/\b(?:fetch|find)[A-Z]\w*\([^;]*?\.catch\(\(\)\s*=>\s*(?:\{\s*\}|undefined|null|new Map\(\)|\[[^\]]*\](?: as const)?)\)/);
    assert.ok(!swallowed, `swallows a failure: ${swallowed?.[0].slice(0, 90)}`);
    const emptied = src.match(/catch \(\w+\) \{[^}]*\bset\w+\(\[\]\)/);
    assert.ok(!emptied, 'a catch block empties the list');
  });
}

// SIUE student counts are read once (SiueStudentsContext) and shown in several places.
for (const f of screens.filter((x) => /useSiueStudents\(\)/.test(read(x)))) {
  check(`${f} says when the SIUE student counts didn't load`, () => {
    assert.match(read(f), /<(LoadError|StudentsLoadError)\b/, 'it uses the counts but shows nothing when they failed');
  });
}

check('no import can run until the archived records have loaded', () => {
  const src = read('src/pages/ImportPage.tsx');
  // The combined file and the single-sheet file each have a button; both run save().
  const buttons = [...src.matchAll(/<Button\s+onClick=\{\(\) => void save\(\)\}\s+disabled=\{([\s\S]*?)\}\s*>/g)];
  assert.equal(buttons.length, 2, 'both import buttons are found');
  for (const [, disabled] of buttons) assert.match(disabled, /!archivedDirectory/, 'a button doesn\'t wait for the archived records');
  assert.match(src.slice(src.indexOf('const save = async')).slice(0, 160), /!archivedDirectory/, 'save itself doesn\'t refuse');
});

check('a file preview is only shown when its checks have loaded', () => {
  for (const f of ['ActivityImport', 'SiueStudentImport']) {
    assert.doesNotMatch(read(`src/components/imports/${f}.tsx`), /hashCheckError|archivedCheckError/, `${f} shows a preview without knowing about earlier uploads or archived schools`);
  }
});

console.log(`verify-load-errors: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
