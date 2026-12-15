import { test, expect, type Page } from '@playwright/test';
import { signIn, open, holdWrites, expectNothingRefused } from './helpers';

// Schools: the filter bar shares one row on a wide screen; a search or filter that
// matches nothing offers "Clear filters" (and a tab never says "none yet" when it is
// only filtered); the Add School form keeps its buttons in view, marks optional fields
// and says "Saving…" while it saves.

test.afterEach(expectNothingRefused);

test('the filter bar fits on one row at 1440', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  const bar = page.locator('main').getByLabel('Search', { exact: true }).locator('xpath=ancestor::div[contains(@class,"flex-wrap")][1]');
  const tops = await bar.evaluate((row) => [...row.children].map((c) => Math.round(c.getBoundingClientRect().top)));
  expect(new Set(tops).size, `rows: ${tops.join(', ')}`).toBe(1);
});

test('a search that matches nothing offers Clear filters', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools?q=zzzz');
  await expect(page.getByText('No schools match your filters.')).toBeVisible();
  await page.locator('main table').getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/q=zzzz/);
  await expect(page.locator('main table tbody tr')).toHaveCount(24);
});

test('an empty tab under a filter says nothing matches, not "all verified"', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools?tab=unverified');
  const county = page.locator('main').getByLabel('County');
  const options = await county.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let checked = false;
  for (const value of options) {
    await county.selectOption(value);
    await page.waitForTimeout(100);
    if (await page.locator('main table tbody tr').count() > 0 && !(await page.getByText('No schools match your filters.').isVisible())) continue;
    await expect(page.getByText('All schools are verified')).toHaveCount(0);
    await expect(page.getByText('No schools match your filters.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear filters' }).first()).toBeVisible();
    checked = true;
    break;
  }
  expect(checked, 'found a county with no unverified schools').toBe(true);
});

async function openAddSchool(page: Page) {
  await page.getByRole('button', { name: /Add School/i }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Add School marks its optional fields', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  const dialog = await openAddSchool(page);
  for (const label of ['Phone', 'Enrollment', 'Grade Range', 'Priority Tier', 'Notes']) {
    await expect(dialog.getByLabel(`${label} (optional)`), label).toBeVisible();
  }
  await expect(dialog.getByLabel(/School Name/)).not.toHaveAccessibleName(/optional/);
});

test('Add School says Saving… while it saves', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  const dialog = await openAddSchool(page);
  await dialog.getByLabel(/School Name/).fill('Test Saving School');
  await dialog.getByLabel(/^State/).selectOption('IL');
  const county = dialog.getByLabel(/^County/);
  await county.selectOption({ index: 1 });
  await dialog.getByLabel(/^Address/).fill('1 Example Road');
  await dialog.getByLabel(/^City/).fill('Riverton');
  await dialog.getByLabel(/^Zip Code/).fill('62000');
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Add School' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 700 } });
  test('Add School keeps Cancel and Add School in view', async ({ page }) => {
    await signIn(page);
    await open(page, '/schools');
    const dialog = await openAddSchool(page);
    await expect(dialog.getByRole('button', { name: 'Add School' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  });
});
