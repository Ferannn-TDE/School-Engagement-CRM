/**
 * An event's schools have one rule (utils/events eventSchoolIds): the host school
 * (events.schools_involved) plus the live event_schools rows (db/031), each once, and
 * none for an archived event. This checks the rule, and that nothing in src/ counts or
 * lists an event's schools another way: only the files below may read
 * .participatingSchools or .hostSchoolId.
 *
 * Run:  npm run verify:event-schools
 */
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { eventSchoolIds, schoolsAtEvent } from '../src/utils/events.ts';
import { listedEvents, schoolLinkChanges, withHiddenSchools } from '../src/utils/listed.ts';
import { priorityLists } from '../src/utils/priorities.ts';
import { eventStates } from '../src/utils/region.ts';
import type { Event } from '../src/types/index.ts';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const ev = (over: Partial<Event> & { archived?: boolean }): Event & { archived?: boolean } => ({
  id: 'e_1', name: 'Test', date: '2027-01-10T09:00:00', location: '', participatingSchools: [], createdAt: '', updatedAt: '', ...over,
});

check('host plus participants, each once', () => {
  assert.deepEqual(eventSchoolIds(ev({ hostSchoolId: 'H', participatingSchools: ['A', 'B'] })), ['H', 'A', 'B']);
  assert.deepEqual(eventSchoolIds(ev({ hostSchoolId: 'A', participatingSchools: ['A', 'B', 'B'] })), ['A', 'B'], 'host also listed: counted once');
  assert.deepEqual(eventSchoolIds(ev({ participatingSchools: ['A'] })), ['A'], 'no host');
  assert.deepEqual(eventSchoolIds(ev({ hostSchoolId: 'H' })), ['H'], 'host only (a scraped event)');
  assert.deepEqual(eventSchoolIds(ev({})), []);
});

check('an archived event has no schools', () => {
  assert.deepEqual(eventSchoolIds(ev({ archived: true, hostSchoolId: 'H', participatingSchools: ['A'] })), []);
});

check('schoolsAtEvent adds imported attendance without counting anyone twice', () => {
  const e = ev({ hostSchoolId: 'H', participatingSchools: ['A'] });
  assert.deepEqual(schoolsAtEvent(e, new Map([['e_1', new Set(['A', 'C'])]])), ['H', 'A', 'C']);
  assert.deepEqual(schoolsAtEvent(e, new Map()), ['H', 'A']);
});

check('Priorities "on an upcoming event" and the region filter see the host school too', () => {
  const e = ev({ hostSchoolId: 'H', participatingSchools: ['A'], date: '2099-01-10T09:00:00' });
  const school = (id: string, state: string) => ({ id, name: id, state, county: 'X', isActive: true } as never);
  const lists = priorityLists([school('H', 'IL'), school('A', 'MO')], [], [], [e], '2026-11-19');
  const onEvent = JSON.stringify(lists);
  assert.match(onEvent, /"H"/);
  assert.match(onEvent, /"A"/);
  assert.deepEqual([...eventStates(e, new Map([['H', 'IL'], ['A', 'MO']]))].sort(), ['IL', 'MO']);
});

// --- Nothing else reads an event's schools directly -------------------------
const ALLOWED = new Set([
  'src/types/index.ts',                  // the Event type
  'src/utils/events.ts',                 // the rule itself
  'src/utils/listed.ts',                 // takes archived schools off events as they load
  'src/services/eventsService.ts',       // reads and saves the two sources
  'src/components/events/EventForm.tsx', // edits the participants; shows the host read-only
  'src/components/events/EventDetails.tsx', // labels the host apart from the participants
  'src/context/AppContext.tsx',          // passes the host to updateEvent so it's never saved as a participant
]);
// npm runs scripts from the project folder.
const root = process.cwd();
const files: string[] = [];
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(f)) files.push(p);
  }
};
walk(join(root, 'src'));

check('only the allowed files read .participatingSchools or .hostSchoolId', () => {
  const offenders: string[] = [];
  for (const f of files) {
    const rel = relative(root, f).split('\\').join('/');
    if (ALLOWED.has(rel)) continue;
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/\.(participatingSchools|hostSchoolId)\b/.test(line)) offenders.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, [], `use eventSchoolIds (utils/events) instead:\n  ${offenders.join('\n  ')}`);
});

// --- Archived schools stay on their events, hidden --------------------------
check('editing the participants leaves an archived school on the event, and it reappears when restored', () => {
  const stored = ev({ hostSchoolId: 'OLDHOST', participatingSchools: ['A', 'GONE', 'B'] });
  const open = [{ id: 'A' }, { id: 'B' }, { id: 'C' }]; // GONE and OLDHOST are archived
  const [shown] = listedEvents([stored], open);
  assert.deepEqual(eventSchoolIds(shown), ['A', 'B'], 'hidden while archived');

  // Take A off, add C. Only those two links are written; GONE is in neither.
  const edited = { ...shown, participatingSchools: ['B', 'C'] };
  const links = schoolLinkChanges(shown.participatingSchools, edited.participatingSchools, stored.hostSchoolId);
  assert.deepEqual(links, [{ school_id: 'C', archived: false }, { school_id: 'A', archived: true }]);

  const kept = withHiddenSchools(edited, stored, open);
  assert.deepEqual(eventSchoolIds(listedEvents([kept], open)[0]), ['B', 'C'], 'still hidden');
  assert.deepEqual(eventSchoolIds(listedEvents([kept], [...open, { id: 'GONE' }, { id: 'OLDHOST' }])[0]), ['OLDHOST', 'B', 'C', 'GONE'], 'back when restored');
});

check('an edit that leaves the participants alone writes no links; the host is never one', () => {
  assert.deepEqual(schoolLinkChanges(['A', 'B'], ['B', 'A'], undefined), []);
  assert.deepEqual(schoolLinkChanges([], ['H', 'A', 'A'], 'H'), [{ school_id: 'A', archived: false }]);
});

check('an edit saves only the links that changed, in one write', () => {
  const svc = readFileSync('src/services/eventsService.ts', 'utf8');
  const update = svc.slice(svc.indexOf('export async function updateEvent'), svc.indexOf('export async function archiveEvent'));
  // set_event_schools archives every link it isn't given, hidden ones included.
  assert.doesNotMatch(update, /saveListedSchools|set_event_schools/);
  assert.match(update, /saveSchoolLinks/);
  assert.match(svc, /from\('event_schools'\)\s*\.upsert\([\s\S]*?onConflict: 'event_id,school_id'/);
});

check('nothing deletes event_schools rows: not the app, a migration or the scraper', () => {
  const deletes = /\b(delete\s+from|truncate(\s+table)?|drop\s+table(\s+if\s+exists)?)\s+(only\s+)?(public\.)?"?event_schools/i;
  const bad: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/from\('event_schools'\)[\s\S]{0,200}?;/g)) if (/\.delete\(/.test(m[0])) bad.push(relative(root, f));
  }
  for (const f of readdirSync(join(root, 'db')).filter((x) => x.endsWith('.sql'))) {
    // Commented-out tests try a delete on purpose, to show it is refused.
    const live = readFileSync(join(root, 'db', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
    if (deletes.test(live)) bad.push(`db/${f}`);
  }
  const python = (dir: string): string[] => readdirSync(dir).filter((x) => !x.startsWith('.') && x !== '__pycache__').flatMap((x) => {
    const p = join(dir, x);
    return statSync(p).isDirectory() ? python(p) : p.endsWith('.py') ? [p] : [];
  });
  for (const f of python(join(root, 'Scraper'))) if (/event_schools/.test(readFileSync(f, 'utf8'))) bad.push(relative(root, f));
  assert.deepEqual(bad, []);

  const table = readFileSync('db/031_event_schools.sql', 'utf8');
  const create = table.slice(table.indexOf('create table public.event_schools'), table.indexOf('create index event_schools_school_id'));
  assert.doesNotMatch(create, /on delete/i, 'removing an event or school can\'t take its links with it');
  assert.match(table, /create policy "deny delete" on public\.event_schools\s+as restrictive for delete/);
  assert.match(table, /revoke all on public\.event_schools from public, anon, authenticated;\s*grant select, insert, update on public\.event_schools to authenticated;/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
