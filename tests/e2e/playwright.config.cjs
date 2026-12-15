const { defineConfig, devices } = require('@playwright/test');
const path = require('node:path');
const baseURL = 'http://127.0.0.1:4176';

module.exports = defineConfig({
  testDir: 'specs',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: { baseURL, serviceWorkers: 'block', trace: 'retain-on-failure' },
  webServer: {
    command: 'python -m http.server 4176 --bind 127.0.0.1',
    cwd: path.resolve(__dirname, '../..'),
    url: baseURL + '/web6-sandbox.html',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
