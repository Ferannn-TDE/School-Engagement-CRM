import { test, expect, type Page } from '@playwright/test';
import { signIn, open, holdWrites, expectNothingRefused } from './helpers';

// Contacts: filters share a row at 1440; a search or filter that matches nothing offers
// "Clear filters" (and a tab never says "all verified" when it is only filtered); the
// contact form keeps its buttons in view, marks optional fields and says "Saving…".

test.afterEach(expectNothingRefused);

test('the filter bar fits on one row at 1440', async ({ page }) => {
  await signIn(page);
  await open(page, '/contacts');
  const row = page.locator('main').getByLabel('Search', { exact: true }).locator('xpath=ancestor::div[contains(@class,"flex-wrap")][1]');
  const tops = await row.evaluate((r) => [...r.children].map((c) => Math.round(c.getBoundingClientRect().top)));
  expect(new Set(tops).size, `rows: ${tops.join(', ')}`).toBe(1);
});

test('a search that matches nothing offers Clear filters', async ({ page }) => {
  await signIn(page);
  await open(page, '/contacts?q=zzzz');
  await expect(page.getByText('No contacts match your filters.')).toBeVisible();
  await page.locator('main table').getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/q=zzzz/);
  await expect(page.getByText('No contacts match your filters.')).toHaveCount(0);
  await expect(page.locator('main table tbody tr').nth(1)).toBeVisible();
});

test('an empty tab under a filter says nothing matches, not "all verified"', async ({ page }) => {
  await signIn(page);
  await open(page, '/contacts?tab=unverified');
  const school = page.locator('main').getByLabel('School', { exact: true });
  const options = await school.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let checked = false;
  for (const value of options) {
    await school.selectOption(value);
    await page.waitForTimeout(100);
    if (await page.locator('main table tbody tr').count() > 0 && !(await page.getByText('No contacts match your filters.').isVisible())) continue;
    await expect(page.getByText('All contacts are verified')).toHaveCount(0);
    await expect(page.getByText('No contacts match your filters.')).toBeVisible();
    checked = true;
    break;
  }
  expect(checked, 'found a school with no unverified contacts').toBe(true);
});

async function openEdit(page: Page) {
  await page.getByRole('button', { name: /^Actions for/ }).first().click();
  await page.getByRole('menuitem', { name: /edit/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName('Edit Contact');
  return dialog;
}

test('Edit Contact marks its optional fields and says Saving…', async ({ page }) => {
  await signIn(page);
  await open(page, '/contacts');
  const dialog = await openEdit(page);
  for (const label of ['Last Name', 'Email', 'Phone', 'Job title', 'Notes']) {
    await expect(dialog.getByLabel(`${label} (optional)`), label).toBeVisible();
  }
  // An unchanged contact closes without saving: change something first.
  await dialog.getByLabel('Job title (optional)').fill('Test Counselor');
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Update Contact' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 600 } });
  test('Edit Contact keeps Cancel and Update Contact in view', async ({ page }) => {
    await signIn(page);
    await open(page, '/contacts');
    const dialog = await openEdit(page);
    await expect(dialog.getByRole('button', { name: 'Update Contact' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  });
});
