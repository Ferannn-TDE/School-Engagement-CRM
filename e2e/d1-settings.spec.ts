import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Settings says exactly what Export database holds, and that it isn't a full backup;
// an empty role change log says so instead of showing bare column headers.

test.afterEach(expectNothingRefused);

test('Export database names its four tables and says it is not a full backup', async ({ page }) => {
  await signIn(page, 'admin');
  await open(page, '/settings');
  const main = page.locator('main');
  await expect(main.getByText(/four tables: schools, contacts, events and activities/)).toBeVisible();
  await expect(main.getByText(/not a full backup/).first()).toBeVisible();
  await expect(main.getByText(/backup steps .*handoff guide/)).toBeVisible();
  await expect(main.getByText(/backup of all data/)).toHaveCount(0);
});

test('an empty role change log says there are no changes yet', async ({ page }) => {
  await signIn(page, 'admin');
  await open(page, '/settings/team');
  await expect(page.locator('main').getByText('No role changes yet.')).toBeVisible();
});
