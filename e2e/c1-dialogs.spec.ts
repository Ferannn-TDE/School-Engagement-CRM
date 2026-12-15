import { test, expect, type Page } from '@playwright/test';
import { signIn, openGallery, expectNothingRefused } from './helpers';

// Modal and ConfirmDialog (design system "Dialog"): 440 px for a confirmation, 640 for
// a form, 960 for a review, never over 92% of the screen; the footer stays in view
// while a long body scrolls; on a phone, form dialogs fill the screen. A 36% ink scrim.

test.afterEach(expectNothingRefused);

async function openDialog(page: Page, button: string) {
  await page.getByRole('button', { name: button }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('widths: 440 confirm, 640 form, 960 review', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  for (const [button, width] of [['Open confirm', 440], ['Open form dialog', 640], ['Open review dialog', 960]] as const) {
    const dialog = await openDialog(page, button);
    expect(Math.round((await dialog.boundingBox())!.width), button).toBe(width);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('the backdrop is a 36% ink scrim', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const dialog = await openDialog(page, 'Open confirm');
  const scrim = await dialog.evaluate((d) => getComputedStyle(d.parentElement!).backgroundColor);
  expect(scrim).toBe('rgba(25, 38, 51, 0.36)');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 600 } });

  test('a long confirm keeps its buttons in view while the message scrolls', async ({ page }) => {
    await signIn(page);
    await openGallery(page);
    const dialog = await openDialog(page, 'Open long confirm');
    await expect(dialog.getByRole('button', { name: 'Archive 2 activities' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
    // ...and the message starts at its first line (not scrolled down to reach the buttons).
    const messageId = await dialog.getAttribute('aria-describedby');
    const message = page.locator(`[id="${messageId}"]`);
    const startsInView = await message.evaluate((m) => {
      let scroller = m.parentElement;
      while (scroller && getComputedStyle(scroller).overflowY === 'visible') scroller = scroller.parentElement;
      return !!scroller && m.getBoundingClientRect().top >= scroller.getBoundingClientRect().top - 1;
    });
    expect(startsInView, 'the first line of the message is in view').toBe(true);
  });

  test('a form dialog fills the screen', async ({ page }) => {
    await signIn(page);
    await openGallery(page);
    const dialog = await openDialog(page, 'Open form dialog');
    const box = (await dialog.boundingBox())!;
    expect({ width: Math.round(box.width), height: Math.round(box.height) }).toEqual({ width: 375, height: 600 });
  });
});
