'use strict';

const { defineConfig } = require('@playwright/test');
const isolated = require('./playwright.isolated.config.cjs');

module.exports = defineConfig({
  ...isolated,
  testDir: 'isolated-allowance-specs',
  outputDir: 'test-results/allowance-artifacts',
  reporter: [['list'], ['json', { outputFile: 'test-results/allowance-results.json' }]],
});
