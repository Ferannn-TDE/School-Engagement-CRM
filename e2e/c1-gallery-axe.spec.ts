import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signIn, openGallery, expectNothingRefused } from './helpers';

// axe (WCAG 2.0–2.2 A and AA) on the shared components by themselves: the dev-only
// gallery at 1440 and 375 px, with each kind of dialog open. No known exceptions.

test.afterEach(expectNothingRefused);

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function problems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
}

for (const width of [1440, 375]) {
  test(`axe: component gallery @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 812 : 900 });
    await signIn(page);
    await openGallery(page);
    expect(await problems(page)).toEqual([]);
    for (const button of ['Open confirm', 'Open long confirm', 'Open form dialog', 'Open review dialog']) {
      await page.getByRole('button', { name: button }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await problems(page), button).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });
}
