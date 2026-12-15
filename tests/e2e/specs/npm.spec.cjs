const { spawnSync } = require('node:child_process');
const { test, expect } = require('../fixtures.cjs');

test('shows standalone Node examples for the locked published SDK', async ({ page }) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'npm Usage' }).click();

  const panel = page.locator('#panel-code');
  await expect(panel.locator('[data-npm-example="install"]')).toHaveText(
    'npm install @oasisomniverse/web6-api@2.2.0',
  );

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
