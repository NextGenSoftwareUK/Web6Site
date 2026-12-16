'use strict';

const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn, web4 } = require('../isolated-fixtures.cjs');

test('reports an expired allowance and retries after WEB4 restores the free plan', async ({ page, expectedNetworkFailures }) => {
  const administrator = process.env.TRACK10_WEB4_SUBSCRIPTION_ADMIN_JWT;
  expect(Boolean(administrator), 'The isolated WEB4 subscription administrator is configured').toBe(true);

  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Memory Hierarchy', exact: true }).click();

  const grantPlan = async (expiresAtUtc, reason) => {
    const { result } = await web4('/api/subscription/admin/plan-grant', {
      userId: avatar.id,
      planId: 'free',
      reason,
      expiresAtUtc,
    }, administrator);
    expect(result.userId).toBe(avatar.id);
    expect(result.planId).toBe('free');
    return result.currentPeriodEnd;
  };

  const expiry = await grantPlan(new Date(Date.now() + 8000).toISOString(), 'Track 10 expired free allowance fixture');
  expect(Number.isFinite(Date.parse(expiry))).toBe(true);
  await expect.poll(() => Date.now() > Date.parse(expiry), { timeout: 15000 }).toBe(true);

  const path = '/web6/v1/holonic-memory/holons';
  expectedNetworkFailures.add('http://127.0.0.1:4176' + path);
  const stage = page.locator('#m-sbt');
  const denied = await observePendingAction(page, path, page.getByRole('button', { name: 'Create User Holon' }),
    () => expect(stage).toHaveText('Creating the User holon…'), 402);
  const denial = await denied.json();
  expect(denial.errorCode ?? denial.code).toBe('INACTIVE_SUBSCRIPTION');
  await expect(stage).toContainText('Check your WEB6 allowance and billing settings in OPORTAL');
  await expect(page.getByLabel('Holon ID (from tree above)')).toHaveValue('');

  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  await grantPlan(new Date(Date.now() + 3600000).toISOString(), 'Track 10 restored free allowance fixture');
  const recovery = page.waitForResponse(response => new URL(response.url()).pathname === path);
  const confirmed = page.waitForEvent('dialog').then(dialog => dialog.accept());
  await Promise.all([retry.click(), confirmed]);
  const recovered = await recovery;
  expect(recovered.status()).toBe(200);
  const holon = (await recovered.json()).result;
  expect(holon.id).toMatch(/^[0-9a-f-]{36}$/i);
  await expect(page.getByLabel('Holon ID (from tree above)')).toHaveValue(holon.id);
  expect(hostedAttempts).toEqual([]);
});
