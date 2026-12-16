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

for (const [path, noun] of [['/schools', 'schools'], ['/contacts', 'contacts']] as const) {
  test(`${path} names how many rows Export CSV gets, beside the button`, async ({ page }) => {
    await signIn(page);
    await open(page, path);
    const bar = page.locator('main').getByRole('button', { name: 'Export CSV' }).locator('..').locator('..');
    await expect(bar.getByText(new RegExp(`^\\d[\\d,]* ${noun}$`))).toBeVisible();
  });
}

test('a verified school is marked beside its name, and an unverified one is not', async ({ page }) => {
  // On production nearly every school is unverified, so the exception is the verified one.
  await signIn(page);
  await open(page, '/schools?tab=verified');
  const verifiedName = page.locator('main table tbody tr').first().locator('td').first();
  await expect(verifiedName.getByText('Verified', { exact: true })).toBeVisible();
  await open(page, '/schools?tab=unverified');
  const unverifiedName = page.locator('main table tbody tr').first().locator('td').first();
  await expect(unverifiedName).toBeVisible();
  await expect(unverifiedName.getByText(/^(Verified|Unverified)$/)).toHaveCount(0);
});

test('the Contacts header gives the active count', async ({ page }) => {
  await signIn(page);
  await open(page, '/contacts');
  await expect(page.getByText(/^\d[\d,]* contacts on file · \d[\d,]* active$/)).toBeVisible();
});

test('filter options read in sentence case', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  for (const label of ['All counties', 'All types', 'Any contacts']) await expect(page.locator('main select option', { hasText: new RegExp(`^${label}$`) })).toHaveCount(1);
  await open(page, '/contacts');
  for (const label of ['All roles', 'All schools', 'All statuses']) await expect(page.locator('main select option', { hasText: new RegExp(`^${label}$`) })).toHaveCount(1);
});
