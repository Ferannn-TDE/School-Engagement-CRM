import { defineConfig, devices } from '@playwright/test';

// Browser checks (accessibility, keyboard, phone layout) against the app running on
// this machine with the fake backend in e2e/fake-supabase: invented data only, and no
// request can reach the real Supabase project, because Vite is started with the fake's
// address (variables set here win over .env).
const FAKE_PORT = 54400;
const APP_PORT = 5190;

export default defineConfig({
  testDir: './e2e',
  outputDir: './node_modules/.cache/playwright-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry: under heavy load on a developer machine a page can, rarely, wait for ever
  // on a request to the fake backend (helpers.ts open() then names it). A test that
  // passes on retry is reported as "flaky", not hidden.
  retries: 1,
  // Generous: the first page of each worker waits for Vite to compile the app.
  timeout: 60_000,
  workers: process.env.CI ? 2 : 4,
  // In CI a JSON report too, for the flaky-check summary (scripts/flaky-summary.mjs).
  reporter: process.env.CI
    ? [['list'], ['github'], ['json', { outputFile: 'node_modules/.cache/playwright-report.json' }]]
    : 'list',
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
  },
  webServer: [
    {
      command: 'node e2e/fake-supabase/server.mjs',
      url: `http://127.0.0.1:${FAKE_PORT}/__fake/health`,
      env: { FAKE_SUPABASE_PORT: String(FAKE_PORT) },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npx vite --port ${APP_PORT} --strictPort --host 127.0.0.1`,
      url: `http://127.0.0.1:${APP_PORT}/login`,
      env: {
        VITE_SUPABASE_URL: `http://127.0.0.1:${FAKE_PORT}`,
        VITE_SUPABASE_ANON_KEY: 'fake-anon-key',
      },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
