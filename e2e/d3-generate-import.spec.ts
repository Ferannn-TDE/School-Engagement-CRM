import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Generate lists and Import (design gap D3): the preview fits its card.

test.afterEach(expectNothingRefused);

test('the Generate lists preview fits its card at 1440, with no sideways scrolling', async ({ page }) => {
  await signIn(page);
  await open(page, '/generate');
  const table = page.locator('main table').first();
  await expect(table).toBeVisible();
  await expect(page.locator('[aria-label="List preview, scrolls sideways"]')).toHaveCount(0);
  const fits = await table.evaluate((t) => t.scrollWidth <= (t.parentElement as HTMLElement).clientWidth + 1);
  expect(fits).toBe(true);
});
