const { spawnSync } = require('node:child_process');
const { Web6Client } = require('@oasisomniverse/web6-api');
const { test, expect } = require('../fixtures.cjs');

test('shows standalone Node examples for the locked published SDK', async ({ page }) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'npm Usage' }).click();

  const panel = page.locator('#panel-code');
  await expect(panel.locator('[data-npm-example="install"]')).toHaveText(
    'npm install @oasisomniverse/web6-api@2.2.0',
  );

  const published = new Web6Client({ baseUrl: 'https://dev.api.web6.oasisomniverse.one', persistSession: false });
  expect(typeof published.holonicBraid.getGraph).toBe('function');
  expect(typeof published.completion.complete).toBe('function');
  const completion = panel.locator('[data-npm-example="completion"]');
  await expect(completion).toContainText('requiredBraidGraph');
  await expect(completion).toContainText('result.appliedBraidGraph');
  await expect(completion).toContainText('Tools: []');
  await expect(completion).toContainText('CacheTtlSeconds: 0');

  const names = ['completion', 'fahrn', 'openserv', 'stream'];
  const environment = { ...process.env };
  delete environment.OASIS_WEB4_JWT;
  for (const name of names) {
    const example = panel.locator('[data-npm-example="' + name + '"]');
    await expect(example).toBeVisible();
    const run = spawnSync(process.execPath, ['--input-type=module', '-'], {
      cwd: require('node:path').resolve(__dirname, '..'),
      env: environment,
      input: await example.textContent(),
      encoding: 'utf8',
      timeout: 5000,
    });
    expect(run.error, name).toBeUndefined();
    expect(run.status, name).toBe(1);
    expect(run.stderr, name).toContain('Error: Set OASIS_WEB4_JWT to a dev WEB4 avatar token.');
  }
});
