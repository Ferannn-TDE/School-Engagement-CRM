import { test, expect, type Page } from '@playwright/test';
import { signIn, open, holdWrites, expectNothingRefused } from './helpers';

// Events: on a phone the header stays short (the testing-dates switch and the
// list/calendar choice move to the top of the page); a filter that matches nothing
// offers "Clear filters"; the event form keeps its buttons in view, marks optional
// fields and says "Saving…".

test.afterEach(expectNothingRefused);

test('a source filter that matches nothing offers Clear filters', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  const source = page.locator('main').getByRole('combobox', { name: 'Source' });
  const options = await source.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let checked = false;
  for (const value of options) {
    await source.selectOption(value);
    if (!(await page.getByText('No events match your filter.').isVisible())) continue;
    await page.locator('main table').getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByText('No events match your filter.')).toHaveCount(0);
    checked = true;
    break;
  }
  expect(checked, 'found a source with no events').toBe(true);
});

async function openCreate(page: Page) {
  await page.getByRole('button', { name: /Create event/i }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName('Create event');
  return dialog;
}

test('Create event marks its optional fields and says Saving…', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  const dialog = await openCreate(page);
  for (const label of ['Location', 'End time (Central)', 'Attendee Count', 'Notes']) {
    await expect(dialog.getByLabel(`${label} (optional)`), label).toBeVisible();
  }
  await expect(dialog.getByText('Participating Schools (optional)')).toBeVisible();
  await dialog.getByLabel(/^Event Name/).fill('Test Saving Event');
  await dialog.getByLabel(/^Event Type/).selectOption({ index: 1 });
  await dialog.getByLabel(/^Date & Time/).fill('2026-11-02T10:00');
  await holdWrites(page);
  await dialog.getByRole('button', { name: 'Create event' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeDisabled();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the header takes at most 15% of the screen, and the view controls are on the page', async ({ page }) => {
    await signIn(page);
    await open(page, '/events');
    const h = Math.round((await page.locator('header').first().boundingBox())!.height);
    expect(h, 'header height').toBeLessThanOrEqual(Math.round(812 * 0.15));
    await expect(page.locator('main').getByLabel('Show testing dates')).toBeVisible();
    await page.locator('main').getByRole('button', { name: 'Calendar view' }).click();
    await expect(page.locator('main').getByRole('button', { name: 'Calendar view' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Create event keeps Cancel and Create event in view', async ({ page }) => {
    await signIn(page);
    await open(page, '/events');
    const dialog = await openCreate(page);
    await expect(dialog.getByRole('button', { name: 'Create event' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  });
});
