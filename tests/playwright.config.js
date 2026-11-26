import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.js',
  fullyParallel: true,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  // Starts the API and the React app if they aren't already running.
  webServer: [
    {
      command: 'npm --prefix ../server start',
      url: 'http://localhost:5001/api/health',
      reuseExistingServer: true,
    },
    {
      command: 'npm --prefix ../client run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
    },
  ],
})
