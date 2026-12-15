'use strict';
const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn } = require('../isolated-fixtures.cjs');

test('signs in and checks authenticated readiness through real isolated WEB4 and WEB6', async ({ page }) => {
  const fixture = await createAvatar();
  const hostedAttempts = await signIn(page, fixture);
  await page.getByRole('tab', { name: 'Platform', exact: true }).click();
  const readiness = page.getByRole('button', { name: 'Run Readiness Check' });
  await observePendingAction(page, '/web6/v1/usage', readiness, () =>
    expect(page.locator('#p-sbt')).toHaveText(/^Checked [1-5] of 6 WEB6 endpoints…$/));
  await expect(page.locator('#pm-usage')).toHaveText('free');
  await expect(page.locator('#p-sbt')).toHaveText('All WEB6 development readiness checks passed.');
  const report = JSON.parse(await page.locator('#p-out').textContent());
  expect(report.scope).toBe('signed-in');
  expect(report.checks.map(check => check.name)).toEqual(['health', 'models', 'providers', 'openServ', 'agents', 'usage']);
  expect(report.checks.filter(check => check.error)).toEqual([]);
  expect(hostedAttempts).toEqual([]);
});
