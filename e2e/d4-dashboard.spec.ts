import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Dashboard (design gap D4): each tile names its base, and Log activity is the page's
// main command.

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

test('Log activity is the page\'s main command and opens Schools to pick one', async ({ page }) => {
  await signIn(page, 'editor');
  await open(page, '/');
  const header = page.locator('header');
  const button = header.getByRole('button', { name: 'Log activity' });
  await expect(button).toBeVisible();
  // The primary command is brand red (#CE1126); secondary buttons are white.
  await expect(button).toHaveCSS('background-color', 'rgb(206, 17, 38)');
  await button.click();
  await expect(page).toHaveURL(/\/schools$/);
});

test('a viewer has no Log activity command', async ({ page }) => {
  await signIn(page, 'viewer');
  await open(page, '/');
  await expect(page.locator('header').getByRole('button', { name: 'Log activity' })).toHaveCount(0);
});
