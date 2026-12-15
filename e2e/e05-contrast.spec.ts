import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signIn, open, expectNothingRefused } from './helpers';

// E05: text meets WCAG AA contrast in light mode (4.5:1, or 3:1 for large text), and
// in forced colors (Windows high contrast) the focus ring and dialog edges still show.
// Dark mode is out of Phase 5.

test.afterEach(expectNothingRefused);

async function contrastProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  return violations.flatMap((v) => v.nodes.map((n) => {
    const d = n.any[0]?.data as { fgColor?: string; bgColor?: string; contrastRatio?: number } | undefined;
    return `${d?.fgColor} on ${d?.bgColor} = ${d?.contrastRatio}:1  ${n.html.slice(0, 100)}`;
  }));
}

const PAGES = ['/', '/schools', '/schools/FAKE-002', '/contacts', '/events', '/events?view=calendar', '/import',
  '/import?tab=activities', '/import?tab=students', '/imports', '/imports/unlinked',
  '/imports/20000000-0000-4000-8000-000000000001', '/settings', '/settings/team', '/settings/archived',
  '/counties', '/counties/IL/Madison', '/reports', '/reports/summary', '/priorities', '/generate'];

for (const width of [1440, 375]) {
  for (const path of PAGES) {
    test(`text contrast is AA: ${path} @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await signIn(page);
      await open(page, path);
      expect(await contrastProblems(page)).toEqual([]);
    });
  }
  for (const path of ['/login', '/signup']) {
    test(`text contrast is AA: ${path} @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      // Sign-in pages load no data: wait for the form itself.
      await expect(page.getByRole('button', { name: /sign in|sign up|create account/i }).first()).toBeVisible();
      expect(await contrastProblems(page)).toEqual([]);
    });
  }
}

test('text contrast is AA in the Create Event dialog and an archive confirmation', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  await page.getByRole('button', { name: 'Create Event' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await contrastProblems(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await open(page, '/schools/FAKE-002');
  await page.getByRole('button', { name: /^Archive activity/ }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await contrastProblems(page)).toEqual([]);
});

test.describe('forced colors (high contrast)', () => {
  test.use({ forcedColors: 'active' });

  test('the keyboard focus ring shows on links, buttons, sort headers, selects and icon buttons', async ({ page }) => {
    await signIn(page);
    await open(page, '/contacts');
    const targets = [
      page.getByRole('navigation').getByRole('link', { name: 'Schools' }),
      page.getByRole('button', { name: 'Name' }),
      page.getByRole('combobox', { name: 'Role' }),
      page.getByRole('button', { name: /^Actions for/ }).first(),
    ];
    for (const target of targets) {
      await target.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(target).toBeFocused();
      await page.waitForTimeout(250);
      const ring = await target.evaluate((el) => {
        const own = el.hasAttribute('data-own-focus') ? el.querySelector('[data-focus-ring]') ?? el : el;
        const s = getComputedStyle(own);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      expect(ring.style, `${await target.textContent()} has an outline`).not.toBe('none');
      expect(ring.width).toBeGreaterThanOrEqual(2);
    }
  });

  test('a dialog has a visible edge', async ({ page }) => {
    await signIn(page);
    await open(page, '/events');
    await page.getByRole('button', { name: 'Create Event' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const edge = await dialog.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.borderTopStyle, width: parseFloat(s.borderTopWidth) };
    });
    expect(edge.style).not.toBe('none');
    expect(edge.width).toBeGreaterThanOrEqual(1);
  });
});
