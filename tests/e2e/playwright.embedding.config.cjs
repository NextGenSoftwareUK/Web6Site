'use strict';

const { defineConfig } = require('@playwright/test');
const isolated = require('./playwright.isolated.config.cjs');

module.exports = defineConfig({
  ...isolated,
  testDir: 'isolated-embedding-specs',
  outputDir: 'test-results/embedding-artifacts',
  reporter: [['list'], ['json', { outputFile: 'test-results/embedding-results.json' }]],
});
