import { test, expect, type Locator } from '@playwright/test';
import { signIn, open, openGallery, expectNothingRefused } from './helpers';

// Input, Select and Textarea (design system "Field"): label above; a hint is help text
// under the field, not a placeholder that can read as a value; help and error are tied
// to the field by unique ids; required is announced; 16 px text in a 44 px control.

test.afterEach(expectNothingRefused);

async function looks(field: Locator) {
  return field.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return { fontSize: getComputedStyle(el).fontSize, tallEnough: Math.round(box.height) >= 44 };
  });
}

test('a hint shows as help text under the field, not as a placeholder', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const name = page.getByLabel('Contact name');
  await expect(name).not.toHaveAttribute('placeholder');
  await expect(name).toHaveAccessibleDescription('e.g. Test Person');
  await expect(page.locator('[data-gallery="fields"]').getByText('e.g. Test Person')).toBeVisible();
  const notes = page.getByLabel('Notes', { exact: true });
  await expect(notes).not.toHaveAttribute('placeholder');
  await expect(notes).toHaveAccessibleDescription('What was discussed, and any next step');
});

test('errors are tied to their field, and required is announced', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const email = page.getByLabel(/^Email/);
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAttribute('aria-required', 'true');
  await expect(email).toHaveAccessibleDescription(/Enter an email address/);
  const band = page.getByLabel('Grade band');
  await expect(band).toHaveAttribute('aria-invalid', 'true');
  await expect(band).toHaveAccessibleDescription('Choose a grade band');
  const summary = page.getByLabel('Summary');
  await expect(summary).toHaveAttribute('aria-invalid', 'true');
  await expect(summary).toHaveAccessibleDescription('Add a short summary');
});

test('two fields with the same label get different ids', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const ids = await page.locator('[data-gallery="fields"]').getByLabel('Notes field').evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size, `ids ${ids.join(', ')}`).toBe(2);
});

test('fields have 16 px text in a control at least 44 px tall', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  for (const label of ['Contact name', 'Grade band']) {
    expect(await looks(page.getByLabel(label)), label).toEqual({ fontSize: '16px', tallEnough: true });
  }
});

test('Create Event form: hints are help text and fields are 16 px', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  await page.getByRole('button', { name: /Create Event/i }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const attendees = dialog.getByLabel('Attendee Count');
  await expect(attendees).not.toHaveAttribute('placeholder');
  await expect(attendees).toHaveAccessibleDescription(/Leave blank if not counted/);
  expect(await looks(attendees)).toEqual({ fontSize: '16px', tallEnough: true });
});
