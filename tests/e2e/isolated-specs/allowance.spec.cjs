'use strict';

const { execFileSync } = require('node:child_process');
const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn } = require('../isolated-fixtures.cjs');

test('reports an expired allowance and retries after WEB4 restores the free plan', async ({ page, expectedNetworkFailures }) => {
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Memory Hierarchy', exact: true }).click();

  const grantPlan = (action) => {
    const api = '/app/NextGenSoftware.OASIS.API.ONODE.WebAPI';
    const output = execFileSync('docker', ['exec', 'web6-track10-web4', 'dotnet', 'exec',
      '--runtimeconfig', api + '.runtimeconfig.json', '--depsfile', api + '.deps.json',
      '/app/Track10AllowanceFixture.dll', avatar.id, action], { encoding: 'utf8', timeout: 15000 });
    return JSON.parse(output.trim().split(/\r?\n/).at(-1)).expiresUtc;
  };

  const expiry = grantPlan('expire');
  expect(Number.isFinite(Date.parse(expiry))).toBe(true);
  await expect.poll(() => Date.now() > Date.parse(expiry), { timeout: 15000 }).toBe(true);

  const path = '/web6/v1/holonic-memory/holons';
  const rememberExpectedDenial = request => {
    const url = new URL(request.url());
    if (url.origin === 'http://127.0.0.1:4176' && url.pathname === path && request.method() === 'POST') {
      expectedNetworkFailures.add(url.href);
      page.off('request', rememberExpectedDenial);
    }
  };
  page.on('request', rememberExpectedDenial);
  const stage = page.locator('#m-sbt');
  const denied = await observePendingAction(page, path, page.getByRole('button', { name: 'Create User Holon' }),
    () => expect(stage).toHaveText('Creating the User holon…'), 402);
  const denial = await denied.json();
  expect(denial.errorCode ?? denial.code).toBe('INACTIVE_SUBSCRIPTION');
  await expect(stage).toContainText('Check your WEB6 allowance and billing settings in OPORTAL');
  await expect(page.getByLabel('Holon ID (from tree above)')).toHaveValue('');

  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  grantPlan('restore');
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
