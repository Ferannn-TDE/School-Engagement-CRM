import { test, expect } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// The district and event pickers look like the other fields (44 px tall, same label),
// District says it is optional, and a dialog's footer sits on the dialog's bottom edge
// with nothing showing beneath it.

test.afterEach(expectNothingRefused);

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('Add school: District matches the other fields; the footer sits on the bottom edge', async ({ page }) => {
    await signIn(page);
    await open(page, '/schools');
    await page.getByRole('button', { name: /Add school/i }).first().click();
    const dialog = page.getByRole('dialog');
    const district = dialog.getByRole('button', { name: /District/ });
    await expect(dialog.getByText('District (optional)')).toBeVisible();
    const name = dialog.getByLabel(/^School Name/);
    const [dBox, nBox] = [await district.boundingBox(), await name.boundingBox()];
    expect(Math.round(dBox!.height), 'District is as tall as School Name').toBe(Math.round(nBox!.height));
    const footer = dialog.getByRole('button', { name: 'Add school' }).locator('xpath=..');
    const [fBox, box] = [await footer.boundingBox(), await dialog.boundingBox()];
    expect(Math.abs(fBox!.y + fBox!.height - (box!.y + box!.height)), 'gap under the footer').toBeLessThanOrEqual(1);
  });

  test('the event picker matches the other fields (Generate Lists)', async ({ page }) => {
    await signIn(page);
    await open(page, '/generate');
    const picker = page.locator('#lists-event');
    const county = page.locator('main').getByLabel('County');
    const [pBox, cBox] = [await picker.boundingBox(), await county.boundingBox()];
    expect(Math.round(pBox!.height), 'event picker is as tall as County').toBe(Math.round(cBox!.height));
  });
});
