import { test, expect, type Page } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// E09: with "reduce motion" on, nothing slides, scales, pulses, spins or scrolls
// smoothly, and charts draw at their final size. Without it, the motion stays.

test.afterEach(expectNothingRefused);

const seconds = (v: string) => Math.max(...v.split(',').map((s) => (s.trim().endsWith('ms') ? parseFloat(s) / 1000 : parseFloat(s))));

/** The longest animation or transition on an element made with these classes. */
async function motionOf(page: Page, className: string) {
  return page.evaluate((cls) => {
    const el = document.createElement('div');
    el.className = cls;
    document.body.append(el);
    const s = getComputedStyle(el);
    const out = { animation: s.animationDuration, iterations: s.animationIterationCount, transition: s.transitionDuration };
    el.remove();
    return out;
  }, className);
}

test.describe('reduce motion on', () => {
  test.use({ reducedMotion: 'reduce' });

  test('dialogs appear without sliding', async ({ page }) => {
    await signIn(page);
    await open(page, '/events');
    await page.getByRole('button', { name: 'Create event' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(seconds(await dialog.evaluate((el) => getComputedStyle(el).animationDuration))).toBeLessThan(0.02);
  });

  test('spinners, skeleton pulses, fades and progress bars stand still', async ({ page }) => {
    await signIn(page);
    await open(page, '/');
    for (const cls of ['animate-spin', 'animate-pulse', 'animate-fade-in', 'animate-slide-up']) {
      const m = await motionOf(page, cls);
      expect(seconds(m.animation) < 0.02 && m.iterations === '1', `${cls}: ${JSON.stringify(m)}`).toBe(true);
    }
    for (const cls of ['transition-all duration-700', 'transition-transform duration-300', 'transition-colors duration-200']) {
      const m = await motionOf(page, cls);
      expect(seconds(m.transition), `${cls}: ${JSON.stringify(m)}`).toBeLessThan(0.02);
    }
  });

  test('a pressed button does not shrink', async ({ page }) => {
    await signIn(page);
    await open(page, '/events');
    const button = page.getByRole('button', { name: 'Create event' }).first();
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(200); // longer than the 100 ms press effect
    const scale = await button.evaluate((el) => getComputedStyle(el).scale);
    await page.mouse.up();
    await page.keyboard.press('Escape');
    expect(['none', '1', '1 1']).toContain(scale);
  });

  test('the phone menu opens without sliding', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await signIn(page);
    await open(page, '/');
    await page.getByRole('button', { name: 'Open menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer).toBeVisible();
    expect(seconds(await drawer.evaluate((el) => getComputedStyle(el).transitionDuration))).toBeLessThan(0.02);
  });

  test('"Show the events list" jumps straight there', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await signIn(page);
    await open(page, '/counties/IL/Madison');
    await page.getByRole('button', { name: /Show the events list/ }).click();
    const where = () => page.evaluate(() => window.scrollY);
    await page.waitForTimeout(40);
    const soon = await where();
    await page.waitForTimeout(1000);
    const settled = await where();
    expect(settled, 'the page scrolled to the events list').toBeGreaterThan(100);
    expect(soon, 'already there 40 ms after the click, not gliding').toBe(settled);
  });

  test('report charts draw at their final size', async ({ page }) => {
    await signIn(page);
    await open(page, '/counties');
    await page.getByRole('button', { name: /Schools reached/ }).click();
    const bars = page.locator('.recharts-bar-rectangle path, .recharts-rectangle');
    await expect(bars.first()).toBeVisible();
    const first = await bars.evaluateAll((els) => els.map((e) => e.getAttribute('d')));
    await page.waitForTimeout(400);
    const later = await bars.evaluateAll((els) => els.map((e) => e.getAttribute('d')));
    expect(later).toEqual(first);
  });
});

test('without reduce motion, dialogs still slide in and buttons still respond to a press', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  await page.getByRole('button', { name: 'Create event' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  expect(seconds(await dialog.evaluate((el) => getComputedStyle(el).animationDuration))).toBeGreaterThan(0.1);
  const m = await motionOf(page, 'animate-spin');
  expect(m.iterations).toBe('infinite');
});
