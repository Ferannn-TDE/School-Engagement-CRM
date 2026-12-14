import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { signIn, open, expectNothingRefused, type Role } from './helpers';

// axe (WCAG 2.0, 2.1 and 2.2, levels A and AA) on every main page, signed in to the
// fake backend, at desktop (1440) and phone (375) widths.
//
// e2e/a11y-known.json lists the problems that are known and not fixed yet, each with
// the audit finding that will fix it. A page fails on any problem not in that list, and
// also on a listed problem that no longer happens, so the list only ever shrinks.
// Rewrite it from a run with A11Y_WRITE_KNOWN=1 (then fill in the finding for any new rule).

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const KNOWN_FILE = new URL('./a11y-known.json', import.meta.url);
type Known = { rules: Record<string, string>; pages: Record<string, string[]> };
const known: Known = JSON.parse(readFileSync(KNOWN_FILE, 'utf8'));
const found: Record<string, string[]> = {};

export const PAGES: { path: string; role?: Role; signedOut?: boolean }[] = [
  { path: '/login', signedOut: true },
  { path: '/signup', signedOut: true },
  { path: '/' },
  { path: '/schools' },
  { path: '/schools/FAKE-002' },
  { path: '/contacts' },
  { path: '/events' },
  { path: '/events?view=calendar' },
  { path: '/import' },
  { path: '/imports' },
  { path: '/imports/20000000-0000-4000-8000-000000000001' },
  { path: '/imports/unlinked' },
  { path: '/generate' },
  { path: '/reports' },
  { path: '/reports/summary' },
  { path: '/priorities' },
  { path: '/counties' },
  { path: '/counties/IL/Madison' },
  { path: '/settings' },
  { path: '/settings/archived' },
  { path: '/settings/team' },
  { path: '/settings/problem-reports' },
  { path: '/', role: 'viewer' },
  { path: '/schools', role: 'viewer' },
  { path: '/schools/FAKE-002', role: 'viewer' },
];
const WIDTHS = [1440, 375];

export async function axeRules(page: Page, include?: string) {
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  return violations;
}

test.afterEach(expectNothingRefused);

for (const { path, role = 'admin', signedOut } of PAGES) {
  for (const width of WIDTHS) {
    const key = `${signedOut ? 'signed out' : role} ${path} @${width}`;
    test(`axe: ${key}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 600 ? 812 : 900 });
      if (!signedOut) await signIn(page, role);
      await open(page, path);
      const violations = await axeRules(page);
      const rules = violations.map((v) => v.id).sort();
      found[key] = rules;
      const expected = (known.pages[key] ?? []).slice().sort();
      const detail = violations
        .filter((v) => !expected.includes(v.id))
        .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join('\n  ')}`)
        .join('\n');
      expect(rules.filter((r) => !expected.includes(r)), `New accessibility problems on ${key}:\n${detail}`).toEqual([]);
      expect(expected.filter((r) => !rules.includes(r)), `Fixed on ${key}: remove these from e2e/a11y-known.json`).toEqual([]);
    });
  }
}

test.afterAll(() => {
  if (!process.env.A11Y_WRITE_KNOWN) return;
  const merged: Known = JSON.parse(readFileSync(KNOWN_FILE, 'utf8'));
  for (const [key, rules] of Object.entries(found)) {
    if (rules.length) merged.pages[key] = rules; else delete merged.pages[key];
    for (const r of rules) merged.rules[r] ??= 'UNCLASSIFIED';
  }
  merged.pages = Object.fromEntries(Object.entries(merged.pages).sort());
  writeFileSync(KNOWN_FILE, JSON.stringify(merged, null, 2) + '\n');
});
