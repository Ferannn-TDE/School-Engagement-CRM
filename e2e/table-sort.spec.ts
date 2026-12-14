import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Sorting a table whose sort is kept in the address: each click moves through
// ascending, descending and unsorted, and the rows follow. (A sorted table used to
// re-render without end, so the second click changed the address but not the rows.)

test.afterEach(expectNothingRefused);

const names = (page: import('@playwright/test').Page) =>
  page.locator('tbody tr').evaluateAll((rows) => rows.map((r) => (r.querySelector('td')?.textContent ?? '').trim()));

test('Schools: sort by name up, then down, then back', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  const header = page.getByRole('columnheader', { name: /school name/i }).getByText('School Name');
  const unsorted = await names(page);

  await header.click();
  await expect(page).toHaveURL(/sort=name/);
  await expect.poll(() => names(page)).toEqual([...unsorted].sort((a, b) => a.localeCompare(b)));

  await header.click();
  await expect(page).toHaveURL(/sort=-name/);
  await expect.poll(() => names(page)).toEqual([...unsorted].sort((a, b) => b.localeCompare(a)));

  await header.click();
  await expect(page).not.toHaveURL(/sort=/);
  await expect.poll(() => names(page)).toEqual(unsorted);
});
