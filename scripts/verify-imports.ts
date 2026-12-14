/**
 * Imports (db/038–042): editing, undoing, linking and looking at them.
 *  - E1: an edit sends only what changed, says how many separate edits it overwrites, and
 *    moves the import's activities between semesters on Reports.
 *  - Undo is offered for edits only, never for a correction made by the database owner.
 *  - A12: rows added from an old file are certain, or wait for a person.
 *  - L1/L2: suggestions are the same day first, then within 3 days; a linked list's
 *    attendance, visitors and follow-ups show in Event impact.
 *  - A03: a contact with two live school links is shown at the school their record names.
 *  - C06: a visitor's name is removed through the database's function, which logs it.
 * The database's own rules are tested in the migrations.
 *
 * Run:  npm run verify:imports
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { ActivityRecord, Event, School } from '../src/types';
import { canUndo, describeChange, importEdit, overwrittenCount, type ImportChange, type ImportDetails } from '../src/utils/importChanges.ts';
import { suggestEvents } from '../src/utils/unlinkedLists.ts';
import { reviewAttachRows } from '../src/utils/attachRows.ts';
import { matchRows, type MatchSchool } from '../src/utils/activityImportMatch.ts';
import { activitySummary, eventImpact, resolveRange } from '../src/utils/reports.ts';

let passed = 0;
let failed = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const details = (over: Partial<ImportDetails> = {}): ImportDetails => ({ activityDate: '2026-10-02', activityType: 'event_participation', activityTypeOther: '', description: 'Fair', eventId: '', ...over });
const school = (id: string, over: Partial<School> = {}) => ({ id, name: `School ${id}`, city: 'Alton', state: 'IL', county: 'Madison', isActive: true, ...over }) as School;
const activity = (id: string, over: Partial<ActivityRecord> = {}): ActivityRecord => ({ id, schoolId: 'A', activityType: 'event_participation', date: '2026-10-02T12:00:00', description: 'Fair', importBatchId: 'b1', attendeeCount: 3, ...over });
const event = (id: string, name: string, date: string, over: Partial<Event> = {}) => ({ id, name, date: `${date}T12:00:00`, participatingSchools: [], location: '', ...over }) as unknown as Event;
const change = (id: string, action: ImportChange['action'], over: Partial<ImportChange> = {}): ImportChange => ({ id, action, oldValues: {}, newValues: {}, at: '2026-12-14T15:00:00Z', by: 'ed@example.test', ...over });

const main = async () => {
  await check('E1: an edit sends only the fields that changed', () => {
    assert.deepEqual(importEdit(details(), details()), {});
    assert.deepEqual(importEdit(details(), details({ activityDate: '2026-03-01', eventId: 'e_12' })), { activity_date: '2026-03-01', event_id: 12 });
    assert.deepEqual(importEdit(details({ eventId: 'e_12' }), details()), { event_id: null });
    assert.deepEqual(importEdit(details(), details({ activityType: 'other', activityTypeOther: ' Panel ' })), { activity_type: 'other', activity_type_other: 'Panel' });
  });
  await check('E1: the screen counts the separately edited activities an edit overwrites, in the changed fields only', () => {
    const rows = [activity('1'), activity('2', { date: '2026-10-05T12:00:00' }), activity('3', { description: 'Own words' }), { ...activity('4', { date: '2026-01-01T12:00:00' }), archived: true }];
    assert.equal(overwrittenCount(rows, details(), { activity_date: '2026-03-01' }), 1);
    assert.equal(overwrittenCount(rows, details(), { description: 'New' }), 1);
    assert.equal(overwrittenCount(rows, details(), { activity_type: 'visit' }), 0);
  });
  await check('E1: editing an import’s date moves its activities between semesters on Reports', () => {
    const schools = [school('A'), school('B')];
    const fall = resolveRange('semester', '2026-12-14');
    const spring = { start: '2026-01-12', end: '2026-05-09' };
    const imported = [activity('1'), activity('2', { schoolId: 'B' })];
    const total = (rows: ActivityRecord[], range: { start: string; end: string }) => activitySummary(rows, schools, range).ids.length;
    assert.deepEqual([total(imported, fall), total(imported, spring)], [2, 0]);
    // What change_import_batch does: the one new date on the import and every activity (db/040 TEST).
    const edit = importEdit(details(), details({ activityDate: '2026-03-05' }));
    const moved = imported.map((a) => ({ ...a, date: `${edit.activity_date}T12:00:00` }));
    assert.deepEqual([total(moved, fall), total(moved, spring)], [0, 2]);
  });

  await check('Undo is offered once per edit, never for other entries or a rolled-back import', () => {
    const log = [change('3', 'undone', { undoes: '1' }), change('2', 'changed'), change('1', 'changed'), change('0', 'created')];
    assert.deepEqual(log.filter((c) => canUndo(c, log, false)).map((c) => c.id), ['2']);
    assert.equal(canUndo(log[1], log, true), false);
  });
  await check('D1: a correction by the database owner is shown in words and has no Undo', () => {
    const fix = change('9', 'corrected', { by: 'owner', oldValues: { activity_date: '0022-08-15' }, newValues: { activity_date: '2022-08-15' } });
    assert.equal(canUndo(fix, [fix], false), false);
    const said = describeChange(fix, { event: () => undefined, school: () => undefined });
    assert.equal(said.title, 'Corrected by the database owner');
    assert.deepEqual(said.lines, [{ field: 'Date', from: '0022-08-15', to: 'Aug 15, 2022' }]);
  });
  await check('the log names events and schools, old and new', () => {
    const names = { event: (id: string) => (id === 'e_5' ? 'Engineering Day' : undefined), school: (id: string) => ({ A: 'Alpha High', B: 'Beta High' })[id] };
    assert.deepEqual(describeChange(change('1', 'changed', { oldValues: { event_id: null, created_event_id: null }, newValues: { event_id: 5, created_event_id: 5 } }), names).lines, [{ field: 'Event', from: 'No event', to: 'Engineering Day' }]);
    assert.deepEqual(describeChange(change('2', 'row_changed', { oldValues: { school_id: 'A', visitors: null }, newValues: { school_id: 'B', visitors: 4 } }), names).lines.map((l) => `${l.from}>${l.to}`), ['Alpha High>Beta High', 'blank (1)>4']);
  });

  const schools: MatchSchool[] = [
    { id: 'A', name: 'Alton High School', city: 'Alton', state: 'IL' },
    { id: 'E', name: 'Edwardsville High School', city: 'Edwardsville', state: 'IL' },
    { id: 'W', name: 'Edwardsville Wesley High School', city: 'Edwardsville', state: 'IL' },
  ];
  const review = (rows: { name: string; city?: string; state?: string }[], own: string[]) =>
    reviewAttachRows(matchRows(rows.map((r, i) => ({ row: i + 2, name: r.name, city: r.city ?? '', state: r.state ?? 'IL' })), schools), new Set(own));
  await check('A12: only an exact match to one of the import’s schools is certain', () => {
    const [exact, loose, other] = review([{ name: 'Alton High School', city: 'Alton' }, { name: 'Alton Senior High School', city: 'Alton' }, { name: 'Edwardsville High School', city: 'Edwardsville' }], ['A', 'W']);
    assert.equal(exact.certain, 'A');
    assert.deepEqual(loose.options.map((s) => s.id), ['A'], 'a near match is offered');
    assert.equal(loose.certain, null, 'but waits for a person');
    assert.equal(other.certain, null, 'the best match isn’t in this import, so its close neighbour is never picked');
    assert.ok(!other.options.some((s) => s.id === 'E'), 'and a school outside the import isn’t offered');
  });

  const events = [
    event('e_1', 'Three after', '2026-10-05'), event('e_2', 'Same day', '2026-10-02'), event('e_3', 'One before', '2026-10-01'),
    event('e_4', 'Four after', '2026-10-06'), event('e_5', 'SAT', '2026-10-02', { category: 'school_testing_date' }),
  ];
  await check('L2: suggestions are the same day first, then within 3 days, and never a testing date', () => {
    assert.deepEqual(suggestEvents('2026-10-02', events).map((s) => [s.event.name, s.daysAway]), [['Same day', 0], ['One before', -1], ['Three after', 3]]);
  });
  await check('L2: linking a list makes its attendance, visitors and follow-ups appear in Event impact', () => {
    const listed = [school('A'), school('B')];
    const range = { start: '2026-08-01', end: '2026-12-31' };
    const rows = [activity('1', { attendeeCount: 3 }), activity('2', { schoolId: 'B', attendeeCount: 4 }), activity('3', { importBatchId: undefined, activityType: 'call', date: '2026-10-10T12:00:00', attendeeCount: undefined })];
    assert.deepEqual(eventImpact(events, rows, listed, range, '2026-12-14'), [], 'nothing before it is linked');
    const edit = importEdit(details(), details({ eventId: 'e_2' }));
    const linked = rows.map((a) => (a.importBatchId ? { ...a, eventId: `e_${edit.event_id}` } : a));
    const [impact] = eventImpact(events, linked, listed, range, '2026-12-14');
    assert.ok(impact, 'the event is listed');
    const text = JSON.stringify(impact);
    assert.match(text, /"visitors":7/, text);
    assert.deepEqual(impact.followedIds, ['A']);
  });

  // The real services, against a pretend database.
  const env = globalThis as unknown as { TEST_ENV: Record<string, string>; fetch: unknown };
  env.TEST_ENV = { VITE_SUPABASE_URL: 'http://127.0.0.1:1', VITE_SUPABASE_ANON_KEY: 'test' };
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  let links = [{ school_id: 'A', staff_id: 1 }, { school_id: 'Z', staff_id: 1 }];
  let worksAt: string | null = 'A';
  env.fetch = async (url: string | URL, init: { method?: string; body?: string } = {}) => {
    const u = new URL(String(url));
    const path = u.pathname.replace('/rest/v1/', '');
    const answer = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    if (init.method && init.method !== 'GET') { calls.push({ path: `${init.method} ${path}`, body: JSON.parse(init.body ?? '{}') }); return answer(null); }
    if (path === 'staff') return answer([{ staff_id: 1, name: 'Pat Moved', email: 'pat@x.test', school_worked_at: worksAt, is_active: true }]);
    if (path === 'contacts') return answer(links);
    return answer([]);
  };
  const imports = await import('../src/services/importBatchesService.ts');
  const { fetchContacts } = await import('../src/services/contactsService.ts');
  await check('C06: Remove name goes through the function that logs it', async () => {
    await imports.removeVisitorName('7');
    assert.deepEqual(calls.pop(), { path: 'POST rpc/remove_visitor_name', body: { p_row_id: 7 } });
  });
  await check('E1: an edit carries the import’s stored time exactly, so a change made meanwhile is never overwritten', async () => {
    await imports.changeImportBatch({ id: 'b1', updatedAt: '2026-12-14T15:00:00.123456+00:00' }, { activity_date: '2026-03-01' });
    assert.deepEqual(calls.pop()?.body, { p_batch_id: 'b1', p_changes: { activity_date: '2026-03-01' }, p_expected: '2026-12-14T15:00:00.123456+00:00' });
  });
  await check('A06, A13: the new event, the import and the import it replaces are one call', async () => {
    await imports.createImportBatch({ fileName: 'f', fileHash: 'h', rowCount: 1, activityType: 'visit', activityDate: '2026-10-02', description: '', newEventName: 'Panel', replaces: 'old', activities: [{ schoolId: 'A', attendeeCount: 1, rows: [2] }], rows: [] });
    assert.equal(calls.length, 1);
    const { body } = calls.pop() as { body: Record<string, unknown> };
    assert.deepEqual([body.p_new_event_name, body.p_replaces, body.p_event_id], ['Panel', 'old', null]);
  });
  await check('A03: with two live links, the one the contact’s own record names is shown', async () => {
    assert.equal((await fetchContacts())[0].schoolId, 'A');
    links = [...links].reverse();
    assert.equal((await fetchContacts())[0].schoolId, 'A', 'in either order');
    worksAt = 'elsewhere'; links = [{ school_id: 'A', staff_id: 1 }, { school_id: 'Z', staff_id: 1 }];
    assert.equal((await fetchContacts())[0].schoolId, 'Z', 'no link agrees: the last one, as before');
  });

  await check('A13: the same file can’t be waved through as “a different visit”', () => {
    const page = readFileSync('src/components/imports/ActivityImport.tsx', 'utf8');
    assert.doesNotMatch(page, /different visit/);
    assert.match(page, /This file is already imported/);
  });
  await check('names never reach the import list, its summary or the change log', () => {
    for (const f of ['pages/ImportsPage.tsx', 'pages/ImportDetailPage.tsx', 'utils/importText.ts', 'utils/importChanges.ts', 'pages/UnlinkedListsPage.tsx']) {
      assert.doesNotMatch(readFileSync(`src/${f}`, 'utf8'), /visitorName|visitor_name/, f);
    }
  });

  console.log(`verify:imports  ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
};
void main();
