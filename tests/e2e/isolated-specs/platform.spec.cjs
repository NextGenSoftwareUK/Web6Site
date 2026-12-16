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

  // Exercise the token paste path separately from the sign-in button.
  const secondAvatar = await createAvatar();
  const agentsResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/web6/v1/reasoning-network/agents');
  const modelsResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/web6/v1/models');
  const tokenInput = page.getByLabel('WEB4 session token');
  await tokenInput.fill(secondAvatar.jwt);
  await tokenInput.press('Tab');
  const choices = await Promise.all([agentsResponse, modelsResponse]);
  for (const response of choices) {
    expect(response.status()).toBe(200);
    expect((await response.request().headerValue('authorization')) === 'Bearer ' + secondAvatar.jwt).toBe(true);
  }
  const catalogue = await choices[1].json();
  expect(catalogue.models.length).toBeGreaterThan(0);
  await expect(page.locator('#c-model option')).toHaveCount(catalogue.models.length + 1);
  expect(hostedAttempts).toEqual([]);
});
