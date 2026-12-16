'use strict';

const { spawnSync } = require('node:child_process');
const { stripVTControlCharacters } = require('node:util');
const { test, expect } = require('../fixtures.cjs');
const { createAvatar } = require('../isolated-fixtures.cjs');

test('fetches the real OpenServ catalogue through the published npm example', async ({ page }) => {
  const avatar = await createAvatar();
  const catalogueResponse = await fetch('http://127.0.0.1:18081/v1/openserv/models', {
    headers: { Authorization: 'Bearer ' + avatar.jwt },
    signal: AbortSignal.timeout(10000),
  });
  expect(catalogueResponse.status).toBe(200);
  const catalogue = await catalogueResponse.json();
  expect(catalogue.length).toBeGreaterThan(0);

  await page.goto('/');
  await page.getByRole('tab', { name: 'npm Usage' }).click();
  const source = await page.locator('[data-npm-example="openserv"]').textContent();
  const boundary = 'const { isError, message, result } = await web6.completion.complete';
  expect(source).toContain(boundary);
  // The catalogue fetch needs no external provider account. The completion is qualified separately.
  const fetchExample = source.slice(0, source.indexOf(boundary))
    .replace('https://dev.api.web6.oasisomniverse.one', 'http://127.0.0.1:18081');
  expect(fetchExample).not.toContain('https://dev.api.web6.oasisomniverse.one');
  const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
    input: fetchExample,
    env: { ...process.env, OASIS_WEB4_JWT: avatar.jwt },
    encoding: 'utf8',
    timeout: 15000,
  });
  expect(result.error?.code).toBeUndefined();
  expect(result.status, 'Published OpenServ catalogue fetch exits successfully').toBe(0);
  expect(stripVTControlCharacters(result.stdout)).toContain(catalogue[0].id);
});
