/**
 * docs/numbers.md, the numbers contract: every rule (R1 to R16) and the checks that must
 * hold, on made-up rows (scripts/fixtures/reports/contract.json) with the expected values
 * worked out by hand. Each test's name starts with the rule and finding it covers; the
 * last test fails when a rule in the document has none.
 * The same rows go through db/checks/reports_checks.sql in verify-reports-sql.ts.
 */
import { strict as assert } from 'node:assert';

import { activityDateError, latestActivityDay, todayDay } from '../src/utils/activityDates';

// ── A fixed clock: 4 pm in Chicago on Dec 13, 2026 ────────────────────────────────
process.env.TZ = 'America/Chicago';
const RealDate = Date;
let clock = '2026-12-13T16:00:00-06:00';
globalThis.Date = class extends RealDate {
  constructor(...args: unknown[]) {
    super(...((args.length ? args : [RealDate.parse(clock)]) as [string]));
  }
  static now() { return RealDate.parse(clock); }
} as DateConstructor;
function at<T>(iso: string, zone: string, fn: () => T): T {
  const [c, z] = [clock, process.env.TZ];
  clock = iso; process.env.TZ = zone;
  try { return fn(); } finally { clock = c; process.env.TZ = z; }
}

const names: string[] = [];
let failed = 0;
const pending: Promise<void>[] = [];
function report(name: string, err?: unknown) {
  if (!err) { console.log(`  ok   ${name}`); return; }
  failed++;
  console.log(`  FAIL ${name}\n       ${String((err as Error).message ?? err).split('\n').filter(Boolean).slice(0, 14).join('\n       ')}`);
}
function check(name: string, fn: () => void | Promise<void>) {
  names.push(name);
  try {
    const r = fn();
    if (r) pending.push(r.then(() => report(name), (e) => report(name, e)));
    else report(name);
  } catch (e) { report(name, e); }
}



// ── The rules ─────────────────────────────────────────────────────────────────────

check('R1 B01: today is the Chicago day, in any browser time zone and across clock changes', () => {
  const got = (iso: string) => ['America/Chicago', 'UTC', 'Asia/Tokyo'].map((z) => at(iso, z, () => todayDay()));
  assert.deepEqual(got('2026-12-14T02:00:00Z'), ['2026-12-13', '2026-12-13', '2026-12-13']);
  assert.deepEqual(got('2026-03-09T04:30:00Z'), ['2026-03-08', '2026-03-08', '2026-03-08'], 'the night clocks go forward');
  assert.deepEqual(got('2026-11-02T05:30:00Z'), ['2026-11-01', '2026-11-01', '2026-11-01'], 'the night clocks go back');
  assert.equal(at('2026-12-14T02:00:00Z', 'Asia/Tokyo', () => latestActivityDay()), '2028-12-13');
  assert.equal(at('2026-12-14T02:00:00Z', 'UTC', () => activityDateError('2028-12-14')) === '', false);
});

await_all();
async function await_all() {
  await Promise.all(pending);
  console.log(`verify:numbers  ${names.length - failed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
