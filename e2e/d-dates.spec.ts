import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Dates read "Nov 6, 2026" everywhere, with the year, and audit times read
// "Nov 6, 2026 at 9:00 AM CT" in Chicago time whatever zone the browser is in.
// The browser here is in Tokyo: the fake data's 15:00 UTC stamps are already the next day there.

test.afterEach(expectNothingRefused);
test.use({ timezoneId: 'Asia/Tokyo' });

test('the Schools activity column gives the last date with its year', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  await expect(page.locator('main table').getByText(/· last [A-Z][a-z]{2} \d{1,2}, \d{4}$/).first()).toBeVisible();
});

test('an activity\'s last edit is a Chicago time marked CT, not the browser\'s', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools/FAKE-002');
  await page.getByRole('button', { name: /^Mentoring session/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Activity details' });
  // 15:00 UTC is 9:00 AM CST (10:00 AM in daylight time); in Tokyo it would be midnight.
  await expect(dialog.getByText(/· [A-Z][a-z]{2} \d{1,2}, \d{4} at (9|10):00 AM CT$/)).toBeVisible();
  await expect(dialog.getByText(/12:00 AM/)).toHaveCount(0);
});
