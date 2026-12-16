import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Dashboard (design gap D4): each tile names its base.

test.afterEach(expectNothingRefused);

test('each tile names the base its figure is out of', async ({ page }) => {
  await signIn(page);
  await open(page, '/');
  const main = page.locator('main');
  await expect(main.getByText(/^of \d[\d,]* listed$/)).toBeVisible();
  await expect(main.getByText(/^of \d[\d,]* on file$/)).toBeVisible();
  await expect(main.getByText(/^of \d[\d,]* events$/)).toBeVisible();
  await expect(main.getByText(/^in the past 12 months · \d[\d,]* in all$/)).toBeVisible();
});
