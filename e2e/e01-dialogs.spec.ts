import { test, expect, type Page, type Locator } from '@playwright/test';
import { signIn, open, expectNothingRefused } from './helpers';

// E01: every dialog keeps focus inside itself, closes on Escape (asking first when a
// form has unsaved changes), gives focus back to what opened it, and is named by its
// visible title. Covers the event form, a confirm, the contact form, the Phase 4 import
// dialogs, a dialog opened from inside another, and the phone menu drawer.

test.afterEach(expectNothingRefused);

const activeInside = (dialog: Locator) => dialog.evaluate((d) => d.contains(document.activeElement));

/** Tab and Shift+Tab many times around the dialog: focus never leaves it. */
async function expectFocusTrapped(page: Page, dialog: Locator) {
  await expect.poll(() => activeInside(dialog), { message: 'focus moves into the dialog when it opens' }).toBe(true);
  // One full trip round the dialog's controls plus two, each way: enough to show focus
  // wraps at both ends. (A fixed 40 each way took over a minute under a 4x CPU slowdown.)
  const tabbable = await dialog.evaluate((d) => [...d.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
  )].filter((el) => !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0).length);
  const steps = tabbable + 2;
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await activeInside(dialog), `Shift+Tab #${i + 1} left the dialog`).toBe(true);
  }
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Tab');
    expect(await activeInside(dialog), `Tab #${i + 1} left the dialog`).toBe(true);
  }
}

/** The dialog's accessible name is its visible heading, and it is the only open dialog name. */
async function expectNamedByTitle(dialog: Locator, title: string | RegExp) {
  await expect(dialog).toHaveAccessibleName(title);
  const heading = dialog.getByRole('heading').first();
  await expect(heading).toHaveText(title);
  const labelledBy = await dialog.getAttribute('aria-labelledby');
  expect(labelledBy, 'aria-labelledby points at an id').toBeTruthy();
  expect(await dialog.page().locator(`[id="${labelledBy}"]`).count(), 'the title id is unique on the page').toBe(1);
}

async function openWith(page: Page, opener: Locator) {
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCount(1);
  return dialog;
}

async function expectClosesOnEscapeAndReturnsFocus(page: Page, dialog: Locator, opener: Locator) {
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
}

test('Create Event: trapped, named, Escape, focus back to the button', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  const opener = page.getByRole('button', { name: 'Create Event' }).first();
  const dialog = await openWith(page, opener);
  await expectNamedByTitle(dialog, 'Create Event');
  await expectFocusTrapped(page, dialog);
  await expectClosesOnEscapeAndReturnsFocus(page, dialog, opener);
});

test('a confirm dialog: trapped, named and described, Cancel focused first, focus back', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools/FAKE-002');
  const opener = page.getByRole('button', { name: 'Archive', exact: true });
  const dialog = await openWith(page, opener);
  await expectNamedByTitle(dialog, /archive/i);
  const describedBy = await dialog.getAttribute('aria-describedby');
  expect(describedBy, 'the message describes the dialog').toBeTruthy();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectFocusTrapped(page, dialog);
  await expectClosesOnEscapeAndReturnsFocus(page, dialog, opener);
});

test('Edit Contact from the Actions menu: focus goes back to Actions', async ({ page }) => {
  await signIn(page);
  await open(page, '/contacts');
  const actions = page.getByRole('button', { name: /actions/i }).first();
  await actions.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: /edit/i }).press('Enter');
  const dialog = page.getByRole('dialog');
  await expectNamedByTitle(dialog, 'Edit Contact');
  await expectFocusTrapped(page, dialog);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(actions).toBeFocused();
});

test('import dialogs (Edit, Link to event): trapped, named, focus back', async ({ page }) => {
  await signIn(page);
  await open(page, '/imports/20000000-0000-4000-8000-000000000001');
  for (const [button, title] of [['Edit', 'Edit this import'], ['Link to event', 'Which event is this list from?']] as const) {
    const opener = page.getByRole('button', { name: button, exact: true });
    const dialog = await openWith(page, opener);
    await expectNamedByTitle(dialog, title);
    await expectFocusTrapped(page, dialog);
    await expectClosesOnEscapeAndReturnsFocus(page, dialog, opener);
  }
});

test('a dialog opened from inside another: Escape closes only the top one', async ({ page }) => {
  await signIn(page);
  await open(page, '/schools/FAKE-002');
  // Activity details -> Edit (an "Other" activity has an Event field) -> Event picker -> Create new event.
  await page.getByRole('button', { name: /^Mentoring session/ }).click();
  const outer = page.getByRole('dialog', { name: 'Activity details' });
  await expect(outer).toBeVisible();
  await outer.getByRole('button', { name: 'Edit', exact: true }).click();
  await outer.getByRole('button', { name: /^Event\b/ }).click();
  await page.getByRole('button', { name: 'Create new event' }).click();
  const inner = page.getByRole('dialog', { name: 'Create Event' });
  await expect(inner).toBeVisible();
  await expectNamedByTitle(inner, 'Create Event');
  await expectFocusTrapped(page, inner);
  await page.keyboard.press('Escape');
  await expect(inner).toHaveCount(0);
  await expect(outer, 'the outer dialog stays open').toBeVisible();
  await expect.poll(() => activeInside(outer), { message: 'focus is back inside the outer dialog' }).toBe(true);
});

test('Escape on a form with unsaved changes asks "Discard changes?" first', async ({ page }) => {
  await signIn(page);
  await open(page, '/events');
  const opener = page.getByRole('button', { name: 'Create Event' }).first();
  const dialog = await openWith(page, opener);
  await dialog.getByRole('textbox').first().fill('A typed name');
  await page.keyboard.press('Escape');
  const ask = page.getByRole('dialog', { name: 'Discard changes?' });
  await expect(ask).toBeVisible();
  await expect(ask.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Create Event' })).toBeVisible();
  await expect(dialog.getByRole('textbox').first()).toHaveValue('A typed name');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('phone menu drawer: trapped while open, Escape closes, focus back; hidden links not reachable when closed', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await open(page, '/');
  const nav = page.locator('nav[aria-label="Main navigation"]');
  // Closed: Tab never lands on an off-screen menu link.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    expect(await nav.evaluate((n) => n.contains(document.activeElement)), `Tab #${i + 1} reached a hidden menu link`).toBe(false);
  }
  const toggle = page.getByRole('button', { name: /menu|sidebar/i });
  await toggle.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: /menu/i });
  await expect(drawer).toBeVisible();
  await expectFocusTrapped(page, drawer);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(toggle).toBeFocused();
});
