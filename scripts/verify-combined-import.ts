/**
 * School and contact uploads: what each file row will do (utils/directoryImport), and that
 * the upload is saved as one call whose results come back by row.
 *  - A02: a school already in the list is never changed.
 *  - A03: schools are matched by name, city and state, so same-named schools in different
 *    towns stay apart, and a contact moved by an upload is at the new school after a reload.
 *  - A04: results belong to their own rows, whatever order they come back in.
 * What the database does with the call is tested in db/042.
 *
 * Run:  npm run verify:combined-import
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { planDirectoryImport, summarizeDirectoryImport, type Directory, type FileContact, type FileSchool } from '../src/utils/directoryImport.ts';

let passed = 0;
let failed = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

const live: Directory = {
  schools: [
    { id: 'ALTON', name: 'Lincoln High', city: 'Alton', state: 'IL' },
    { id: 'BETA', name: 'Beta High', city: 'Granite City', state: 'IL' },
    { id: 'TWIN1', name: 'Twin High', city: 'Alton', state: 'IL' },
    { id: 'TWIN2', name: 'Twin High', city: 'Troy', state: 'IL' },
  ],
  contacts: [
    { id: '1', name: 'Pat Example', email: 'Pat@x.test', schoolId: 'ALTON' },
    { id: '2', name: 'Sam NoMail', email: '', schoolId: 'BETA' },
    { id: '3', name: 'Two Same', email: '', schoolId: 'BETA' },
    { id: '4', name: 'Two Same', email: '', schoolId: 'BETA' },
  ],
};
const archived: Directory = {
  schools: [{ id: 'OLD', name: 'Closed High', city: 'Alton', state: 'IL' }],
  contacts: [{ id: '9', name: 'Gone Person', email: 'gone@x.test', schoolId: 'BETA' }],
};
const school = (name: string, city = '', state = 'IL', more: Partial<FileSchool> = {}): FileSchool => ({ name, city, state, county: 'Madison', ...more });
const contact = (firstName: string, lastName: string, email: string, schoolName = '', more: Partial<FileContact> = {}): FileContact => ({ firstName, lastName, email, schoolName, ...more });
const label = (kind: string, i: number) => `${kind} ${i + 2}`;
const plan = (schools: FileSchool[], contacts: FileContact[] = [], more: Partial<Parameters<typeof planDirectoryImport>[0]> = {}) =>
  planDirectoryImport({ schools, contacts, live, archived, decisions: {}, oneSheet: false, label, ...more });
const statuses = (rows: { status: string }[]) => rows.map((r) => r.status).join();

const main = async () => {
  await check('A02: an existing school is kept as is; only new schools are sent', () => {
    const p = plan([school('beta high', 'GRANITE CITY', 'il', { address: 'changed' }), school('Gamma High', 'Alton')]);
    assert.equal(statuses(p.schoolRows), 'existing,new');
    assert.deepEqual(p.schools.map((s) => s.name), ['Gamma High']);
  });
  await check('A03: a same-named school in another town is a new school', () => {
    const p = plan([school('Lincoln High', 'Springfield')]);
    assert.equal(statuses(p.schoolRows), 'new');
  });
  await check('A03: the same name in another state is a new school', () => {
    assert.equal(statuses(plan([school('Lincoln High', 'Alton', 'MO')]).schoolRows), 'new');
  });
  await check('A03: two new same-named schools in different towns are both added, and contacts go to the right one', () => {
    const p = plan([school('Union High', 'Troy'), school('Union High', 'Alton')], [contact('Ann', 'Lee', 'ann@x.test', 'Union High', { schoolCity: 'Alton', schoolState: 'IL' })]);
    assert.equal(statuses(p.schoolRows), 'new,new');
    assert.equal(p.contacts[0].school_key, 's1');
  });
  await check('A03: a contact whose school name fits two schools is refused, with the towns named', () => {
    const p = plan([], [contact('Ann', 'Lee', 'ann@x.test', 'Twin High')]);
    assert.equal(p.contactRows[0].status, 'problem');
    assert.match(p.contactRows[0].note ?? '', /Alton, IL; Troy, IL/);
    assert.equal(plan([], [contact('Ann', 'Lee', 'ann@x.test', 'Twin High', { schoolCity: 'troy' })]).contacts[0].school_id, 'TWIN2');
  });
  await check('the same new school twice in a file is added once', () => {
    const p = plan([school('Gamma High', 'Alton'), school('GAMMA  HIGH ', 'alton')]);
    assert.equal(p.schools.length, 1);
    assert.equal(statuses(p.schoolRows), 'new,existing');
  });
  await check('a contact is matched by email, in any case', () => {
    assert.equal(statuses(plan([], [contact('Pat', 'Renamed', 'pat@X.test', 'Beta High')]).contactRows), 'update');
  });
  await check('a contact with no email is matched by name and school, else new; never refused for that', () => {
    const p = plan([], [contact('sam', 'nomail', '', 'Beta High'), contact('Sam', 'NoMail', '', 'Lincoln High')]);
    assert.equal(statuses(p.contactRows), 'update,new');
    assert.equal(p.contacts.length, 2);
  });
  await check('no email: two of that name at the school, or no school, is reported and not sent', () => {
    const p = plan([], [contact('Two', 'Same', '', 'Beta High'), contact('Sam', 'NoMail', '')]);
    assert.equal(statuses(p.contactRows), 'problem,problem');
    assert.match(p.contactRows[0].note ?? '', /2 contacts at that school/);
    assert.equal(p.contacts.length, 0);
  });
  await check('archived records are left out unless the person chooses Restore', () => {
    const rows = [[school('Closed High', 'Alton')], [contact('Gone', 'Person', 'gone@x.test', 'Beta High'), contact('New', 'Teacher', 'new@x.test', 'Closed High')]] as const;
    const skip = plan([...rows[0]], [...rows[1]]);
    assert.equal(statuses(skip.schoolRows) + '/' + statuses(skip.contactRows), 'skip/skip,skip');
    assert.equal(skip.schools.length + skip.contacts.length + skip.restoreSchools.length + skip.restoreContacts.length, 0);
    assert.equal(skip.archived.length, 2);
    const restore = plan([...rows[0]], [...rows[1]], { decisions: { 'school:OLD': 'restore', 'contact:9': 'restore' } });
    assert.deepEqual([restore.restoreSchools, restore.restoreContacts], [['OLD'], [9]]);
    assert.equal(restore.contacts[1].school_id, 'OLD');
  });
  await check('one sheet: a missing county, last name or unknown school refuses the row', () => {
    const p = plan([school('Gamma High', 'Alton', 'IL', { county: '' })], [contact('Ann', '', 'a@x.test'), contact('Ann', 'Lee', 'a@x.test', 'Nowhere High')], { oneSheet: true });
    assert.equal(statuses(p.schoolRows) + '/' + statuses(p.contactRows), 'problem/problem,problem');
  });

  await check('A04: each result belongs to its own row, whatever order the database answers in', () => {
    const p = plan([], [contact('Slow', 'New', 'slow@x.test', 'Beta High'), contact('Pat', 'Example', 'pat@x.test', 'Beta High'), contact('Bad', 'Row', 'bad@x.test', 'Beta High')]);
    const s = summarizeDirectoryImport(p, {
      importId: 'i', schools: {},
      contacts: { c2: { outcome: 'failed', error: 'too long' }, c1: { outcome: 'updated', id: 1 }, c0: { outcome: 'created', id: 50 } },
    }, label);
    assert.deepEqual([s.contactsCreated, s.contactsUpdated], [1, 1]);
    assert.deepEqual(s.problems, [{ label: 'contact 4', reason: 'too long' }]);
  });

  const env = globalThis as unknown as { TEST_ENV: Record<string, string>; fetch: unknown };
  env.TEST_ENV = { VITE_SUPABASE_URL: 'http://127.0.0.1:1', VITE_SUPABASE_ANON_KEY: 'test' };
  const calls: { path: string; method: string; body: Record<string, unknown> }[] = [];
  env.fetch = async (url: string | URL, init: { method?: string; body?: string } = {}) => {
    calls.push({ path: new URL(String(url)).pathname, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : {} });
    return new Response(JSON.stringify({ import_id: 'imp', schools: {}, contacts: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  await check('the whole upload is one call, with every row under its key and the restores in it', async () => {
    const { saveDirectoryImport } = await import('../src/services/directoryImportsService.ts');
    const p = plan([school('Gamma High', 'Alton')], [contact('Ann', 'Lee', 'ann@x.test', 'Gamma High')], { decisions: {} });
    const saved = await saveDirectoryImport({ kind: 'schools_and_contacts', name: 'f.xlsx', hash: 'h', rowCount: 2 }, p);
    assert.equal(saved.importId, 'imp');
    assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ['POST /rest/v1/rpc/import_directory']);
    assert.equal((calls[0].body.p_schools as { key: string }[])[0].key, 's0');
    assert.equal((calls[0].body.p_contacts as { school_key: string }[])[0].school_key, 's0');
  });

  await check('the preview says existing schools are not changed, and a dropped connection isn’t called “nothing was saved”', () => {
    const page = readFileSync('src/pages/ImportPage.tsx', 'utf8');
    assert.match(page, /Updating existing schools from a combined file is turned off for now/);
    assert.match(page, /may or may not have been saved/);
  });

  console.log(`verify:combined-import  ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
};
void main();
