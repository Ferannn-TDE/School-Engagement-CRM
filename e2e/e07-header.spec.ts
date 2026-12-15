import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// E07: search covers the same records on a phone as on a desktop, and the header has
// no control that does nothing (the bell is gone).

test.afterEach(expectNothingRefused);

for (const width of [375, 320]) {
  test(`@${width}: the Search button opens search, finds a school and Escape returns focus`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await signIn(page);
    await open(page, '/');
    const button = page.getByRole('button', { name: 'Search', exact: true });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    await button.focus();
    await page.keyboard.press('Enter');
    const box = page.getByRole('searchbox', { name: 'Global search' });
    await expect(box).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const r = (await box.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(width);

    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(button).toBeFocused();

    await page.keyboard.press('Enter');
    await page.keyboard.type('Maple Ridge');
    await page.getByRole('button', { name: /Maple Ridge High School/ }).click();
    await expect(page).toHaveURL(/\/schools\/FAKE-/);
    await expect(page.getByRole('heading', { level: 1, name: 'Maple Ridge High School' }).first()).toBeVisible();
  });
}

test('at 1440 the search box is in the header without a button', async ({ page }) => {
  await signIn(page);
  await open(page, '/');
  await expect(page.getByRole('searchbox', { name: 'Global search' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toHaveCount(0);
});

for (const width of [1440, 375]) {
  test(`@${width}: no Notifications button`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await signIn(page);
    await open(page, '/');
    await expect(page.getByRole('button', { name: /notification/i })).toHaveCount(0);
  });
}
