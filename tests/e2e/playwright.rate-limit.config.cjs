'use strict';

const { defineConfig } = require('@playwright/test');
const isolated = require('./playwright.isolated.config.cjs');

module.exports = defineConfig({
  ...isolated,
  testDir: 'isolated-rate-limit-specs',
  outputDir: 'test-results/rate-limit-artifacts',
  reporter: [['list'], ['json', { outputFile: 'test-results/rate-limit-results.json' }]],
});
