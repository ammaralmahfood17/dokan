import { defineConfig } from '@playwright/test';
import { resolveBaseUrl } from './e2e/target';
// Local runner for Phase 2 a11y: the system Google Chrome instead of Playwright's
// bundled chromium (whose 184MB download is impractical on this link).
// Target: e2e/target.ts — local by default, production only with E2E_ALLOW_PROD=1.
export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/a11y.spec.ts', '**/authed-responsive.spec.ts'],
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: resolveBaseUrl(),
    channel: 'chrome',
    trace: 'off',
  },
  projects: [{ name: 'chrome', use: { browserName: 'chromium', channel: 'chrome' } }],
});
