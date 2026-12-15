'use strict';

const { defineConfig } = require('@playwright/test');
const isolated = require('./playwright.isolated.config.cjs');

module.exports = defineConfig({
  ...isolated,
  testDir: 'isolated-model-specs',
  outputDir: 'test-results/model-artifacts',
  reporter: [['list'], ['json', { outputFile: 'test-results/model-results.json' }]],
});
