import { test, expect } from '@playwright/test';
import { FAKE, expectNothingRefused } from './helpers';

// Login and Sign up: each has one main heading, and the button says what is happening
// while it waits ("Signing in…", "Creating account…").

test.afterEach(expectNothingRefused);

test.beforeEach(async ({ page }) => {
  await page.route(/supabase\.co/, (route) => {
    throw new Error(`Request to a real Supabase host: ${route.request().url()}`);
  });
});

test('Sign in has one main heading and says Signing in… while it waits', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
  // Hold the sign-in for a moment, then let it through to the fake backend.
  await page.route(`${FAKE}/auth/v1/token**`, async (route) => {
    await new Promise((r) => setTimeout(r, 1_500));
    await route.fallback();
  });
  await page.getByLabel('Email').fill('viewer@example.test');
  await page.getByLabel('Password').fill('fake-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
  await expect(page.locator('#main-content')).toBeVisible();
});

test('Sign up has one main heading and says Creating account… while it waits', async ({ page }) => {
  await page.goto('/signup');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create an account');
  // Never reaches the fake backend: held, then answered with an error.
  await page.route(`${FAKE}/auth/v1/signup**`, async (route) => {
    await new Promise((r) => setTimeout(r, 1_500));
    await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ msg: 'Held by a browser check' }) });
  });
  await page.getByLabel('Email').fill('new.person@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fake-password-1');
  await page.getByLabel(/Confirm/).fill('fake-password-1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: 'Creating account…' })).toBeDisabled();
});
