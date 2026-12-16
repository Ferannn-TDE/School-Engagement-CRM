import { test, expect, type Page } from '@playwright/test';
import { signIn, open, holdWrites, expectNothingRefused } from './helpers';

// Import: the import's edit dialog keeps its buttons at the foot on a phone, marks its
// optional fields and says "Saving…"; the activity import form marks its optional fields.

test.afterEach(expectNothingRefused);

const IMPORT = '/imports/20000000-0000-4000-8000-000000000001';

async function openEdit(page: Page) {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit this import' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Edit this import marks optional fields and says Saving…', async ({ page }) => {
  await signIn(page);
  await open(page, IMPORT);
  const dialog = await openEdit(page);
  await expect(dialog.getByLabel('Description (optional)')).toBeVisible();
  await expect(dialog.getByText('Linked event (optional)')).toBeVisible();
  await dialog.getByLabel('Description (optional)').fill('Test description change');
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled();
});

test('the activity import form marks Description optional', async ({ page }) => {
  await signIn(page);
  await open(page, '/import?tab=activities');
  await expect(page.getByLabel('Description (optional)')).toBeVisible();
  await expect(page.getByLabel(/^Date/)).not.toHaveAccessibleName(/optional/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 480 } });
  test('Edit this import keeps Cancel and Save changes in view', async ({ page }) => {
    await signIn(page);
    await open(page, IMPORT);
    const dialog = await openEdit(page);
    // "Other" adds "Please specify", long enough to push buttons under the fold.
    await dialog.getByLabel(/^Activity type/).selectOption('other');
    await expect(dialog.getByLabel(/^Please specify/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  });
});
