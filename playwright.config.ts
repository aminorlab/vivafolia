import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://localhost:4321' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'phone-390',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
  ],
  // Needs the local D1 migrated and seeded first (see README).
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:4321/health',
    reuseExistingServer: true,
  },
});
