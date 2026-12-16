import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Schools and Contacts lists (design gap D2): every value readable, the count of what
// Export CSV gets beside it, review status beside the name, and sentence-case filters.

test.afterEach(expectNothingRefused);
test('the Schools activity column shows each date whole, not cut off', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  const cells = page.locator('main table tbody tr td:nth-child(4)');
  await expect(cells.first()).toBeVisible();
  const cut = await cells.evaluateAll((tds) =>
    tds.flatMap((td) => [...td.querySelectorAll('*')])
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent));
  expect(cut).toEqual([]);
});
