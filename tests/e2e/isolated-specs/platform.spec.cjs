'use strict';
const { execFileSync } = require('node:child_process');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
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
  await expectResultLayout(page.locator('#p-out'));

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
  const diagnostics = page.locator('#p-out');
  await expect(diagnostics).toBeEmpty();
  await observePendingAction(page, '/web6/v1/usage', readiness, async () => {
    await expect(page.locator('#p-sbt')).toHaveText(/^Checked [1-5] of 6 WEB6 endpoints…$/);
    await tokenInput.fill('');
    await tokenInput.press('Tab');
  });
  await expect(page.locator('#p-met')).toBeHidden();
  await expect(page.locator('#pm-usage')).toHaveText('—');
  await expect(diagnostics).toBeEmpty();

  await observePendingAction(page, '/web6/v1/health', readiness,
    () => expect(page.locator('#p-sbt')).toHaveText('Checking WEB6 availability…'));
  await expect(page.locator('#p-sbt')).toContainText('Public WEB6 health check passed.');
  const publicReport = JSON.parse(await diagnostics.textContent());
  expect(publicReport.scope).toBe('public');
  expect(publicReport.checks.map(check => check.name)).toEqual(['health']);
  expect(hostedAttempts).toEqual([]);
});

test('recovers from an actual isolated WEB6 outage and timeout through Retry', async ({ page, expectedNetworkFailures }) => {
  test.setTimeout(90000);
  // The avatar helper verifies that this run owns a disposable MongoDB fixture.
  await createAvatar();
  const container = 'web6-track10-web6';
  const network = execFileSync('docker', ['inspect', '--format', '{{.HostConfig.NetworkMode}}', container], {
    encoding: 'utf8', timeout: 10000,
  }).trim();
  const mongoId = execFileSync('docker', ['inspect', '--format', '{{.Id}}', 'web6-track10-mongo'], {
    encoding: 'utf8', timeout: 10000,
  }).trim();
  expect(network).toBe('container:' + mongoId);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Platform', exact: true }).click();
  const endpoint = '/web6/v1/health';
  expectedNetworkFailures.add('http://127.0.0.1:4176' + endpoint);

  execFileSync('docker', ['stop', '-t', '5', container], { timeout: 15000 });
  try {
    const response = page.waitForResponse(receipt => new URL(receipt.url()).pathname === endpoint);
    await page.getByRole('button', { name: 'Run Readiness Check' }).click();
    expect((await response).status()).toBe(502);
    await expect(page.locator('#sandbox-wait-message')).toContainText('Readiness check failed for: health');
    const report = JSON.parse(await page.locator('#p-out').textContent());
    expect(report.checks[0]).toMatchObject({ name: 'health', error: expect.stringMatching(/502|unavailable/i) });
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  } finally {
    execFileSync('docker', ['start', container], { timeout: 15000 });
  }

  await expect.poll(async () => {
    const response = await fetch('http://127.0.0.1:18081/v1/health', {
      signal: AbortSignal.timeout(2000),
    }).catch(() => null);
    return response?.status;
  }, { timeout: 35000 }).toBe(200);
  const recovered = page.waitForResponse(receipt => new URL(receipt.url()).pathname === endpoint);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  expect((await recovered).status()).toBe(200);
  await expect(page.locator('#p-sbt')).toContainText('Public WEB6 health check passed');

  await page.evaluate(() => {
    const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
    // Shorten only the observation deadline. The health request still reaches real WEB6.
    AbortSignal.timeout = duration => nativeTimeout(duration === 300000 ? 1000 : duration);
  });
  execFileSync('docker', ['pause', container], { timeout: 15000 });
  try {
    await page.getByRole('button', { name: 'Run Readiness Check' }).click();
    await expect(page.locator('#sandbox-wait-message')).toContainText('Readiness check failed for: health');
    const report = JSON.parse(await page.locator('#p-out').textContent());
    expect(report.checks[0]).toMatchObject({ name: 'health', error: expect.stringMatching(/timed out/i) });
  } finally {
    execFileSync('docker', ['unpause', container], { timeout: 15000 });
  }
  const retried = page.waitForResponse(receipt => new URL(receipt.url()).pathname === endpoint && receipt.ok());
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await retried;
  await expect(page.locator('#p-sbt')).toContainText('Public WEB6 health check passed');
});
