import { test, expect, type Page } from '@playwright/test';
import { signIn, open, openGallery, expectNothingRefused } from './helpers';

// Button and IconButton (design system "Command"): compact 36 px and large 48 px on
// desktop, at least 44 px to tap on a touch screen, and a pending button says
// "Saving…" and ignores repeat clicks. On the dev-only gallery (src/dev).

test.afterEach(expectNothingRefused);

const height = async (page: Page, name: string | RegExp) =>
  Math.round((await page.getByRole('button', { name, exact: typeof name === 'string' }).boundingBox())!.height);

test('desktop sizes: compact and standard 36 px, large 48 px', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  expect(await height(page, 'Compact'), 'compact').toBe(36);
  expect(await height(page, 'Standard'), 'standard').toBe(36);
  expect(await height(page, 'Large'), 'large').toBe(48);
});

test('a pending button says Saving…, is busy and ignores clicks', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const pending = page.locator('[data-gallery="buttons"] button[aria-busy="true"]');
  await expect(pending).toHaveCount(1);
  await expect(pending).toHaveAccessibleName('Saving…');
  await expect(pending).toBeDisabled();
  await pending.click({ force: true });
  await expect(page.locator('[data-gallery="clicks"]')).toHaveText('Pending clicks: 0');
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });

  test('every button is at least 44 px to tap', async ({ page }) => {
    await signIn(page);
    await openGallery(page);
    const buttons = page.locator('[data-gallery="buttons"] button');
    expect(await buttons.count(), 'the gallery buttons are there').toBeGreaterThan(5);
    const small = await buttons.evaluateAll((buttons) => buttons
      .map((b) => ({ name: b.getAttribute('aria-label') ?? b.textContent?.trim(), ...b.getBoundingClientRect().toJSON() }))
      .filter((b) => b.height < 44 || b.width < 44)
      .map((b) => `${b.name}: ${Math.round(b.width)}×${Math.round(b.height)}`));
    expect(small, 'buttons under 44×44 px').toEqual([]);
  });

  test('row actions are at least 44 px to tap', async ({ page }) => {
    await signIn(page);
    await open(page, '/contacts');
    const actions = page.getByRole('button', { name: /^Actions for/ }).first();
    expect(Math.round((await actions.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
    await actions.click();
    const item = page.getByRole('menuitem').first();
    expect(Math.round((await item.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  });
});
