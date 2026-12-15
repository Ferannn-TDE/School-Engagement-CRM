import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// The harness itself: sign in against the fake, every main page loads its invented
// rows, and the fake was never asked for something it doesn't handle.
test.afterEach(expectNothingRefused);

const PAGES = ['/', '/schools', '/contacts', '/events', '/priorities', '/counties', '/reports', '/generate', '/import', '/imports', '/settings', '/settings/team', '/settings/archived'];

for (const path of PAGES) {
  test(`loads ${path} from the fake backend`, async ({ page }) => {
    await signIn(page, 'admin');
    await open(page, path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByText(/couldn.t load|failed to load/i)).toHaveCount(0);
  });
}
