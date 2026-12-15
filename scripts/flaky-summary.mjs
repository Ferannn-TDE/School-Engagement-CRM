/**
 * Prints a short summary of browser checks that failed first and passed on their one
 * retry ("flaky"), and of any that failed outright, from Playwright's JSON report.
 *
 * Run:  node scripts/flaky-summary.mjs [report.json]
 * (CI runs it after the browser checks; the report is written when CI is set.)
 *
 * In GitHub Actions it also adds the summary to the job's page. It never fails the job:
 * the browser checks' own result does that.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'node_modules/.cache/playwright-report.json';
if (!existsSync(file)) {
  console.log(`No Playwright report at ${file}; nothing to summarise.`);
  process.exit(0);
}
const report = JSON.parse(readFileSync(file, 'utf8'));

const found = { flaky: [], unexpected: [] };
const walk = (suite, titles) => {
  for (const s of suite.suites ?? []) walk(s, [...titles, s.title]);
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      if (t.status !== 'flaky' && t.status !== 'unexpected') continue;
      const first = (t.results ?? []).find((r) => r.status !== 'passed');
      const why = (first?.error?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0].slice(0, 300);
      found[t.status].push(`${spec.file}:${spec.line} › ${[...titles.filter(Boolean), spec.title].join(' › ')}${why ? ` — ${why}` : ''}`);
    }
  }
};
for (const s of report.suites ?? []) walk(s, []);

const stats = report.stats ?? {};
const lines = [
  `Browser checks: ${stats.expected ?? 0} passed, ${stats.flaky ?? 0} flaky (passed on retry), ${stats.unexpected ?? 0} failed, ${stats.skipped ?? 0} skipped.`,
];
if (found.flaky.length) lines.push('', 'Flaky (failed once, passed on retry):', ...found.flaky.map((f) => `- ${f}`));
if (found.unexpected.length) lines.push('', 'Failed:', ...found.unexpected.map((f) => `- ${f}`));
const text = lines.join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Browser checks\n\n${text}\n`);
