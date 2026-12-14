/**
 * C05: after a role change, an open tab follows without a reload: restricted data
 * (visitors' names, SIUE counts, role tables, other people's problem reports) goes on a
 * demotion and comes back on a promotion. The role is read again every 15 seconds and
 * when the tab regains focus.
 *
 * The reading and timing are run here, for every change in both directions. Whether each
 * screen drops what it had is checked in the source: the parts holding restricted data
 * must be their own component, mounted only for those who may see it, so it is thrown
 * away with them.
 *
 * Run:  npm run verify:role-changes
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { createRoleReader, ROLE_CHECK_MS, startRoleChecks, type RoleAnswer } from '../src/utils/roleWatch.ts';
import type { Role } from '../src/services/rolesService.ts';

let passed = 0;
let failed = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message.split('\n')[0]}`); }
};
const read = (f: string) => readFileSync(f, 'utf8');
const settle = () => new Promise((r) => setImmediate(r));
console.error = ((log) => (...a: unknown[]) => { if (!String(a[0]).startsWith('fetchMyRole')) log(...a); })(console.error);

/** A database whose role can change, and what the app was told. */
function tab(first: Role) {
  const db = { role: first as Role | Error };
  const seen: RoleAnswer[] = [];
  const reader = createRoleReader(
    async () => { if (db.role instanceof Error) throw db.role; return db.role; },
    (err) => (err as { code?: string }).code === 'PGRST202',
    (a) => seen.push(a)
  );
  return { db, seen, reader, now: () => seen.at(-1)?.role };
}

const main = async () => {
  const roles: Role[] = ['admin', 'editor', 'viewer'];
  for (const from of roles) for (const to of roles) if (from !== to) {
    await check(`${from} → ${to} reaches an open tab`, async () => {
      const t = tab(from);
      await t.reader();
      assert.equal(t.now(), from);
      t.db.role = to;
      await t.reader();
      assert.equal(t.now(), to);
    });
  }

  await check('an old answer that arrives late never undoes a newer one', async () => {
    const answers: ((r: Role) => void)[] = [];
    const seen: Role[] = [];
    const reader = createRoleReader(() => new Promise<Role>((r) => answers.push(r)), () => false, (a) => seen.push(a.role));
    const slow = reader();
    const quick = reader();
    answers[1]('viewer');
    await quick;
    answers[0]('admin');
    await slow;
    assert.deepEqual(seen, ['viewer']);
  });

  await check('a failed check keeps the role already known', async () => {
    const t = tab('editor');
    await t.reader();
    t.db.role = new Error('Failed to fetch');
    await t.reader();
    assert.equal(t.now(), 'editor');
    t.db.role = 'viewer';
    await t.reader();
    assert.equal(t.now(), 'viewer');
  });

  await check('a first read that fails counts as a viewer, and the next check puts it right', async () => {
    const t = tab('admin');
    t.db.role = new Error('Failed to fetch');
    await t.reader();
    assert.deepEqual(t.seen.at(-1), { role: 'viewer', enabled: true });
    t.db.role = 'admin';
    await t.reader();
    assert.equal(t.now(), 'admin');
  });

  await check('a database without roles (before 023) lets everyone edit, as before', async () => {
    const t = tab('viewer');
    t.db.role = Object.assign(new Error('no app_role'), { code: 'PGRST202' });
    await t.reader();
    assert.deepEqual(t.seen.at(-1), { role: 'editor', enabled: false });
  });

  await check('checks run every 15 seconds, on focus and when the tab is shown again, until stopped', async () => {
    assert.equal(ROLE_CHECK_MS, 15_000);
    mock.timers.enable({ apis: ['setInterval'] });
    try {
      const win = new EventTarget();
      const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
      let n = 0;
      const stop = startRoleChecks(() => { n++; }, win, doc);
      mock.timers.tick(14_999);
      assert.equal(n, 0, 'too early');
      mock.timers.tick(1);
      assert.equal(n, 1, 'not at 15 seconds');
      mock.timers.tick(30_000);
      assert.equal(n, 3, 'not every 15 seconds');
      win.dispatchEvent(new Event('focus'));
      assert.equal(n, 4, 'not on focus');
      doc.visibilityState = 'hidden';
      doc.dispatchEvent(new Event('visibilitychange'));
      assert.equal(n, 4, 'checked while being hidden');
      doc.visibilityState = 'visible';
      doc.dispatchEvent(new Event('visibilitychange'));
      assert.equal(n, 5, 'not when shown again');
      stop();
      mock.timers.tick(60_000);
      win.dispatchEvent(new Event('focus'));
      doc.dispatchEvent(new Event('visibilitychange'));
      assert.equal(n, 5, 'still checking after stop');
    } finally {
      mock.timers.reset();
    }
    await settle();
  });

  await check('RoleContext uses both', () => {
    const src = read('src/context/RoleContext.tsx');
    assert.match(src, /createRoleReader\(/);
    assert.match(src, /startRoleChecks\(/);
  });

  // Each holds restricted data in its state: mounted only for those who may see it.
  const holders: [file: string, component: string, gate: RegExp][] = [
    ['src/components/activities/ActivityDetails.tsx', 'VisitorNames', /\bcanEdit && [^\n]*<VisitorNames\b/],
    ['src/components/siueStudents/StudentReportSections.tsx', 'VisibleSections', /visible \? <VisibleSections\b/],
    ['src/pages/TeamPage.tsx', 'TeamTables', /isAdmin \? <TeamTables\b|if \(!isAdmin\)[\s\S]*?return <TeamTables\b/],
  ];
  for (const [file, component, gate] of holders) {
    await check(`${component} (${file}) exists only while its data may be seen`, () => {
      const src = read(file);
      assert.match(src, new RegExp(`function ${component}\\(`));
      assert.match(src, gate);
    });
  }
  await check('visitors’ names are kept nowhere else in the activity panel', () => {
    const src = read('src/components/activities/ActivityDetails.tsx');
    const outside = src.replace(/function VisitorNames\([\s\S]*?\n\}\n/, '');
    assert.doesNotMatch(outside, /fetchVisitorNames\(/);
  });
  await check('an SIUE list opened on Reports is kept by the SIUE sections, not by the page', () => {
    const src = read('src/components/siueStudents/StudentReportSections.tsx');
    assert.doesNotMatch(src, /\bopen\b[^\n]*= m\b|m\.open/);
    assert.match(src, /<ListModal\b/);
  });
  await check('the problem reports start again when admin comes or goes', () => {
    const src = read('src/pages/BugReportsPage.tsx');
    assert.match(src, /<ReportList key=\{/);
    assert.doesNotMatch(src, /fetchIsAdmin/);
  });
  await check('an SIUE list handed from Priorities to Generate Lists stops with the role', () => {
    assert.match(read('src/pages/PrioritiesPage.tsx'), /editorsOnly/);
    assert.match(read('src/pages/GenerateListsPage.tsx'), /!\w+\.editorsOnly \|\| canEdit/);
  });

  console.log(`verify:role-changes  ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
};
void main();
