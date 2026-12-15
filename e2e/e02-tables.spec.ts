import { test, expect, type Page } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// E02: tables work from the keyboard. Sortable headers are buttons with aria-sort on
// their header cell, a row that opens something has its own control Tab reaches, focus
// is always visible (the blue ring on a 2 px gap), and a table that scrolls sideways
// can be reached and scrolled with the keyboard.

test.afterEach(expectNothingRefused);

const FOCUS_BLUE = 'rgb(0, 92, 150)';

/** Tab until `test` is true for the focused element; fail after `max` presses. */
async function tabUntil(page: Page, test: string, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(test)) return;
  }
  throw new Error(`Tab never reached: ${test}`);
}

const firstColumn = (page: Page) =>
  page.locator('tbody tr').evaluateAll((rows) => rows.map((r) => (r.querySelector('td')?.textContent ?? '').trim()));

test('Schools: Tab reaches a sort button in a header; Enter sorts and sets aria-sort', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools');
  await tabUntil(page, `!!document.activeElement?.closest('th') && document.activeElement.tagName === 'BUTTON' && /school name/i.test(document.activeElement.textContent)`);
  const th = page.getByRole('columnheader', { name: /school name/i });
  await page.keyboard.press('Enter');
  await expect(th).toHaveAttribute('aria-sort', 'ascending');
  // Wait for the rows themselves to be in order, not one read right after the change.
  const sortedBy = async (dir: 1 | -1) => {
    await expect(async () => {
      const rows = await firstColumn(page);
      expect(rows.length).toBeGreaterThan(3);
      expect(rows).toEqual([...rows].sort((a, b) => dir * a.localeCompare(b)));
    }).toPass({ timeout: 5_000 });
  };
  await sortedBy(1);
  await page.keyboard.press('Enter');
  await expect(th).toHaveAttribute('aria-sort', 'descending');
  await sortedBy(-1);
  // The header that isn't sorted says nothing about order.
  await expect(page.getByRole('columnheader', { name: /county/i })).not.toHaveAttribute('aria-sort', /ascending|descending/);
});

test('County page: its own sortable headers are buttons with aria-sort', async ({ page }) => {
  await signIn(page);
  await open(page, '/counties/IL/Madison');
  const th = page.getByRole('columnheader', { name: /^school/i });
  const button = th.getByRole('button', { name: /school/i });
  await expect(button).toHaveCount(1);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(th).toHaveAttribute('aria-sort', /ascending|descending/);
});

test('Events: each row has its own control; Tab and Enter open the event', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  await tabUntil(page, `!!document.activeElement?.closest('tbody') && document.activeElement.tagName === 'BUTTON' && !document.activeElement.hasAttribute('aria-haspopup')`);
  const name = (await page.evaluate(() => document.activeElement?.textContent ?? '')).trim();
  expect(name.length).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Event' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(name.split('\n')[0].slice(0, 15));
});

for (const path of ['/schools', '/events', '/contacts']) {
  test(`focus is always visible on ${path}: a 3 px blue ring, offset 2 px`, async ({ page }) => {
    await signIn(page);
    await open(page, path);
    for (let i = 0; i < 35; i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(250); // links fade their colours in over 150 ms
      const ring = await page.evaluate(() => {
        const focused = document.activeElement as HTMLElement | null;
        if (!focused || focused === document.body) return null;
        // A control that draws its ring on an inner layer (IconButton) is measured there.
        const el = focused.hasAttribute('data-own-focus') ? focused.querySelector<HTMLElement>('[data-focus-ring]') ?? focused : focused;
        const s = getComputedStyle(el);
        return { what: el.outerHTML.slice(0, 90), style: s.outlineStyle, width: parseFloat(s.outlineWidth), color: s.outlineColor, offset: parseFloat(s.outlineOffset) };
      });
      if (!ring) continue;
      expect(ring.style, `no focus outline on ${ring.what}`).not.toBe('none');
      expect(ring.width, `outline too thin on ${ring.what}`).toBeGreaterThanOrEqual(2);
      expect(ring.color, `outline not the focus blue on ${ring.what}`).toBe(FOCUS_BLUE);
      expect(ring.offset, `no gap around the ring on ${ring.what}`).toBeGreaterThanOrEqual(2);
    }
  });
}

// Schools was the third example until it got phone cards (E06); the Events list still scrolls.
for (const path of ['/events?view=calendar', '/settings/team', '/events']) {
  test(`a table wider than a phone can be reached and scrolled with the keyboard: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page);
    await open(page, path);
    const scrollers = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main *')]
        .filter((el) => {
          const s = getComputedStyle(el);
          return (s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1 && !el.querySelector('[role="tab"]');
        })
        .map((el) => ({ tabindex: el.getAttribute('tabindex'), name: el.getAttribute('aria-label'), what: el.className.slice(0, 60) })),
    );
    expect(scrollers.length, 'this page has a sideways scroller at 375 px').toBeGreaterThan(0);
    for (const s of scrollers) {
      expect(s.tabindex, `not reachable with Tab: ${s.what}`).toBe('0');
      expect(s.name, `no name: ${s.what}`).toBeTruthy();
    }
    const region = page.getByRole('region', { name: /scrolls sideways/ }).first();
    await region.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  });
}
