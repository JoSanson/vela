import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  // One retry on CI only (D045): some tests reach a live site. A test that needed it is listed as flaky.
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e-artifacts/report' }]],
  outputDir: 'e2e-artifacts/results',
  use: { trace: 'retain-on-failure' },
});
