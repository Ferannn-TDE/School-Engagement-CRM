import { test, expect, type Page } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// The Actions menu (RowMenu): opened with a mouse after the table or page has scrolled,
// it stays open; it follows its button while the page scrolls, and closes once the
// button has scrolled out of view.

test.afterEach(expectNothingRefused);

const menu = (page: Page) => page.getByRole('menu');

for (const width of [1440, 375]) {
  test(`a mouse click opens the menu and it stays open @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 812 : 900 });
    await signIn(page);
    await open(page, '/contacts');
    // The button sits at the right of a sideways-scrolling table (1440) or down the page
    // (375): the click first scrolls it into view.
    await page.getByRole('button', { name: /^Actions for/ }).first().click();
    await page.getByRole('menuitem', { name: /edit/i }).click({ timeout: 5_000 });
    await expect(page.getByRole('dialog')).toHaveAccessibleName('Edit Contact');
  });
}

test('the open menu follows its button as the page scrolls, and closes once the button is out of view', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await open(page, '/contacts');
  const button = page.getByRole('button', { name: /^Actions for/ }).nth(1);
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -40));
  await button.click();
  await expect(menu(page)).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 30));
  await expect(menu(page), 'a small scroll keeps the menu open').toBeVisible();
  await expect.poll(async () => {
    const b = await button.boundingBox();
    const m = await menu(page).boundingBox();
    return b && m ? Math.round(Math.min(Math.abs(m.y - (b.y + b.height)), Math.abs(m.y + m.height - b.y))) : -1;
  }, { message: 'the menu stays next to its button' }).toBeLessThanOrEqual(8);
  await page.evaluate(() => window.scrollBy(0, 2000));
  await expect(menu(page), 'the menu closes once its button has gone').toHaveCount(0);
  await expect(button, 'focus goes back to the Actions button').toBeFocused();
});
