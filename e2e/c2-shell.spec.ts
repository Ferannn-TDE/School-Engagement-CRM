import { test, expect } from '@playwright/test';
import { signIn, open, holdWrites, expectNothingRefused } from './helpers';

// The app shell on every screen: one main heading per page; on a phone the sticky
// header takes at most 15% of the screen (17% with a two-line name), and "Report a problem" is in the menu instead
// of floating over the cards (it covered whichever card's buttons were at the bottom).

test.afterEach(expectNothingRefused);

const PAGES = ['/', '/schools', '/schools/FAKE-002', '/contacts', '/events', '/import', '/imports',
  '/imports/20000000-0000-4000-8000-000000000001', '/reports', '/reports/summary', '/priorities',
  '/counties', '/counties/IL/Madison', '/generate', '/settings', '/settings/team', '/settings/archived'];

// One test per page: opening all 17 pages in one test ran out of time at CPU_THROTTLE=4.
for (const path of PAGES) {
  test(`${path} has exactly one level-1 heading`, async ({ page }) => {
    await signIn(page);
    await open(page, path);
    const h1 = await page.getByRole('heading', { level: 1 }).allInnerTexts();
    expect(h1, `${path}: ${h1.join(' | ')}`).toHaveLength(1);
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the header takes at most 15% of the screen (17% with a two-line name)', async ({ page }) => {
    await signIn(page);
    const tall: string[] = [];
    // A school's name may wrap to two lines (titles wrap, never cut): 17% there.
    for (const [path, share] of [['/schools', 0.15], ['/contacts', 0.15], ['/', 0.15], ['/schools/FAKE-002', 0.17]] as const) {
      await open(page, path);
      const h = Math.round((await page.locator('header').first().boundingBox())!.height);
      if (h > 812 * share) tall.push(`${path}: ${h}px (limit ${Math.round(812 * share)})`);
    }
    expect(tall, 'headers over their limit').toEqual([]);
  });

  test('"Report a problem" is in the menu, not floating over the cards', async ({ page }) => {
    await signIn(page);
    await open(page, '/contacts');
    await expect(page.getByRole('button', { name: 'Report a problem' }), 'no floating button over the page').toBeHidden();
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('button', { name: 'Report a problem' }).click();
    await expect(page.getByRole('dialog')).toHaveAccessibleName('Report a problem');
  });
});

test('Report a problem says Sending… while it sends', async ({ page }) => {
  await signIn(page);
  await open(page, '/contacts');
  await page.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog', { name: 'Report a problem' });
  await dialog.getByLabel(/What went wrong/).fill('Test report text');
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeDisabled();
});
