'use strict';

const { execFileSync } = require('node:child_process');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction } = require('../isolated-fixtures.cjs');

test('shows login progress and retries a genuine WEB4 outage', async ({ page, expectedNetworkFailures }) => {
  test.setTimeout(90000);
  const avatar = await createAvatar();
  const container = 'web6-track10-web4';
  const inspect = (field, name) => execFileSync('docker', ['inspect', '--format', field, name], {
    encoding: 'utf8', timeout: 10000,
  }).trim();
  expect(inspect('{{.HostConfig.NetworkMode}}', container))
    .toBe('container:' + inspect('{{.Id}}', 'web6-track10-mongo'));

  await page.goto('/');
  await page.getByRole('textbox', { name: 'Username or email' }).fill(avatar.username);
  await page.getByLabel('Password', { exact: true }).fill(avatar.password);
  const login = page.getByRole('button', { name: 'Sign in', exact: true });
  const feedback = page.locator('#auth-feedback');
  const endpoint = '/web4/api/avatar/authenticate';
  expectedNetworkFailures.add('http://127.0.0.1:4176' + endpoint);
  execFileSync('docker', ['stop', '-t', '5', container], { timeout: 15000 });
  try {
    await observePendingAction(page, endpoint, login,
      () => expect(feedback).toHaveText('Authenticating with development WEB4…'), 502);
    await expect(feedback).toContainText('Re-enter your password before retrying.');
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  } finally {
    execFileSync('docker', ['start', container], { timeout: 15000 });
  }
  await expect.poll(async () => {
    const response = await fetch('http://127.0.0.1:18080/api/health', {
      signal: AbortSignal.timeout(2000),
    }).catch(() => null);
    return response?.status;
  }, { timeout: 35000 }).toBe(200);

  await page.getByLabel('Password', { exact: true }).fill(avatar.password);
  const retry = page.waitForResponse(response => new URL(response.url()).pathname === endpoint);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  expect((await retry).status()).toBe(200);
  await expect(feedback).toContainText('Signed in as');
  await expectResultLayout(feedback);

  const token = page.getByLabel('WEB4 session token');
  const validToken = await token.inputValue();
  const options = page.locator('#c-model option');
  await expect.poll(() => options.count()).toBeGreaterThan(1);

  const agentsPath = '/web6/v1/reasoning-network/agents';
  const modelsPath = '/web6/v1/models';
  const staleBearer = 'Bearer invalid-session-token';
  const agentsRoute = url => url.pathname === agentsPath;
  expectedNetworkFailures.add('http://127.0.0.1:4176' + agentsPath);
  let release;
  let reached;
  const held = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { reached = resolve; });
  await page.route(agentsRoute, async route => {
    if (route.request().headers().authorization === staleBearer) {
      reached();
      await held;
    }
    await route.fallback();
  });
  try {
    await token.fill('invalid-session-token');
    await expect(options).toHaveCount(1);
    await token.press('Tab');
    await requested;
    const stale = page.waitForResponse(response => new URL(response.url()).pathname === agentsPath
      && response.request().headers().authorization === staleBearer);
    const recovered = page.waitForResponse(response => new URL(response.url()).pathname === modelsPath
      && response.status() === 200);
    await token.fill(validToken);
    await token.press('Tab');
    const catalogue = await (await recovered).json();
    const count = (catalogue.models ?? catalogue.result).length + 1;
    await expect(options).toHaveCount(count);
    release();
    expect((await stale).status()).toBe(401);
    await expect(page.getByLabel('Request in progress')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeHidden();
    await expect(options).toHaveCount(count);
  } finally {
    release();
    await page.unroute(agentsRoute);
  }
});
