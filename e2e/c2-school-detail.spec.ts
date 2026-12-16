import { test, expect, type Page } from '@playwright/test';
import { signIn, open, holdWrites, expectNothingRefused } from './helpers';

// School detail: the forms it opens (log contact, an activity's details and edit, STEM
// program) keep their buttons in view, mark optional fields and say "Saving…"; the
// school links form marks its optional fields.

test.afterEach(expectNothingRefused);

const SCHOOL = '/schools/FAKE-002';

async function openDialog(page: Page, button: RegExp | string) {
  await page.getByRole('button', { name: button }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Log activity marks optional fields and says Saving…', async ({ page }) => {
  await signIn(page);
  await open(page, SCHOOL);
  const dialog = await openDialog(page, /^Log activity/);
  await expect(dialog.getByLabel('Who you spoke to (optional)')).toBeVisible();
  await expect(dialog.getByLabel('Notes (optional)')).toBeVisible();
  await dialog.getByLabel(/^How/).selectOption({ index: 1 });
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Log activity' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled();
});

test('editing an activity marks optional fields and says Saving…', async ({ page }) => {
  await signIn(page);
  await open(page, SCHOOL);
  const dialog = await openDialog(page, /^Mentoring session/);
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByLabel('Description (optional)')).toBeVisible();
  await expect(dialog.getByText('Event (optional)')).toBeVisible();
  await dialog.getByLabel('Description (optional)').fill('Test description change');
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled();
});

test('Add STEM program marks Description optional and says Saving…', async ({ page }) => {
  await signIn(page);
  await open(page, SCHOOL);
  const dialog = await openDialog(page, 'Add STEM program');
  await expect(dialog.getByLabel('Description (optional)')).toBeVisible();
  await dialog.getByLabel(/^Program Name/).fill('Test Robotics Club');
  await dialog.getByLabel(/^Category/).selectOption({ index: 1 });
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Add STEM program' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled();
});

test('the school links form marks both links optional', async ({ page }) => {
  await signIn(page);
  await open(page, SCHOOL);
  await page.getByRole('button', { name: 'Edit links' }).click();
  await expect(page.getByLabel('Website (optional)')).toBeVisible();
  await expect(page.getByLabel('Staff page (optional)')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 600 } });
  test('Log activity and activity details keep their buttons in view', async ({ page }) => {
    await signIn(page);
    await open(page, SCHOOL);
    let dialog = await openDialog(page, /^Log activity/);
    await expect(dialog.getByRole('button', { name: 'Log activity' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    dialog = await openDialog(page, /^Mentoring session/);
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 });
    await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeInViewport({ ratio: 1 });
  });
});
