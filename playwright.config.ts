import { defineConfig, devices } from '@playwright/test';

const PORT = 8799;

/** Tests the production build with a throwaway database and fake AI answers, so it costs nothing. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    // Set this to use a browser that is already installed.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'rm -rf .data/e2e && npm run build:all && node dist-server/index.js',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { PORT: String(PORT), DATA_DIR: '.data/e2e', AI_PROVIDER: 'mock', TRUST_PROXY: 'true' },
  },
});
