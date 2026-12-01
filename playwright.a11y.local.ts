import { defineConfig } from '@playwright/test';
// Local runner for Phase 2 a11y: the system Google Chrome instead of Playwright's
// bundled chromium (whose 184MB download is impractical on this link).
export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/a11y.spec.ts', '**/authed-responsive.spec.ts'],
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'https://dokanstore.xyz',
    channel: 'chrome',
    trace: 'off',
  },
  projects: [{ name: 'chrome', use: { browserName: 'chromium', channel: 'chrome' } }],
});
