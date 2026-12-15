const { defineConfig, devices } = require('@playwright/test');
const path = require('node:path');
const baseURL = 'http://127.0.0.1:4176';

const engines = [
  ['chromium', 'Desktop Chrome'],
  ['firefox', 'Desktop Firefox'],
  ['webkit', 'Desktop Safari'],
];
const desktop = { width: 1440, height: 900 };
const sizes = [
  ['desktop', { viewport: desktop, screen: desktop }],
  ['tablet', devices['iPad (gen 7)']],
  ['phone', devices['Pixel 7']],
];

module.exports = defineConfig({
  testDir: 'specs',
  snapshotPathTemplate: '__screenshots__/{projectName}/{arg}{ext}',
  updateSnapshots: 'none',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: { baseURL, serviceWorkers: 'block', trace: 'retain-on-failure' },
  webServer: {
    command: 'python -m http.server 4176 --bind 127.0.0.1',
    cwd: path.resolve(__dirname, '../..'),
    url: baseURL + '/web6-sandbox.html',
  },
  projects: engines.flatMap(([browserName, desktopDevice]) => sizes.map(([size, device]) => ({
    name: browserName + '-' + size,
    metadata: { size },
    use: {
      ...devices[desktopDevice],
      browserName,
      viewport: device.viewport,
      screen: device.screen,
      deviceScaleFactor: device.deviceScaleFactor ?? 1,
      hasTouch: device.hasTouch ?? false,
      isMobile: browserName !== 'firefox' && (device.isMobile ?? false),
    },
  }))),
});
