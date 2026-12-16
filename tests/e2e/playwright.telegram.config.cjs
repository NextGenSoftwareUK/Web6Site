'use strict';

const { defineConfig } = require('@playwright/test');
const isolated = require('./playwright.isolated.config.cjs');

module.exports = defineConfig({
  ...isolated,
  testDir: 'isolated-telegram-specs',
  outputDir: 'test-results/telegram-artifacts',
  reporter: [['list'], ['json', { outputFile: 'test-results/telegram-results.json' }]],
});
