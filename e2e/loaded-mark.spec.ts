import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// The page marks itself loaded (data-loaded on #main-content) only once its data is in,
// and the mark follows the page. The checks wait for it (helpers.ts open()).

test.afterEach(expectNothingRefused);

const mark = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.getElementById('main-content')?.getAttribute('data-loaded') ?? null);

test('the mark waits for a slow load, then names the page', async ({ page }) => {
  await signIn(page);
  // Hold back one load the layout starts (SIUE student counts) until the check lets it go:
  // a fixed delay could run out first on a slow machine (CPU_THROTTLE=4).
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let released = false;
  await page.route(/\/rest\/v1\/siue_student_current_batches/, async (route) => {
    await held;
    released = true;
    await route.continue();
  });
  await page.goto('/schools');
  await expect(page.getByRole('heading', { level: 1, name: 'Schools' }).first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(await mark(page), 'not marked loaded while a load is outstanding').toBeNull();
  release();
  await expect.poll(() => mark(page), { timeout: 10_000 }).toBe('/schools');
  expect(released).toBe(true);
});

test('the mark follows the page when moving between pages', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  expect(await mark(page)).toBe('/schools');
  await page.getByRole('navigation').getByRole('link', { name: 'Contacts' }).click();
  await expect(page).toHaveURL(/\/contacts$/);
  await expect.poll(() => mark(page)).toBe('/contacts');
  await page.getByRole('navigation').getByRole('link', { name: 'Imports' }).click();
  await expect.poll(() => mark(page)).toBe('/imports');
});
