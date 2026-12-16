'use strict';

const { defineConfig } = require('@playwright/test');
const model = require('./playwright.model.config.cjs');

module.exports = defineConfig({
  ...model,
  testDir: 'isolated-code-sandbox-specs',
  outputDir: 'test-results/code-sandbox-artifacts',
  reporter: [['list'], ['json', { outputFile: 'test-results/code-sandbox-results.json' }]],
});
