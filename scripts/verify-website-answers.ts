/**
 * C03: answering "The website now says X — keep yours or use this?" changes only that
 * field's lock and pending value, never another field's. The answer goes to the database
 * as one call (db/043 resolve_website_update), which changes one field on a locked row.
 *
 * Runs the real service code against a pretend database in which a colleague's edit
 * arrives while the answer is being saved. The function's own rules are tested in db/043.
 *
 * Run:  npm run verify:website-answers
 */
import { strict as assert } from 'node:assert';

let passed = 0;
let failed = 0;
const check = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message.split('\n')[0]}`); }
};

interface Row { manual_fields: string[]; pending_scraped: Record<string, { value: unknown; seen_at: string; dismissed?: boolean }>; [column: string]: unknown }
const seen = '2026-12-01T00:00:00Z';
const fresh = (): Row => ({
  facility_key: 'IL:1', staff_id: 7, name: 'Pat Example', phone: 'old phone', address: 'old address', city: 'old city',
  school_worked_at: 'IL:1', email: 'pat@example.test', state_code: 'IL',
  manual_fields: ['phone', 'address'],
  pending_scraped: { phone: { value: 'web phone', seen_at: seen }, address: { value: 'web address', seen_at: seen } },
});

let row = fresh();
let calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
/** What a colleague saves once the answer has started: they lock City, and answer Address with "keep". */
const colleague = () => {
  row.city = 'their city';
  row.manual_fields = [...row.manual_fields, 'city'];
  row.pending_scraped = { ...row.pending_scraped, address: { ...row.pending_scraped.address, dismissed: true } };
};

const env = globalThis as unknown as { TEST_ENV: Record<string, string>; fetch: unknown };
env.TEST_ENV = { VITE_SUPABASE_URL: 'http://127.0.0.1:1', VITE_SUPABASE_ANON_KEY: 'test' };
env.fetch = async (url: string | URL, init: { method?: string; body?: string } = {}) => {
  const path = new URL(String(url)).pathname.replace('/rest/v1/', '');
  const body = init.body ? JSON.parse(init.body) as Record<string, unknown> : null;
  const method = init.method ?? 'GET';
  calls.push({ method, path, body });
  const answer = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
  if (method === 'GET') { const read = structuredClone(row); colleague(); return answer(read); }
  if (method === 'PATCH') { row = { ...row, ...body } as Row; return answer(row); }
  if (path === 'rpc/resolve_website_update' && body) {
    colleague();
    const column = String(body.p_column);
    const { [column]: entry, ...others } = row.pending_scraped;
    row = body.p_choice === 'use'
      ? { ...row, [column]: entry.value, pending_scraped: others, manual_fields: row.manual_fields.filter((c) => c !== column) }
      : { ...row, pending_scraped: { ...others, [column]: { ...entry, dismissed: true } } };
    return answer(row);
  }
  return new Response('{}', { status: 404 });
};

const main = async () => {
  const schools = await import('../src/services/schoolsService.ts');
  const contacts = await import('../src/services/contactsService.ts');
  const contact = { id: '7', schoolId: 'IL:1' } as Parameters<typeof contacts.resolveContactPending>[0];
  const answers = {
    school: (choice: 'use' | 'keep') => schools.resolveSchoolPending('IL:1', 'phone', choice, 'web phone'),
    contact: (choice: 'use' | 'keep') => contacts.resolveContactPending(contact, 'phone', choice, 'web phone'),
  };

  for (const [kind, resolve] of Object.entries(answers)) {
    for (const choice of ['use', 'keep'] as const) {
      await check(`${kind}, ${choice}: a lock a colleague adds meanwhile is kept`, async () => {
        row = fresh(); calls = [];
        await resolve(choice);
        assert.ok(row.manual_fields.includes('city'), `City's lock is gone: locks are now ${JSON.stringify(row.manual_fields)}`);
      });
      await check(`${kind}, ${choice}: a colleague's answer to another field is kept`, async () => {
        row = fresh(); calls = [];
        await resolve(choice);
        assert.equal(row.pending_scraped.address?.dismissed, true, 'their answer about Address was overwritten');
      });
      await check(`${kind}, ${choice}: one call that names the field, the answer and the value seen`, async () => {
        row = fresh(); calls = [];
        await resolve(choice);
        assert.equal(calls.length, 1, `sent ${calls.map((c) => `${c.method} ${c.path}`).join(', ')}`);
        assert.deepEqual(calls[0].body, {
          p_table: kind === 'school' ? 'schools' : 'staff', p_id: kind === 'school' ? 'IL:1' : '7',
          p_column: 'phone', p_choice: choice, p_expected: 'web phone',
        });
      });
    }
  }

  await check('the saved row is what the page shows next', async () => {
    row = fresh();
    const saved = await answers.school('use');
    assert.equal(saved.phone, 'web phone');
    assert.ok(!('phone' in (saved.pendingScraped ?? {})), 'the question is still there');
  });
  await check('a contact whose school was accepted is shown at the new school', async () => {
    row = fresh();
    row.pending_scraped = { ...row.pending_scraped, school_worked_at: { value: 'IL:2', seen_at: seen } };
    const saved = await contacts.resolveContactPending(contact, 'school_worked_at', 'use', 'IL:2');
    assert.equal(saved.schoolId, 'IL:2');
  });

  console.log(`verify:website-answers  ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
};
void main();
