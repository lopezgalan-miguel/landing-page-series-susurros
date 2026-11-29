import { defineConfig, devices } from '@playwright/test';

const port = 4321;

// site.spec.ts compila el sitio y lee el código: no usa el navegador y corre una sola vez.
const buildOnly = /site\.spec\.ts$/;

// e2e sobre el sitio compilado: antes se ejecuta `pnpm build` y `pnpm preview` sirve dist/.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'mobile',
      testIgnore: buildOnly,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 'mobile-no-js',
      testIgnore: buildOnly,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        javaScriptEnabled: false,
      },
    },
    {
      name: 'desktop',
      testIgnore: buildOnly,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'desktop-no-js',
      testIgnore: buildOnly,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        javaScriptEnabled: false,
      },
    },
    {
      name: 'build',
      testMatch: buildOnly,
    },
  ],
  webServer: {
    command: `pnpm preview --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
