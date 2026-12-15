'use strict';
const { defineConfig } = require('@playwright/test');
const config = require('./playwright.config.cjs');

module.exports = defineConfig({
  ...config,
  testDir: 'isolated-specs',
  webServer: {
    command: 'node isolated-server.cjs',
    url: 'http://127.0.0.1:4176/',
  },
  use: { ...config.use, trace: { mode: 'retain-on-failure', screenshots: false, snapshots: false, sources: false, attachments: false } },
});
