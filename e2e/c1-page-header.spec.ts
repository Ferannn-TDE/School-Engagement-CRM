import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// The page header (Header and Breadcrumb, design system "Page shell"): the title in
// page-title type, a breadcrumb that is a named navigation list marking the current
// page, page gutters of 16 px on phones, and 44 px header buttons on touch screens.

test.afterEach(expectNothingRefused);

test('the page title is 28/36 on desktop', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools/FAKE-002');
  const title = page.locator('header h1');
  expect(await title.evaluate((h) => [getComputedStyle(h).fontSize, getComputedStyle(h).lineHeight, getComputedStyle(h).fontWeight]))
    .toEqual(['28px', '36px', '700']);
});

test('the breadcrumb is a navigation list that marks the current page', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools/FAKE-002');
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(nav).toBeVisible();
  const items = nav.getByRole('listitem');
  expect(await items.count()).toBeGreaterThanOrEqual(2);
  await expect(items.first().getByRole('link', { name: 'Schools' })).toBeVisible();
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  expect(await nav.locator('svg:not([aria-hidden="true"])').count(), 'separators hidden').toBe(0);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });

  test('the breadcrumb lines up with the 16 px page gutter', async ({ page }) => {
    await signIn(page);
    await open(page, '/schools/FAKE-002');
    const nav = page.getByRole('navigation', { name: 'Breadcrumb' });
    const link = nav.getByRole('link', { name: 'Schools' });
    expect(Math.round((await link.boundingBox())!.x)).toBe(16);
  });

  test('the header buttons are at least 44 px to tap', async ({ page }) => {
    await signIn(page);
    await open(page, '/schools');
    for (const name of ['Open menu', 'Search']) {
      const box = (await page.locator('header').getByRole('button', { name, exact: true }).boundingBox())!;
      expect([Math.round(box.width) >= 44, Math.round(box.height) >= 44], name).toEqual([true, true]);
    }
  });
});
