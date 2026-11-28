import { defineConfig, devices } from 'playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Phase 1 certification project.
 *
 * - The web server is the dependency-free static exporter rooted at `out/`,
 *   so tests exercise exactly the bytes a static host would serve.
 * - Zero retries: a failure is a failure, never a flake to be retried away.
 * - No report/screenshot/video artifacts are written into the repository; the
 *   output directory lives in the OS temp folder.
 */
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OUTPUT_DIR = join(tmpdir(), 'opencode', 'syscraft-phase1-playwright');

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 12_000 },
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [['list']],
  outputDir: OUTPUT_DIR,
  use: {
    baseURL: BASE_URL,
    browserName: 'chromium',
    headless: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'Desktop 1440x900',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'Laptop 1280x800',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'Mobile 390x844',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: {
    command: `node scripts/serve-static.mjs`,
    cwd: process.cwd(),
    env: { PORT: String(PORT), HOST: '127.0.0.1' },
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
