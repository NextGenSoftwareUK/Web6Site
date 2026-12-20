'use strict';

const { defineConfig } = require('@playwright/test');
const isolated = require('./playwright.isolated.config.cjs');

module.exports = defineConfig({
  ...isolated,
  testDir: 'isolated-model-specs',
  outputDir: process.env.TRACK10_MODEL_PROJECT
    ? `test-results/model-artifacts/${process.env.TRACK10_MODEL_PROJECT}` : 'test-results/model-artifacts',
  reporter: [['list'], ['json', { outputFile: process.env.TRACK10_MODEL_PROJECT
    ? `test-results/model-${process.env.TRACK10_MODEL_PROJECT}-results.json` : 'test-results/model-results.json' }]],
});
