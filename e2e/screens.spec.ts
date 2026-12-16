import { test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { signIn, open } from './helpers';

// Before/after screenshots for a pull request, from the fake backend only (invented
// names, emails and counts). Skipped unless SCREENS is set; `npm run screens` with
// SCREENS_DIR=audit/phase5-screens/5a/before (audit/ is not committed).

const DIR = process.env.SCREENS_DIR ?? 'audit/phase5-screens/latest';
test.skip(!process.env.SCREENS, 'screenshots only on request');

const SHOTS: { name: string; path: string; act?: (page: Page) => Promise<void>; full?: boolean; signedOut?: boolean }[] = [
  { name: 'dashboard', path: '/' },
  { name: 'schools', path: '/schools' },
  {
    name: 'schools-sort-focus', path: '/schools',
    act: async (page) => {
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        const inTable = await page.evaluate(() => !!document.activeElement?.closest('thead, tbody'));
        if (inTable) break;
      }
    },
  },
  { name: 'school-activity', path: '/schools/FAKE-002', act: async (page) => {
    await page.getByRole('heading', { name: /Activity history/i }).scrollIntoViewIfNeeded();
  } },
  { name: 'contacts', path: '/contacts' },
  { name: 'events', path: '/events' },
  { name: 'create-event-dialog', path: '/events', act: async (page) => {
    await page.getByRole('button', { name: /Create event/i }).first().click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'archive-confirm', path: '/schools/FAKE-002', act: async (page) => {
    await page.getByRole('button', { name: /^Archive/ }).first().click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'import', path: '/import' },
  // 5c-1: the shared components, on the dev-only gallery and on real pages.
  { name: 'gallery', path: '/dev/components', full: true, act: async (page) => {
    await page.getByRole('heading', { name: 'Empty and error states' }).waitFor();
  } },
  { name: 'gallery-long-confirm', path: '/dev/components', act: async (page) => {
    await page.getByRole('button', { name: 'Open long confirm' }).click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'gallery-form-dialog', path: '/dev/components', act: async (page) => {
    await page.getByRole('button', { name: 'Open form dialog' }).click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'schools-page-of-10', path: '/schools?size=10', full: true },
  { name: 'school-detail', path: '/schools/FAKE-002' },
  // 5c-2: every screen, and the form dialogs whose buttons move to a footer.
  { name: 'import-activities', path: '/import?tab=activities' },
  { name: 'imports', path: '/imports' },
  { name: 'import-detail', path: '/imports/20000000-0000-4000-8000-000000000001' },
  { name: 'reports', path: '/reports' },
  { name: 'meeting-summary', path: '/reports/summary' },
  { name: 'priorities', path: '/priorities' },
  { name: 'counties', path: '/counties' },
  { name: 'county-detail', path: '/counties/IL/Madison' },
  { name: 'team', path: '/settings/team' },
  { name: 'settings', path: '/settings' },
  { name: 'archived', path: '/settings/archived' },
  { name: 'login', path: '/login', signedOut: true },
  { name: 'signup', path: '/signup', signedOut: true },
  { name: 'schools-no-match', path: '/schools?q=zzzz' },
  { name: 'add-school-dialog', path: '/schools', act: async (page) => {
    await page.getByRole('button', { name: /Add school/i }).first().click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'log-contact-dialog', path: '/schools/FAKE-002', act: async (page) => {
    await page.getByRole('button', { name: /Log activity/i }).first().click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'edit-import-dialog', path: '/imports/20000000-0000-4000-8000-000000000001', act: async (page) => {
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'edit-contact-dialog', path: '/contacts', act: async (page) => {
    await page.getByRole('button', { name: /^Actions for/ }).first().click();
    await page.getByRole('menuitem', { name: /edit/i }).click();
    await page.getByRole('dialog').waitFor();
  } },
  { name: 'generate', path: '/generate' },
];

for (const width of [1440, 375]) {
  for (const shot of SHOTS) {
    test(`${shot.name} @${width}`, async ({ page }) => {
      mkdirSync(DIR, { recursive: true });
      await page.setViewportSize({ width, height: width < 600 ? 812 : 900 });
      if (shot.signedOut) await page.goto(shot.path);
      else {
        await signIn(page, 'admin');
        await open(page, shot.path);
      }
      if (shot.act) await shot.act(page);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${shot.name}-${width}.png`, fullPage: shot.full ?? false });
    });
  }
}
