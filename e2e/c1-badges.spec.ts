import { test, expect } from '@playwright/test';
import { signIn, open, openGallery, expectNothingRefused } from './helpers';

// Badge (design system "Status"): every variant is a role pair (ink on its own surface),
// short statuses are pills and wrapping labels get 6 px tag corners, and a status always
// carries a word.

test.afterEach(expectNothingRefused);

const ROLE = {
  Inactive: ['rgb(65, 84, 103)', 'rgb(237, 241, 244)'], // neutral
  Verified: ['rgb(17, 99, 61)', 'rgb(230, 245, 235)'], // positive
  Unverified: ['rgb(130, 68, 0)', 'rgb(255, 241, 216)'], // attention
  Failed: ['rgb(163, 25, 48)', 'rgb(253, 236, 239)'], // destructive
  Upcoming: ['rgb(21, 87, 129)', 'rgb(231, 243, 252)'], // informational
} as const;

test('each badge variant uses its role colours', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const badges = page.locator('[data-gallery="badges"] [data-badge]');
  await expect(badges).toHaveCount(6);
  for (const [word, [ink, surface]] of Object.entries(ROLE)) {
    const badge = badges.filter({ hasText: new RegExp(`^${word}$`) });
    const colours = await badge.evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
    expect(colours, word).toEqual([ink, surface]);
  }
});

test('pills for short statuses, 6 px corners when a label wraps', async ({ page }) => {
  await signIn(page);
  await openGallery(page);
  const badges = page.locator('[data-gallery="badges"] [data-badge]');
  // A pill: Tailwind's rounded-full is an effectively infinite radius.
  expect(await badges.filter({ hasText: /^Verified$/ }).evaluate((b) => parseFloat(getComputedStyle(b).borderRadius))).toBeGreaterThanOrEqual(9999);
  expect(await badges.filter({ hasText: 'Director of' }).evaluate((b) => getComputedStyle(b).borderRadius)).toBe('6px');
});

test('every badge on Schools, Contacts and Events has a word', async ({ page }) => {
  await signIn(page);
  for (const path of ['/schools', '/contacts', '/events']) {
    await open(page, path);
    const badges = page.locator('main [data-badge]');
    expect(await badges.count(), `badges on ${path}`).toBeGreaterThan(0);
    const wordless = await badges.evaluateAll((all) => all.filter((b) => !/\p{L}/u.test(b.textContent ?? '')).length);
    expect(wordless, path).toBe(0);
  }
});
