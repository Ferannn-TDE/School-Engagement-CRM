import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// Generate Lists: the preview's count names its rows ("contacts"), and filters that leave
// nothing offer "Clear filters" in the empty preview.

test.afterEach(expectNothingRefused);

test('the preview count names its rows', async ({ page }) => {
  await signIn(page);
  await open(page, '/generate');
  await expect(page.getByRole('navigation', { name: 'Pagination' })).toContainText(/ of [\d,]+ contacts/);
});

test('filters that leave nothing offer Clear filters', async ({ page }) => {
  await signIn(page);
  await open(page, '/generate');
  const empty = page.getByText('No contacts match your filters.', { exact: false });
  const county = page.locator('main').getByLabel('County');
  const role = page.locator('main').getByLabel('Contact Role');
  const counties = await county.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  const roles = await role.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let found = false;
  outer: for (const c of counties) {
    await county.selectOption(c);
    for (const r of roles) {
      await role.selectOption(r);
      if (await empty.isVisible()) { found = true; break outer; }
    }
  }
  expect(found, 'some county and role leave no contacts').toBe(true);
  // The side panel has one too; the last is the one in the empty preview.
  await page.locator('main').getByRole('button', { name: 'Clear filters' }).last().click();
  await expect(empty).toHaveCount(0);
  await expect(county).toHaveValue('');
});
