import { test, expect } from '@playwright/test';
import { signIn, openGallery, expectNothingRefused } from './helpers';

// EmptyState and ErrorBanner (design system "Feedback"): an empty state is a proper
// heading with its next step; a failed load keeps its Retry in view, however long the
// reason; icons are decoration, hidden from screen readers.

test.afterEach(expectNothingRefused);

test('an empty state is a level-2 heading with its next step, icon hidden', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const empty = page.locator('[data-gallery="empty"]');
  await expect(empty.getByRole('heading', { level: 2, name: 'No contacts yet' })).toBeVisible();
  await expect(empty.getByRole('button', { name: 'Add contact' })).toBeVisible();
  expect(await empty.locator('svg:not([aria-hidden="true"])').count(), 'icons not hidden').toBe(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('a long error reason fits its box and Retry stays inside it', async ({ page }) => {
    await signIn(page);
    await openGallery(page);
    const box = page.locator('[data-gallery="error"]');
    const alert = box.getByRole('alert');
    await expect(alert).toContainText("Schools didn't load");
    const fits = await alert.evaluate((a) => a.scrollHeight <= a.clientHeight + 1);
    expect(fits, 'the message fits inside the banner').toBe(true);
    const retry = alert.getByRole('button', { name: 'Retry' });
    const [r, b] = [await retry.boundingBox(), await box.boundingBox()];
    expect(r!.y + r!.height, 'Retry inside the card').toBeLessThanOrEqual(b!.y + b!.height);
    expect(await alert.locator('svg:not([aria-hidden="true"])').count(), 'icons not hidden').toBe(0);
  });
});
