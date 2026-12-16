'use strict';

const { defineConfig } = require('@playwright/test');
const isolated = require('./playwright.isolated.config.cjs');

module.exports = defineConfig({
  ...isolated,
  testDir: 'isolated-openserv-specs',
  outputDir: 'test-results/openserv-artifacts',
  reporter: [['list'], ['json', { outputFile: 'test-results/openserv-results.json' }]],
});
