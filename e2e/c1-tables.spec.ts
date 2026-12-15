import { test, expect, type Page } from '@playwright/test';
import { signIn, open, openGallery, expectNothingRefused } from './helpers';

// DataTable, the shared cell classes and Pagination (design system "Data table" and
// "Pagination"): headers at least 44 px, rows at least 52 px, 16 px side padding;
// "1–25 of 1,824 schools" with Previous, the page and Next in a named landmark. Numbers
// stay left-aligned (the Nov 19 client rule, PR #16), not right-aligned as the design
// system first said.

test.afterEach(expectNothingRefused);

async function sizes(page: Page) {
  return page.locator('main table').first().evaluate((t) => ({
    shortHeaders: [...t.querySelectorAll('thead th')].filter((c) => c.getBoundingClientRect().height < 44).length,
    shortRows: [...t.querySelectorAll('tbody tr')].filter((r) => r.getBoundingClientRect().height < 52).length,
    rows: t.querySelectorAll('tbody tr').length,
    padding: getComputedStyle(t.querySelector('tbody td')!).paddingLeft,
  }));
}

test('Schools table: 44 px headers, rows at least 52 px, 16 px padding', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools?size=10');
  expect(await sizes(page)).toEqual({ shortHeaders: 0, shortRows: 0, rows: 10, padding: '16px' });
});

test('Team table (shared cell classes): 44 px headers and rows at least 52 px', async ({ page }) => {
  await signIn(page);
  await open(page, '/settings/team');
  const s = await sizes(page);
  expect(s.rows).toBeGreaterThan(0);
  expect({ shortHeaders: s.shortHeaders, shortRows: s.shortRows }).toEqual({ shortHeaders: 0, shortRows: 0 });
});

test('pagination reads "1–25 of 1,824 schools" in a Pagination landmark', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const nav = page.locator('[data-gallery="pagination"]').getByRole('navigation', { name: 'Pagination' });
  await expect(nav).toBeVisible();
  await expect(nav.getByText(/of 1,824 schools/)).toHaveText('1–25 of 1,824 schools');
  const previous = nav.getByRole('button', { name: 'Previous' });
  await expect(previous).toBeDisabled();
  expect(await previous.evaluate((b) => getComputedStyle(b).opacity), 'disabled uses colours, not transparency').toBe('1');
  await nav.getByRole('button', { name: 'Next' }).click();
  await expect(nav.getByText(/of 1,824 schools/)).toHaveText('26–50 of 1,824 schools');
});

test('the Schools page counts its rows the same way', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools?size=10');
  await expect(page.getByRole('navigation', { name: 'Pagination' }).getByText(/ of 24 /)).toHaveText('1–10 of 24 schools');
});

test('numbers stay left-aligned (Nov 19 client rule)', async ({ page }) => {
  await signIn(page);
  for (const path of ['/schools', '/events']) {
    await open(page, path);
    const aligns = await page.locator('main td.tabular-nums').evaluateAll((cells) => [...new Set(cells.map((c) => getComputedStyle(c).textAlign))]);
    expect(aligns.length, `number cells found on ${path}`).toBeGreaterThan(0);
    expect(aligns, path).toEqual(['left']);
  }
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
  test('Previous, Next and rows per page are at least 44 px', async ({ page }) => {
    await signIn(page);
    await openGallery(page);
    const nav = page.locator('[data-gallery="pagination"]').getByRole('navigation', { name: 'Pagination' });
    for (const control of [nav.getByRole('button', { name: 'Previous' }), nav.getByRole('button', { name: 'Next' }), nav.getByLabel('Rows per page')]) {
      expect(Math.round((await control.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
    }
  });
});
